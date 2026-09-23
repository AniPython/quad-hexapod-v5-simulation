import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Group, Scene, Quaternion, Vector3 } from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { initPhysics, createRobotPhysics } from '../src/physics.js';
import { bindRobotJoints, bodyAttachments } from '../src/joints.js';
import { createRobotPivots, createServoController } from '../src/servoController.js';
import { poses } from '../src/poses.js';

async function setup(scale = 1, groundAligned = false) {
  await initPhysics();
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const scene = new Scene();
  const root = new Group(); root.scale.setScalar(scale); root.position.y = 0.08; scene.add(root); root.add(model);
  createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  if (groundAligned) {
    // 与页面初始化相同，模型最低点落在 Y=0，复现趴下时的膝部/地面接触。
    root.position.y -= new Box3().setFromObject(root, true).min.y;
    root.updateWorldMatrix(true, true);
  }
  return { scene, root, model, controller, physics: createRobotPhysics(model, scene) };
}

test('真实模型创建 13 刚体、29 零件凸包和固定地面；调试数据来自 Rapier', async () => {
  const { physics, scene } = await setup();
  try {
    assert.equal(physics.bindings.length, 13);
    assert.equal(physics.robotColliderCount, 35);
    assert.equal(physics.feet.size, 6);
    assert.equal(physics.world.colliders.len(), 36);
    assert.equal(physics.world.bodies.len(), 14);
    assert.ok(physics.bindings.every(({ body }) => body.isDynamic()));
    assert.equal(physics.world.impulseJoints.len(), 12);
    assert.ok([...physics.joints.values()].every(({ joint }) => joint.type() === RAPIER.JointType.Revolute));
    assert.equal(physics.debug.visible, false);
    physics.setDebugVisible(true);
    assert.equal(physics.debug.children.length, 36);
    assert.ok(physics.debug.children.every(line => line.geometry.getAttribute('position').count > 0));
    physics.setDebugVisible(false);
    assert.equal(physics.debug.visible, false);
  } finally { physics.dispose(); physics.dispose(); }
  assert.equal(scene.getObjectByName('RapierColliderDebug'), undefined);
});

test('四个 LOGO 固定到身体，姿态切换、身体位移和复位后相对身体变换保持不变', async () => {
  const { physics, model } = await setup();
  try {
    const body = model.getObjectByName('身体');
    const relative = name => {
      model.updateWorldMatrix(true, true);
      return body.matrixWorld.clone().invert().multiply(model.getObjectByName(name).matrixWorld);
    };
    const initial = bodyAttachments.map(relative);
    bodyAttachments.forEach(name => assert.equal(model.getObjectByName(name).parent, physics.bindings[0].visual));
    for (const pose of [poses.stand, poses.lieDown, poses.raiseBody]) {
      physics.controller.applyPose(pose);
      for (let i = 0; i < 120; i++) physics.update(1000 / 120);
      bodyAttachments.forEach((name, i) => relative(name).elements.forEach((n, j) => assert.ok(Math.abs(n - initial[i].elements[j]) < 1e-7)));
    }
    physics.reset();
    bodyAttachments.forEach((name, i) => relative(name).elements.forEach((n, j) => assert.ok(Math.abs(n - initial[i].elements[j]) < 1e-7)));
  } finally { physics.dispose(); }
});

test('关节组合、位移、转向与缩放后的碰撞形状保持模型世界坐标对齐', async () => {
  const { physics, model } = await setup(1.5);
  const controller = physics.controller;
  try {
    for (const pose of [poses.stand, poses.liftLeftFront, poses.lieDown]) {
      controller.applyPose(pose);

      physics.update(1000 / 60);
      for (const { body, visual: node, colliders, meshes } of physics.bindings) {
        const p = node.getWorldPosition(new Vector3());
        const q = node.getWorldQuaternion(new Quaternion()).normalize();
        assert.ok(p.distanceTo(new Vector3().copy(body.translation())) < 1e-6);
        const rotation = new Quaternion().copy(body.rotation()).normalize();
        assert.ok(q.angleTo(rotation) < 1e-5);
        assert.ok(colliders.every(collider => collider.shape.type === RAPIER.ShapeType.Ball
          || collider.shape.vertices.every(Number.isFinite)));
        meshes.forEach((_, i) => {
          const collider = colliders[i];
          const bounds = new Box3();
          const vertices = collider.shape.vertices;
          const cq = new Quaternion().copy(collider.rotation()).normalize();
          const cp = new Vector3().copy(collider.translation());
          for (let j = 0; j < vertices.length; j += 3) {
            bounds.expandByPoint(new Vector3().fromArray(vertices, j).applyQuaternion(cq).add(cp));
          }
          const visual = new Box3().setFromObject(model.getObjectByName(meshes[i]), true);
          assert.ok(bounds.min.distanceTo(visual.min) < 1e-5, `${meshes[i]} 凸包最小边界错位`);
          assert.ok(bounds.max.distanceTo(visual.max) < 1e-5, `${meshes[i]} 凸包最大边界错位`);
        });
      }
    }
  } finally { physics.dispose(); }
});

test('地面是真实 Rapier 碰撞体，动态探针在重力下落后停在地面', async () => {
  const { physics } = await setup();
  try {
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(1, 0.2, 1));
    physics.world.createCollider(RAPIER.ColliderDesc.ball(0.01).setRestitution(0), body);
    for (let i = 0; i < 180; i++) physics.update(1000 / 60);
    assert.ok(Math.abs(body.translation().y - 0.01) < 0.002, `实际高度 ${body.translation().y}`);
  } finally { physics.dispose(); }
});


test('12 电机只设置目标，实际角度通过积分收敛；限位和输入错误不会瞬移刚体', async () => {
  const { physics } = await setup();
  try {
    physics.world.gravity = { x: 0, y: 0, z: 0 };
    physics.bindings[0].body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
    // 悬空隔离地面接触，验证每条轴的电机角度转换而不是接触后的姿态平衡。
    for (const { body } of physics.bindings) {
      const p = body.translation(); body.setTranslation({ x: p.x, y: p.y + 0.5, z: p.z }, true);
    }
    const c = physics.controller;
    const targets = Object.fromEntries([...physics.joints.keys()].map((name, i) => [name, i % 2 ? 135 : 120]));
    const before = c.getActualAngles();
    c.applyPose(targets);
    assert.deepEqual(c.getActualAngles(), before);
    assert.deepEqual(c.getServoAngles(), targets);
    physics.update(1000 / 120);
    const first = c.getActualAngles().LFU;
    assert.ok(Math.abs(first - 90) < 10 && Math.abs(first - 120) > 1, `第一步应逐渐运动，而非瞬间到达：${first}`);
    for (let i = 0; i < 240; i++) physics.update(1000 / 120);
    for (const [name, value] of Object.entries(c.getActualAngles())) {
      assert.ok(Math.abs(value - targets[name]) < 0.1, name + ' 未收敛：' + value);
    }
    assert.throws(() => c.applyPose({ ...targets, LFU: '120' }));
    assert.deepEqual(c.getServoAngles(), targets);
    assert.throws(() => c.setServoAngle('LFH', 120));
    assert.equal(c.setServoAngle('LFU', 500), 180);
    assert.equal(c.setServoAngle('LFD', -100), 0);
    for (let i = 0; i < 240; i++) physics.update(1000 / 120);
    const end = c.getActualAngles();
    assert.ok(Math.abs(end.LFU - 180) < 0.2);
    assert.ok(Math.abs(end.LFD) < 0.2);
    physics.reset();
    for (const angle of Object.values(c.getActualAngles())) assert.ok(Math.abs(angle - 90) < 1e-4);
    for (const { body } of physics.bindings) assert.ok(new Vector3().copy(body.linvel()).length() < 1e-8);
  } finally { physics.dispose(); }
});

test('自由身体受重力和地面约束，12 个铰链锚点持续连接，网格由物理回写', async () => {
  const { physics } = await setup();
  try {
    physics.reset();
    physics.controller.applyPose(poses.stand);
    for (let i = 0; i < 600; i++) physics.update(1000 / 120);
    for (const [name, angle] of Object.entries(physics.controller.getActualAngles())) {
      assert.ok(Math.abs(angle - poses.stand[name]) < 15, name + ' 承重时未保持站立目标：' + angle);
    }
    for (const { joint, parent, child } of physics.joints.values()) {
      const worldAnchor = (body, local) => new Vector3().copy(local)
        .applyQuaternion(new Quaternion().copy(body.rotation())).add(new Vector3().copy(body.translation()));
      assert.ok(worldAnchor(parent, joint.anchor1()).distanceTo(worldAnchor(child, joint.anchor2())) < 0.002);
    }
    for (const { visual, body } of physics.bindings) {
      assert.ok(visual.getWorldPosition(new Vector3()).distanceTo(new Vector3().copy(body.translation())) < 1e-6);
      assert.ok(Number.isFinite(body.translation().y));
    }
  } finally { physics.dispose(); }
});

test('空闲和静态姿态进入休眠，不再持续抖动漂移；新目标会唤醒关节', async () => {
  for (const pose of [null, poses.stand, poses.lieDown]) {
    const { physics } = await setup();
    try {
      if (pose) physics.controller.applyPose(pose);
      for (let i = 0; i < 120; i++) physics.update(1000 / 120);
      const body = physics.bindings[0].body;
      const settled = new Vector3().copy(body.translation());
      assert.ok(physics.bindings.every(binding => binding.body.isSleeping()));
      for (let i = 0; i < 1200; i++) physics.update(1000 / 120);
      assert.ok(new Vector3().copy(body.translation()).distanceTo(settled) < 1e-6);
      assert.ok(physics.bindings.every(binding => new Vector3().copy(binding.body.linvel()).length() === 0));
      physics.controller.setServoAngle('LFU', 120);
      physics.update(1000 / 120);
      assert.ok(physics.bindings.some(binding => !binding.body.isSleeping()));
    } finally { physics.dispose(); }
  }
});

test('连续微调 LFU 时，上肢两端铰链不分离、不侧摆，角度变化连续', async () => {
  for (const pose of [poses.lieDown, poses.stand]) {
    const { physics } = await setup(1, true);
    try {
      physics.controller.applyPose(pose);
      for (let i = 0; i < 120; i++) physics.update(1000 / 120);
      let previous;
      for (let i = 0; i < 600; i++) {
        // 连续五秒缓慢往返拖动，不能靠目标不变时的休眠掩盖抖动。
        const target = 90 + 40 * Math.sin(i / 600 * 2 * Math.PI);
        physics.controller.setServoAngle('LFU', target);
        physics.update(1000 / 120);
        const actual = physics.controller.getActualAngles().LFU;
        if (previous !== undefined) assert.ok(Math.abs(actual - previous) < 1, `LFU 角度跳变：${actual - previous}°`);
        previous = actual;
        for (const name of ['LFU', 'LFD']) {
          const {joint, parent, child, axis} = physics.joints.get(name);
          const parentRotation = new Quaternion().copy(parent.rotation()).normalize();
          const childRotation = new Quaternion().copy(child.rotation()).normalize();
          const a = new Vector3().copy(joint.anchor1()).applyQuaternion(parentRotation).add(parent.translation());
          const b = new Vector3().copy(joint.anchor2()).applyQuaternion(childRotation).add(child.translation());
          assert.ok(a.distanceTo(b) < 0.0002, `${name} 连接点分离超过 0.2mm`);
          const axisError = axis.clone().applyQuaternion(parentRotation).angleTo(axis.clone().applyQuaternion(childRotation));
          assert.ok(axisError < Math.PI / 360, `${name} 轴向侧摆超过 0.5°`);
        }
      }
    } finally { physics.dispose(); }
  }
});
