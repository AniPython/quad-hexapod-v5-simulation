import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindRobotJoints, legAssemblies } from '../src/joints.js';
import { createRobotPivots, createServoController } from '../src/servoController.js';
import { createTimeline } from '../src/timeline.js';
import { createOscillator, sampleOscillators } from '../src/oscillator.js';
import { oscillatorServoOrder } from '../src/oscillatorGaits.js';
import { poses } from '../src/poses.js';

test('真实模型站立工作区：所有腿减小上关节向后，减小下关节向下', async () => {
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  for (const leg of legAssemblies) {
    const center = () => new Box3().setFromObject(model.getObjectByName(leg.lowerLimb), true).getCenter(new Vector3());
    for (const suffix of ['U', 'D']) {
      controller.applyPose(poses.stand);
      const neutral = poses.stand[leg.name + suffix];
      controller.setServoAngle(leg.name + suffix, neutral + 10);
      const increased = center();
      controller.setServoAngle(leg.name + suffix, neutral - 10);
      const decreased = center();
      if (suffix === 'U') assert.ok(decreased.z > increased.z + 0.001, `${leg.name} 减小应向后 +Z`);
      else assert.ok(decreased.y < increased.y - 0.001, `${leg.name} 减小应向下 -Y`);
    }
  }
});

test('旧关键帧迁移一次，保存新版后重载不重复翻转，保留身体运动', () => {
  const old = Object.fromEntries(oscillatorServoOrder.map((name, i) => [name, 40 + i]));
  const timeline = createTimeline({ applyPose: pose => pose });
  timeline.importJSON(JSON.stringify({ version: 1, keyframes: [{ time: 0, servos: old }], rootMotion: { distancePerCycle: 0, turnPerCycle: 0, lateralPerCycle: -0.02 } }));
  const pose = timeline.getState().keyframes[0].servos;
  for (const name of oscillatorServoOrder) assert.equal(pose[name], name.startsWith('L') ? 180 - old[name] : old[name]);
  const saved = timeline.exportJSON();
  assert.equal(JSON.parse(saved).version, 2);
  timeline.importJSON(saved); assert.equal(timeline.exportJSON(), saved);
  assert.throws(() => timeline.importJSON(JSON.stringify({ version: 2, angleSpace: 'unknown', keyframes: [] })));
  assert.equal(timeline.exportJSON(), saved);
});

test('旧振荡器完整波形转换，正负振幅和偏移均保持；新版不二次转换', () => {
  const old = { period: Array.from({ length: 12 }, (_, i) => 1000 + i * 100), amplitude: Array.from({ length: 12 }, (_, i) => i % 2 ? -20 : 20), offset: Array(12).fill(-10), phase: Array.from({ length: 12 }, (_, i) => i * 30) };
  const oscillator = createOscillator({ applyPose: pose => pose });
  oscillator.importJSON(JSON.stringify(old));
  for (const t of [0, 125, 700, 2400]) {
    const before = sampleOscillators(old, t);
    const after = sampleOscillators(oscillator.getState().parameters, t);
    for (const name of oscillatorServoOrder) assert.ok(Math.abs(after[name] - (name.startsWith('L') ? 180 - before[name] : before[name])) < 1e-9);
  }
  const saved = oscillator.exportJSON();
  oscillator.importJSON(saved); assert.equal(oscillator.exportJSON(), saved);
  assert.throws(() => oscillator.importJSON(JSON.stringify({ ...old, version: 99 })));
  assert.equal(oscillator.exportJSON(), saved);
});
