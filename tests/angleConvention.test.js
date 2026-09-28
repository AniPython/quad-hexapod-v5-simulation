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
import { modelCalibration, previousModelAngleShift } from '../src/modelCalibration.js';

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
  const old = Object.fromEntries(oscillatorServoOrder.map((name, i) => [name, name.startsWith('L') ? 40 + i : 120 + i]));
  const timeline = createTimeline({ applyPose: pose => pose });
  timeline.importJSON(JSON.stringify({ version: 1, keyframes: [{ time: 0, servos: old }], rootMotion: { distancePerCycle: 0, turnPerCycle: 0, lateralPerCycle: -0.02 } }));
  const pose = timeline.getState().keyframes[0].servos;
  for (const name of oscillatorServoOrder) assert.equal(pose[name], (name.startsWith('L') ? 180 - old[name] : old[name]) - previousModelAngleShift[name]);
  const saved = timeline.exportJSON();
  assert.equal(JSON.parse(saved).version, 3);
  assert.equal(JSON.parse(saved).modelCalibration, modelCalibration);
  timeline.importJSON(saved); assert.equal(timeline.exportJSON(), saved);
  assert.throws(() => timeline.importJSON(JSON.stringify({ version: 2, angleSpace: 'unknown', keyframes: [] })));
  assert.equal(timeline.exportJSON(), saved);
});

test('旧振荡器完整波形转换，正负振幅和偏移均保持；新版不二次转换', () => {
  const old = { servoOrder: oscillatorServoOrder, period: Array.from({ length: 12 }, (_, i) => 1000 + i * 100), amplitude: Array.from({ length: 12 }, (_, i) => i % 2 ? -20 : 20), offset: oscillatorServoOrder.map(name => name.endsWith('D') ? (name.startsWith('L') ? -45 : 45) : -10), phase: Array.from({ length: 12 }, (_, i) => i * 30) };
  const oscillator = createOscillator({ applyPose: pose => pose });
  oscillator.importJSON(JSON.stringify(old));
  for (const t of [0, 125, 700, 2400]) {
    const before = sampleOscillators(old, t);
    const after = sampleOscillators(oscillator.getState().parameters, t);
    for (const name of oscillatorServoOrder) assert.ok(Math.abs(after[name] - ((name.startsWith('L') ? 180 - before[name] : before[name]) - previousModelAngleShift[name])) < 1e-9);
  }
  const saved = oscillator.exportJSON();
  oscillator.importJSON(saved); assert.equal(oscillator.exportJSON(), saved);
  assert.throws(() => oscillator.importJSON(JSON.stringify({ ...old, version: 99 })));
  assert.equal(oscillator.exportJSON(), saved);
});

test('旧版 logical 动作换算到趴下零位一次；越界或错误标定文件不会覆盖当前动作', () => {
  const timeline = createTimeline({ applyPose: pose => pose });
  const old = Object.fromEntries(Object.entries(poses.stand).map(([name, angle]) => [name, angle + previousModelAngleShift[name]]));
  timeline.importJSON(JSON.stringify({ version: 2, angleSpace: 'logical', keyframes: [{time: 0, servos: old}] }));
  for (const [name, angle] of Object.entries(timeline.getState().keyframes[0].servos)) assert.ok(Math.abs(angle - poses.stand[name]) < 1e-9);
  const saved = timeline.exportJSON();
  assert.throws(() => timeline.importJSON(JSON.stringify({ version: 2, angleSpace: 'logical', keyframes: [{time: 0, servos: {...old, LFD: 0}}] })), /超出范围/);
  assert.throws(() => timeline.importJSON(JSON.stringify({...JSON.parse(saved), modelCalibration: 'unknown'})), /角度约定/);
  assert.equal(timeline.exportJSON(), saved);
  timeline.importJSON(saved); assert.equal(timeline.exportJSON(), saved);

  const oscillator = createOscillator({ applyPose: pose => pose });
  const current = oscillator.getState().parameters;
  const previous = {...current, servoOrder: oscillatorServoOrder, offset: current.offset.map((v, i) => v + previousModelAngleShift[oscillatorServoOrder[i]])};
  oscillator.importJSON(JSON.stringify({ version: 2, angleSpace: 'logical', ...previous }));
  for (const t of [0, 250, 900]) {
    const a = sampleOscillators(current, t), b = sampleOscillators(oscillator.getState().parameters, t);
    oscillatorServoOrder.forEach(name => assert.ok(Math.abs(a[name] - b[name]) < 1e-9));
  }
  const oscillatorSaved = oscillator.exportJSON();
  assert.throws(() => oscillator.importJSON(JSON.stringify({ version: 2, angleSpace: 'logical', ...previous, offset: Array(12).fill(0) })), /超出范围/);
  assert.throws(() => oscillator.importJSON(JSON.stringify({...JSON.parse(oscillatorSaved), modelCalibration: 'unknown'})), /角度约定/);
  assert.equal(oscillator.exportJSON(), oscillatorSaved);
});
