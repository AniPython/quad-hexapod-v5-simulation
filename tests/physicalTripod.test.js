import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Group, Quaternion, Scene, Vector3 } from 'three';
import { initPhysics, createRobotPhysics } from '../src/physics.js';
import { createRobotPivots } from '../src/servoController.js';
import { bindRobotJoints } from '../src/joints.js';
import { createTimeline } from '../src/timeline.js';
import { poses } from '../src/poses.js';
import { createPhysicalTripodGait } from '../src/physicalTripod.js';
import { physicalConfig } from '../src/physicalConfig.js';

async function simulate(id) {
  await initPhysics();
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const scene = new Scene();
  const root = new Group(); root.position.y = 0.08;
  scene.add(root); root.add(model);
  createRobotPivots(model, bindRobotJoints(model));
  const physics = createRobotPhysics(model, scene);
  try {
    physics.controller.applyPose(poses.stand);
    for (let i = 0; i < 240; i++) physics.update(1000 / 120);
    const body = physics.bindings[0].body;
    const start = new Vector3().copy(body.translation());
    const startRotation = new Quaternion().copy(body.rotation()).normalize();
    const timeline = createTimeline(physics.controller);
    timeline.replaceAction(createPhysicalTripodGait(id));
    timeline.setLoop(true); timeline.play();
    let maxTilt = 0;
    let footSamples = 0;
    let samples = 0;
    for (let i = 0; i < 648; i++) { // 三个完整 1800ms 周期。
      physics.update(1000 / 120, ms => timeline.tick(ms));
      const delta = new Quaternion().copy(body.rotation()).normalize().multiply(startRotation.clone().invert());
      const up = new Vector3(0, 1, 0).applyQuaternion(delta);
      maxTilt = Math.max(maxTilt, Math.acos(Math.max(-1, Math.min(1, up.y))) * 180 / Math.PI);
      if (i % 12 === 0) { footSamples += physics.getFootContacts().length; samples++; }
    }
    const travel = new Vector3().copy(body.translation()).sub(start);
    const delta = new Quaternion().copy(body.rotation()).normalize().multiply(startRotation.clone().invert());
    const forward = new Vector3(0, 0, -1).applyQuaternion(delta);
    const yaw = Math.atan2(-forward.x, -forward.z) * 180 / Math.PI;
    return { travel, yaw, maxTilt, meanFootContacts: footSamples / samples };
  } finally { physics.dispose(); }
}

test('SG90 标称速度和力矩、模型质量、重心及脚底摩擦已写入真实物理世界', async () => {
  assert.equal(physicalConfig.sg90.maxSpeedDegPerSecond, 500);
  assert.ok(Math.abs(physicalConfig.sg90.maxTorqueNm - 0.1765197) < 1e-7);
  assert.ok(physicalConfig.friction.foot > physicalConfig.friction.upper);
  await initPhysics();
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const scene = new Scene(); scene.add(model);
  createRobotPivots(model, bindRobotJoints(model));
  const physics = createRobotPhysics(model, scene);
  try {
    const mass = physicalConfig.mass;
    const expectedMass = mass.chassisKg + 6 * (mass.upperServoKg + mass.upperLinkKg + mass.lowerServoKg + mass.lowerLimbKg)
      + physicalConfig.ballast.massKg;
    assert.ok(Math.abs(physics.getTotalMass() - expectedMass) < 1e-4);
    assert.ok(Number.isFinite(physics.getCenterOfMass().y));
    assert.equal(physics.feet.size, 6);
    physics.controller.setServoAngle('LFU', 180);
    physics.update(1000 / 120);
    const reference = physics.controller.getMotorReferences().LFU;
    assert.ok(Math.abs(Math.abs(reference) - Math.PI * 500 / 180 / 120) < 1e-5);
    assert.equal(physics.joints.get('LFU').joint.limitsEnabled(), true);
  } finally { physics.dispose(); }
});

test('可选配重会改变 Rapier 实际质量与重心，不生成地面接触', async () => {
  await initPhysics();
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const loadModel = async () => (await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const sceneA = new Scene(); const modelA = await loadModel(); sceneA.add(modelA);
  createRobotPivots(modelA, bindRobotJoints(modelA));
  const base = createRobotPhysics(modelA, sceneA);
  const baseCenter = base.getCenterOfMass(); const baseMass = base.getTotalMass(); base.dispose();
  const sceneB = new Scene(); const modelB = await loadModel(); sceneB.add(modelB);
  createRobotPivots(modelB, bindRobotJoints(modelB));
  const weighted = createRobotPhysics(modelB, sceneB, { ballastMassKg: 0.02, ballastPosition: [0, 0, -0.03] });
  try {
    assert.ok(Math.abs(weighted.getTotalMass() - (baseMass - physicalConfig.ballast.massKg + 0.02)) < 1e-4);
    assert.ok(weighted.getCenterOfMass().y < baseCenter.y);
    assert.equal(weighted.bindings[0].colliders.at(-1).isSensor(), true);
    assert.throws(() => createRobotPhysics(modelB, sceneB, { ballastMassKg: -1 }));
  } finally { weighted.dispose(); }
});

test('tripod 前进和后退：三个周期有真实地面接触、位移方向正确且机身不倒', async () => {
  const forward = await simulate('forward');
  const backward = await simulate('backward');
  assert.ok(forward.travel.z < -0.05, `前进位移 ${forward.travel.z}`);
  assert.ok(backward.travel.z > 0.05, `后退位移 ${backward.travel.z}`);
  for (const result of [forward, backward]) {
    assert.ok(Math.abs(result.travel.x) < 0.07, `侧偏 ${result.travel.x}`);
    assert.ok(Math.abs(result.yaw) < 20, `偏航 ${result.yaw}`);
    assert.ok(result.maxTilt < 12, `倾斜 ${result.maxTilt}`);
    assert.ok(result.meanFootContacts > 2.5, `平均接地脚数 ${result.meanFootContacts}`);
  }
});

test('tripod 左右转：三个周期真实转向相反，保持脚底接触和身体直立', async () => {
  const left = await simulate('turnLeft');
  const right = await simulate('turnRight');
  assert.ok(left.yaw > 40, `左转角 ${left.yaw}`);
  assert.ok(right.yaw < -40, `右转角 ${right.yaw}`);
  for (const result of [left, right]) {
    assert.ok(result.maxTilt < 12, `倾斜 ${result.maxTilt}`);
    assert.ok(result.meanFootContacts > 2.5, `平均接地脚数 ${result.meanFootContacts}`);
  }
});

test('侧行步态在物理世界向目标侧移动；偏航与前后漂移单独留待校准', async () => {
  const left = await simulate('strafeLeft');
  const right = await simulate('strafeRight');
  assert.ok(left.travel.x < -0.05, `左平移 ${left.travel.x}`);
  assert.ok(right.travel.x > 0.05, `右平移 ${right.travel.x}`);
  assert.ok(left.maxTilt < 12 && right.maxTilt < 12);
  assert.ok(left.meanFootContacts > 2.5 && right.meanFootContacts > 2.5);
});
