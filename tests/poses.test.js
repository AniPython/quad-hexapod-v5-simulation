import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, Group, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindRobotJoints } from '../src/joints.js';
import { createRobotPivots, createServoController } from '../src/servoController.js';
import { robotConfig } from '../src/robotConfig.js';
import { poses, poseOptions } from '../src/poses.js';
import { alignModelWithGround } from '../src/modelPlacement.js';

async function setup() {
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const root = new Group();
  root.add(model);
  createRobotPivots(model, bindRobotJoints(model));
  let notifications = 0;
  const controller = createServoController(model, robotConfig, { onPoseChange() {
    notifications++;
    alignModelWithGround(root);
  } });
  alignModelWithGround(root);
  return { model, root, controller, notifications: () => notifications };
}

test('六个姿态均为完整 12 舵机角度，重复切换不会保留上一个姿态的角度', async () => {
  const { controller, notifications } = await setup();
  assert.equal(poseOptions.length, 6);
  assert.ok(Object.values(poses.lieDown).every(angle => angle === 90), '趴下必须与新版 90° 装配零位一致');
  assert.equal(new Set(poseOptions.map(({ id }) => id)).size, 6);
  for (const { id } of poseOptions) {
    assert.deepEqual(Object.keys(poses[id]).sort(), Object.keys(robotConfig).sort());
    const before = notifications();
    assert.deepEqual(controller.applyPose(poses[id]), poses[id]);
    assert.equal(notifications(), before + 1);
    controller.setServoAngle('LFU', 13);
    assert.deepEqual(controller.applyPose(poses[id]), poses[id]);
  }
  assert.ok(Object.values(controller.resetAllAngles()).every((angle) => angle === 90));
});

test('坏姿态在应用前整体拒绝，不留下部分角度或网格旋转', async () => {
  const { model, controller, notifications } = await setup();
  controller.applyPose(poses.stand);
  const before = controller.getServoAngles();
  const rotations = Object.values(robotConfig).map(({ node }) => model.getObjectByName(node).quaternion.clone());
  const count = notifications();
  for (const invalid of [null, [], { LFU: 50 }, { ...poses.stand, UNKNOWN: 90 }, { ...poses.stand, RBD: NaN }, { ...poses.stand, RBD: 181 }, { ...poses.stand, LFD: '90' }]) {
    assert.throws(() => controller.applyPose(invalid), /姿态/);
    assert.deepEqual(controller.getServoAngles(), before);
  }
  assert.equal(notifications(), count);
  Object.values(robotConfig).forEach(({ node }, i) => assert.ok(model.getObjectByName(node).quaternion.equals(rotations[i])));
});

test('趴下、降低、站立、升高按身体实际显示高度排列，模型最低点始终贴地', async () => {
  const { model, root, controller } = await setup();
  const heights = [];
  for (const id of ['lieDown', 'lowerBody', 'stand', 'raiseBody']) {
    controller.applyPose(poses[id]);
    heights.push(new Box3().setFromObject(model.getObjectByName('身体'), true).getCenter(new Vector3()).y);
    assert.ok(Math.abs(new Box3().setFromObject(root, true).min.y) < 1e-8);
  }
  for (let i = 1; i < heights.length; i++) assert.ok(heights[i] - heights[i - 1] > 0.004, `高度应递增：${heights}`);
});

test('抬左/右前腿确实提高对应下肢，其他五条腿仍使用站立角度', async () => {
  const { model, controller } = await setup();
  for (const [id, joint, limb] of [['liftLeftFront', 'LFD', '下肢00'], ['liftRightFront', 'RFD', '下肢03']]) {
    controller.applyPose(poses.stand);
    const baseline = new Box3().setFromObject(model.getObjectByName(limb), true).min.y;
    controller.applyPose(poses[id]);
    const raised = new Box3().setFromObject(model.getObjectByName(limb), true).min.y;
    assert.ok(raised - baseline > 0.025, `${id} 未抬高目标腿`);
    for (const name of Object.keys(robotConfig)) {
      if (name !== joint) assert.equal(poses[id][name], poses.stand[name]);
    }
  }
});

test('预览地面对齐和姿态重置可重复，复位后恢复完整世界变换', async () => {
  const { model, root, controller } = await setup();
  root.position.x = 0.1;
  root.position.z = -0.2;
  root.updateWorldMatrix(true, true);
  const before = [];
  model.traverse((node) => { if (node.isMesh) before.push([node, node.matrixWorld.clone()]); });
  for (const pose of Object.values(poses)) controller.applyPose(pose);
  controller.resetAllAngles();
  before.forEach(([node, matrix]) => node.matrixWorld.elements.forEach((value, i) => assert.ok(Math.abs(value - matrix.elements[i]) < 1e-8)));
  assert.equal(root.position.x, 0.1);
  assert.equal(root.position.z, -0.2);
});
