import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Group, Scene, Quaternion, Vector3 } from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { initPhysics, createRobotPhysics } from '../src/physics.js';
import { bindRobotJoints } from '../src/joints.js';
import { createRobotPivots, createServoController } from '../src/servoController.js';
import { poses } from '../src/poses.js';

async function setup(scale = 1) {
  await initPhysics();
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const scene = new Scene();
  const root = new Group(); root.scale.setScalar(scale); scene.add(root); root.add(model);
  createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  return { scene, root, model, controller, physics: createRobotPhysics(model, scene) };
}

test('真实模型创建 13 刚体、25 零件凸包和固定地面；调试数据来自 Rapier', async () => {
  const { physics, scene } = await setup();
  try {
    assert.equal(physics.bindings.length, 13);
    assert.equal(physics.robotColliderCount, 25);
    assert.equal(physics.world.colliders.len(), 26);
    assert.equal(physics.world.bodies.len(), 14);
    assert.ok(physics.bindings.every(({ body }) => body.isKinematic()));
    assert.equal(physics.debug.visible, false);
    physics.setDebugVisible(true);
    assert.equal(physics.debug.children.length, 26);
    assert.ok(physics.debug.children.every(line => line.geometry.getAttribute('position').count > 0));
    physics.setDebugVisible(false);
    assert.equal(physics.debug.visible, false);
  } finally { physics.dispose(); physics.dispose(); }
  assert.equal(scene.getObjectByName('RapierColliderDebug'), undefined);
});

test('关节组合、位移、转向与缩放后的碰撞形状保持模型世界坐标对齐', async () => {
  const { physics, root, model, controller } = await setup(1.5);
  try {
    for (const pose of [poses.stand, poses.liftLeftFront, poses.lieDown]) {
      controller.applyPose(pose);
      root.position.set(0.2, 0.05, -0.3); root.rotation.y = 0.8;
      physics.update(1000 / 60);
      for (const { body, node, colliders, meshes } of physics.bindings) {
        const p = node.getWorldPosition(new Vector3());
        const q = node.getWorldQuaternion(new Quaternion()).normalize();
        assert.ok(p.distanceTo(new Vector3().copy(body.translation())) < 1e-6);
        const rotation = new Quaternion().copy(body.rotation()).normalize();
        assert.ok(q.angleTo(rotation) < 1e-5);
        assert.ok(colliders.every(collider => collider.shape.vertices.every(Number.isFinite)));
        colliders.forEach((collider, i) => {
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
