import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BoxGeometry, Group, Mesh, Scene } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fitDistance, visibleModelBounds } from '../src/viewportToolbar.js';
import { initPhysics, createRobotPhysics } from '../src/physics.js';
import { createRobotPivots } from '../src/servoController.js';
import { bindRobotJoints } from '../src/joints.js';
import { poses } from '../src/poses.js';

test('适配视图只包含可见机器人，不包含隐藏模型和足尖辅助球', () => {
  const root = new Group(), hidden = new Group(); hidden.visible = false;
  const geometry = new BoxGeometry(2, 2, 2);
  const model = new Mesh(geometry), invisible = new Mesh(geometry), handle = new Mesh(geometry);
  invisible.position.set(100, 100, 100); hidden.add(invisible);
  handle.position.set(-100, -100, -100); handle.userData.footLeg = 'LF';
  root.add(model, hidden, handle);
  const bounds = visibleModelBounds(root);
  assert.deepEqual(bounds.min.toArray(), [-1, -1, -1]);
  assert.deepEqual(bounds.max.toArray(), [1, 1, 1]);
  geometry.dispose(); model.material.dispose(); invisible.material.dispose(); handle.material.dispose();
});

test('适配距离在窄视图增加，保留完整模型与边距', () => {
  assert.ok(fitDistance(1, 45, 0.5) > fitDistance(1, 45, 1));
  assert.equal(fitDistance(1, 45, 2), fitDistance(1, 45, 1));
  assert.ok(fitDistance(1, 45, 1) * Math.sin(Math.PI / 8) > 1);
});

test('接触点来自真实脚底接触，在空中不生成标记', async () => {
  await initPhysics();
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const scene = new Scene(), root = new Group(); scene.add(root); root.add(model); root.position.y = 0.12;
  createRobotPivots(model, bindRobotJoints(model));
  const physics = createRobotPhysics(model, scene);
  try {
    assert.deepEqual(physics.getGroundContactPoints(), []);
    physics.controller.applyPose(poses.stand);
    for (let i = 0; i < 180; i++) physics.update(1000 / 120);
    const points = physics.getGroundContactPoints();
    assert.ok(points.length > 0);
    for (const point of points) {
      assert.ok(physics.feet.has(point.name));
      assert.ok([point.x, point.y, point.z].every(Number.isFinite));
      assert.ok(Math.abs(point.y) < 0.005);
    }
  } finally { physics.dispose(); }
});
