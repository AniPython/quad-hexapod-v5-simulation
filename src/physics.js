import RAPIER from '@dimforge/rapier3d-compat';
import { BoxGeometry, BufferAttribute, BufferGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Quaternion, Vector3 } from 'three';
import { legAssemblies } from './joints.js';
import { robotConfig } from './robotConfig.js';

let initialization;
export function initPhysics() {
  initialization ??= RAPIER.init();
  return initialization;
}

// 第一阶段：真实 Rapier 碰撞体跟随姿态编辑器，不用接触力反向驱动机器人。
// 身体与固定舵机为一组，每条腿的上连接件、下肢装配各为一组，共 13 个刚体。
export function createRobotPhysics(model, scene) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 60;
  world.lengthUnit = 0.15; // 模型单位按米，机器人约 15cm。
  const bindings = [];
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
    world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.025, 10)
      .setFriction(0.8).setCollisionGroups(0x00010002), groundBody);
    model.updateWorldMatrix(true, true);
    const plans = [{ name: '身体', anchor: requireNode('身体'),
      meshes: ['身体', ...legAssemblies.map(leg => robotConfig[`${leg.name}U`].servoNode)] }];
    for (const leg of legAssemblies) {
      plans.push({ name: `${leg.name}U`, anchor: requireNode(robotConfig[`${leg.name}U`].node), meshes: [leg.upperLink] });
      plans.push({ name: `${leg.name}D`, anchor: requireNode(robotConfig[`${leg.name}D`].node),
        meshes: [robotConfig[`${leg.name}D`].servoNode, leg.lowerLimb] });
    }
    for (const plan of plans) {
      readTransform(plan.anchor);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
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
        descriptor.setFriction(0.8).setCollisionGroups(0x00020001)
          .setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL);
        colliders.push(world.createCollider(descriptor, body));
      }
      bindings.push({ name: plan.name, node: plan.anchor, body, colliders, meshes: plan.meshes });
    }
    world.propagateModifiedBodyPositionsToColliders();
    // 读取 Rapier 实际形状绘制棱线，不使用模型包围盒冒充碰撞体。
    // 仅画碰撞形状，避免默认 debugRender 的米级刚体坐标轴遮挡微型机器人。
    world.colliders.forEach(collider => {
      collider.clearShapeCache(); // 从 WASM 读取计算后的凸包拓扑，而不是输入点云缓存。
      const shape = collider.shape;
      let source;
      if (shape.type === RAPIER.ShapeType.Cuboid) {
        source = new BoxGeometry(shape.halfExtents.x * 2, shape.halfExtents.y * 2, shape.halfExtents.z * 2);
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

  function update(deltaMs) {
    if (disposed) return;
    model.updateWorldMatrix(true, true);
    for (const { node, body } of bindings) {
      readTransform(node);
      // 姿态编辑、时间轴拖动可瞬时跳转，碰撞体也需精确定位到当前显示姿态。
      body.setTranslation(position, true);
      body.setRotation(rotation, true);
      body.setNextKinematicTranslation(position);
      body.setNextKinematicRotation(rotation);
    }
    world.propagateModifiedBodyPositionsToColliders();
    // 固定 60Hz，后台恢复最多补算 6 步，避免累积大时间差。
    accumulator += Math.max(0, Math.min(deltaMs / 1000, 0.1));
    while (accumulator >= world.timestep) {
      world.step();
      accumulator -= world.timestep;
    }
    renderDebug();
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
  return { world, bindings, debug, update, setDebugVisible, dispose,
    robotColliderCount: bindings.reduce((count, binding) => count + binding.colliders.length, 0) };
}
