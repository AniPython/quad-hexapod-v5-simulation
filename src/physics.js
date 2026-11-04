import { activeRobot } from './robotProfile.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { BoxGeometry, BufferAttribute, BufferGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three';
import { bodyAttachments, legAssemblies } from './joints.js';
import { robotConfig } from './robotConfig.js';
import { createMotorController, servoMotorRadians } from './motorController.js';
import { physicalConfig, massForPart } from './physicalConfig.js';
import { footPadCenters } from './modelCalibration.js';

let initialization;
export function initPhysics() {
  initialization ??= RAPIER.init();
  return initialization;
}

// Rapier 是运动状态的唯一来源：目标驱动关节电机，刚体运动回写模型。
// 身体与固定舵机为一组，每条腿的上连接件、下肢装配各为一组，共 13 个刚体。
export function createRobotPhysics(model, scene, {
  ballastMassKg = physicalConfig.ballast.massKg,
  ballastPosition = physicalConfig.ballast.localPositionMeters,
} = {}) {
  if (!Number.isFinite(ballastMassKg) || ballastMassKg < 0
    || !Array.isArray(ballastPosition) || ballastPosition.length !== 3
    || ballastPosition.some(value => !Number.isFinite(value))) {
    throw new Error('配重质量和重心位置参数无效');
  }
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const fixedStepSeconds = 1 / 120;
  world.timestep = fixedStepSeconds;
  // 轻上肢夹在身体与下肢之间，需要更多迭代约束两端铰链，避免拖动时轴心分离和侧摆。
  world.numSolverIterations = physicalConfig.solver.iterations;
  // 内部 PGS 迭代使相邻铰链与电机约束共同收敛，降低四足连续驱动时的角度抖动。
  world.numInternalPgsIterations = physicalConfig.solver.internalPgsIterations;
  world.lengthUnit = 0.15; // 模型单位按米，机器人约 15cm。
  const bindings = [];
  const joints = new Map();
  const feet = new Map();
  let groundCollider;
  let controller;
  const position = new Vector3();
  const rotation = new Quaternion();
  const unitScale = new Vector3(1, 1, 1);
  const material = new LineBasicMaterial({ color: 0x007c91, depthTest: false, depthWrite: false, transparent: true, opacity: 0.8 });
  const debug = new Group();
  const debugBindings = [];
  debug.name = 'RapierColliderDebug';
  debug.visible = false;
  debug.frustumCulled = false;
  debug.renderOrder = 10;
  let disposed = false;
  let accumulator = 0;
  let idleSeconds = 0;
  let lastCommandRevision = 0;
  let resting = false;

  function requireNode(name) {
    const node = model.getObjectByName(name);
    if (!node) throw new Error(`碰撞体缺少模型节点：${name}`);
    return node;
  }
  function readTransform(node) {
    node.getWorldPosition(position);
    node.getWorldQuaternion(rotation).normalize();
  }
  try {
    // 地面顶面精确位于网格 Y=0；范围覆盖常规步态预览区域。
    const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.025, 0));
    groundCollider = world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.025, 10)
      .setFriction(physicalConfig.friction.ground).setCollisionGroups(0x00010002), groundBody);
    model.updateWorldMatrix(true, true);
    const commonRotation = requireNode(activeRobot.rootNode).getWorldQuaternion(new Quaternion()).normalize();
    const plans = [{ name: '身体', anchor: requireNode(activeRobot.bodyNode),
      meshes: [activeRobot.bodyNode, ...bodyAttachments, ...legAssemblies.map(leg => robotConfig[`${leg.name}U`].servoNode)] }];
    for (const leg of legAssemblies) {
      plans.push({ name: `${leg.name}U`, anchor: requireNode(robotConfig[`${leg.name}U`].node), meshes: [leg.upperLink] });
      plans.push({ name: `${leg.name}D`, anchor: requireNode(robotConfig[`${leg.name}D`].node),
        meshes: [robotConfig[`${leg.name}D`].servoNode, leg.lowerLimb] });
    }
    for (const plan of plans) {
      readTransform(plan.anchor);
      // 全部刚体在装配中位采用同一参考朝向，确保每个旋转关节的 0rad 都是 90°。
      rotation.copy(commonRotation);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setCanSleep(true).setLinearDamping(physicalConfig.damping.linear)
        .setAngularDamping(physicalConfig.damping.angular).setCcdEnabled(true)
        .setTranslation(position.x, position.y, position.z).setRotation(rotation));
      body.userData = { name: plan.name };
      // 将 CAD 顶点转换到刚体局部坐标；烘焙模型缩放，避免共享 CAD 原点导致错位。
      const inverse = new Matrix4().compose(position, rotation, unitScale).invert();
      const colliders = [];
      for (const name of plan.meshes) {
        const mesh = requireNode(name);
        const vertices = mesh.geometry?.getAttribute('position');
        if (!vertices) throw new Error(`碰撞体缺少顶点：${name}`);
        const transform = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
        const points = new Float32Array(vertices.count * 3);
        const point = new Vector3();
        for (let i = 0; i < vertices.count; i++) {
          point.fromBufferAttribute(vertices, i).applyMatrix4(transform).toArray(points, i * 3);
        }
        // 凸包是简化碰撞形状，会填平零件孔洞；每个实体零件保留独立形状。
        const descriptor = RAPIER.ColliderDesc.convexHull(points);
        if (!descriptor) throw new Error(`无法创建凸包：${name}`);
        descriptor.setMass(massForPart(name, plan.name))
          .setFriction(plan.name === '身体' ? physicalConfig.friction.chassis : physicalConfig.friction.upper)
          .setCollisionGroups(0x00020001)
          .setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL);
        colliders.push(world.createCollider(descriptor, body));
      }
      if (plan.name === '身体' && ballastMassKg > 0) {
        // 无接触的虚拟配重只参与质量和惯量，位置以身体刚体局部坐标表示。
        colliders.push(world.createCollider(RAPIER.ColliderDesc.ball(0.001)
          .setTranslation(...ballastPosition).setMass(ballastMassKg).setSensor(true), body));
      }
      if (plan.name.endsWith('D')) {
        // 使用新版装配中的真实脚端位置，避免趴下时将脚垫误放到膝部。
        const local = new Vector3(...footPadCenters[plan.name.slice(0, 2)])
          .applyMatrix4(requireNode(activeRobot.rootNode).matrixWorld).applyMatrix4(inverse);
        const pad = world.createCollider(RAPIER.ColliderDesc.ball(0.0025)
          .setTranslation(local.x, local.y, local.z).setMass(0)
          .setFriction(physicalConfig.friction.foot).setCollisionGroups(0x00020001)
          .setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL), body);
        colliders.push(pad);
        feet.set(plan.name.slice(0, 2), pad);
      }
      bindings.push({ name: plan.name, node: plan.anchor, body, colliders, meshes: plan.meshes,
        initialPosition: position.clone(), initialRotation: rotation.clone() });
    }
    const byName = new Map(bindings.map(binding => [binding.name, binding]));
    for (const [name, config] of Object.entries(robotConfig)) {
      const parent = byName.get(config.parentJoint ?? '身体');
      const child = byName.get(name);
      const inverseRotation = commonRotation.clone().invert();
      const anchor1 = child.initialPosition.clone().sub(parent.initialPosition).applyQuaternion(inverseRotation);
      const anchor2 = new Vector3();
      const axis = new Vector3(...config.pivotAxis).normalize();
      const joint = world.createImpulseJoint(RAPIER.JointData.revolute(anchor1, anchor2, axis), parent.body, child.body, true);
      joint.setContactsEnabled(false);
      const limits = [servoMotorRadians(config, config.min), servoMotorRadians(config, config.max)].sort((a, b) => a - b);
      joint.setLimits(...limits);
      joint.configureMotorModel(RAPIER.MotorModel.ForceBased);
      joint.setMotorMaxForce(physicalConfig.sg90.maxTorqueNm);
      joints.set(name, { joint, parent: parent.body, child: child.body, axis, config });
    }
    controller = createMotorController(joints);
    lastCommandRevision = controller.getCommandRevision();
    world.propagateModifiedBodyPositionsToColliders();
    // 读取 Rapier 实际形状绘制棱线，不使用模型包围盒冒充碰撞体。
    // 仅画碰撞形状，避免默认 debugRender 的米级刚体坐标轴遮挡微型机器人。
    world.colliders.forEach(collider => {
      collider.clearShapeCache(); // 从 WASM 读取计算后的凸包拓扑，而不是输入点云缓存。
      const shape = collider.shape;
      let source;
      if (shape.type === RAPIER.ShapeType.Cuboid) {
        source = new BoxGeometry(shape.halfExtents.x * 2, shape.halfExtents.y * 2, shape.halfExtents.z * 2);
      } else if (shape.type === RAPIER.ShapeType.Ball) {
        source = new SphereGeometry(shape.radius, 8, 6);
      } else {
        source = new BufferGeometry();
        source.setAttribute('position', new BufferAttribute(shape.vertices.slice(), 3));
        source.setIndex(new BufferAttribute(shape.indices.slice(), 1));
      }
      const line = new LineSegments(new EdgesGeometry(source), material);
      source.dispose();
      line.frustumCulled = false;
      line.renderOrder = 10;
      debug.add(line);
      debugBindings.push({ collider, line });
    });
    // 每个可视装配跟随对应刚体。保留网格世界变换，空的旧枢轴只保留作节点记录。
    for (const binding of bindings) {
      const visual = new Group();
      visual.name = 'PhysicsBody_' + binding.name;
      model.add(visual);
      const worldMatrix = new Matrix4().compose(binding.initialPosition, binding.initialRotation, unitScale);
      visual.matrix.copy(model.matrixWorld).invert().multiply(worldMatrix);
      visual.matrix.decompose(visual.position, visual.quaternion, visual.scale);
      visual.updateWorldMatrix(true, false);
      binding.meshes.forEach(name => visual.attach(requireNode(name)));
      binding.visual = visual;
    }
    scene.add(debug);
  } catch (error) {
    debug.children.forEach(line => line.geometry.dispose()); material.dispose(); world.free();
    throw error;
  }

  function renderDebug() {
    if (!debug.visible || disposed) return;
    for (const { collider, line } of debugBindings) {
      line.position.copy(collider.translation());
      line.quaternion.copy(collider.rotation()).normalize();
    }
  }

  function syncVisuals() {
    model.updateWorldMatrix(true, false);
    const inverse = model.matrixWorld.clone().invert();
    for (const { visual, body } of bindings) {
      position.copy(body.translation()); rotation.copy(body.rotation()).normalize();
      visual.matrix.copy(inverse).multiply(new Matrix4().compose(position, rotation, unitScale));
      visual.matrix.decompose(visual.position, visual.quaternion, visual.scale);
      visual.updateWorldMatrix(false, true);
    }
    renderDebug();
  }
  function update(deltaMs, beforeStep = () => {}) {
    if (disposed) return;
    if (!Number.isFinite(deltaMs) || deltaMs < 0) throw new Error('物理时间增量必须为非负毫秒数');
    // 固定 120Hz，后台恢复最多补算 12 步。目标采样与物理使用同一个时间步。
    accumulator += Math.min(deltaMs / 1000, 0.1);
    while (accumulator + 1e-10 >= fixedStepSeconds) {
      beforeStep(fixedStepSeconds * 1000);
      const revision = controller.getCommandRevision();
      if (revision !== lastCommandRevision) {
        lastCommandRevision = revision;
        idleSeconds = 0;
        if (resting) bindings.forEach(({ body }) => body.wakeUp());
        resting = false;
      } else if (!resting) {
        idleSeconds += fixedStepSeconds;
      }
      if (!resting) {
        controller.step(fixedStepSeconds);
        world.step();
        // 固定姿态达到静置期后让整机休眠，防止微小的接触求解误差被电机持续放大成漂移。
        if (idleSeconds >= 0.75) {
          bindings.forEach(({ body }) => body.sleep());
          resting = true;
        }
      }
      accumulator = Math.max(0, accumulator - fixedStepSeconds);
    }
    syncVisuals();
  }
  function reset() {
    if (disposed) return;
    controller.resetAllAngles();
    controller.resetReferences();
    for (const { body, initialPosition, initialRotation } of bindings) {
      body.setTranslation(initialPosition, true); body.setRotation(initialRotation, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true); body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.resetForces(true); body.resetTorques(true);
    }
    accumulator = 0;
    idleSeconds = 0;
    resting = false;
    lastCommandRevision = controller.getCommandRevision();
    world.propagateModifiedBodyPositionsToColliders();
    syncVisuals();
  }
  function setDebugVisible(visible) {
    if (disposed) return;
    debug.visible = Boolean(visible);
    if (debug.visible) update(0);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    debug.removeFromParent();
    debug.children.forEach(line => line.geometry.dispose());
    material.dispose(); world.free();
  }
  return { world, bindings, joints, controller, debug, update, reset, setDebugVisible, dispose,
    getTotalMass: () => bindings.reduce((sum, { body }) => sum + body.mass(), 0),
    getCenterOfMass() {
      const weighted = new Vector3();
      let totalMass = 0;
      for (const { body } of bindings) {
        const mass = body.mass();
        weighted.addScaledVector(new Vector3().copy(body.worldCom()), mass);
        totalMass += mass;
      }
      return weighted.multiplyScalar(1 / totalMass);
    },
    getGroundContactPoints() {
      const points = [];
      for (const [name, foot] of feet) {
        world.contactPair(groundCollider, foot, manifold => {
          for (let i = 0; i < manifold.numSolverContacts(); i++) {
            const point = manifold.solverContactPoint(i);
            if (point && manifold.solverContactDist(i) <= 0.001) points.push({ name, ...point });
          }
        });
      }
      return points;
    },
    getFootContacts() {
      const contacts = [];
      for (const [name, foot] of feet) {
        let touching = false;
        world.contactPair(groundCollider, foot, manifold => { if (manifold.numContacts() > 0) touching = true; });
        if (touching) contacts.push(name);
      }
      return contacts;
    },
    feet, robotColliderCount: bindings.reduce((count, binding) => count + binding.colliders.length, 0) };
}
