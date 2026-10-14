import test from 'node:test';
import assert from 'node:assert/strict';
import { createOscillator, sampleOscillators, validateOscillatorParameters } from '../src/oscillator.js';
import { oscillatorServoOrder, oscillatorGaits } from '../src/oscillatorGaits.js';
import { createTimeline } from '../src/timeline.js';

const parameters = () => ({ period: Array(12).fill(1000), amplitude: Array(12).fill(20), offset: Array(12).fill(5), phase: Array(12).fill(0) });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('四数组按固定舵机顺序映射，offset 相对90度，phase使用度', () => {
  assert.deepEqual(oscillatorServoOrder, ['LFD', 'LFU', 'RFU', 'RFD', 'LMD', 'LMU', 'RMU', 'RMD', 'LBD', 'LBU', 'RBU', 'RBD']);
  const p = parameters();
  p.offset = Array.from({ length: 12 }, (_, i) => i);
  oscillatorServoOrder.forEach((name, i) => near(sampleOscillators(p, 250)[name], 110 + i));
  const upper = oscillatorServoOrder.indexOf('LFU');
  p.phase[upper] = 90;
  near(sampleOscillators(p, 0).LFU, 110 + upper);
  near(sampleOscillators(p, 500).LFU, 70 + upper);
  p.amplitude[upper] = -20;
  near(sampleOscillators(p, 0).LFU, 70 + upper);
});

test('不同周期共享连续时间，不在首个周期结束时一起重置', () => {
  const p = parameters();
  p.period[oscillatorServoOrder.indexOf('LFD')] = 1600;
  near(sampleOscillators(p, 1250).LFU, 115);
  near(sampleOscillators(p, 1250).LFD, 95 + 20 * Math.sin(2 * Math.PI * 1250 / 1600));
  p.amplitude[oscillatorServoOrder.indexOf('LMU')] = 0;
  near(sampleOscillators(p, 99999).LMU, 95);
});

test('拒绝缺项、非数字、零周期和超出舵机范围的波形', () => {
  for (const mutate of [p => p.period.pop(), p => p.period[0] = 0, p => p.phase[0] = NaN,
    p => p.offset[0] = '0', p => delete p.amplitude[3], p => p.amplitude[0] = 100]) {
    const p = parameters(); mutate(p);
    assert.throws(() => validateOscillatorParameters(p));
  }
  for (const p of Object.values(oscillatorGaits)) validateOscillatorParameters(p);
});

test('暂停续播、倍速和停止回到相位起点；参数快照和导入不泄露引用', () => {
  let current;
  const engine = createOscillator({ applyPose: pose => (current = pose) });
  assert.equal(current, undefined);
  const p = parameters();
  engine.setParameters(p); p.offset[0] = 80;
  engine.play(); engine.tick(250); near(current.LFU, 115);
  engine.pause(); engine.tick(1000); assert.equal(engine.getState().time, 250);
  engine.setSpeed(2); engine.play(); engine.tick(125); near(current.LFU, 95);
  engine.stop(); assert.equal(engine.getState().time, 0); near(current.LFU, 95);
  const saved = engine.exportJSON();
  assert.deepEqual(Object.keys(JSON.parse(saved)), ['type', 'robot', 'name', 'description', 'steps', 'period', 'amplitude', 'offset', 'phase']);
  assert.equal(JSON.parse(saved).robot, 'hexapod');
  assert.equal(JSON.parse(saved).type, 'oscillator');
  assert.equal(JSON.parse(saved).steps, 3);
  assert.equal(Object.hasOwn(JSON.parse(saved), 'servoOrder'), false);
  engine.getState().parameters.period[0] = 5;
  assert.equal(engine.getState().parameters.period[0], 1000);
  assert.throws(() => engine.importJSON('{"period":[]}'));
  assert.equal(engine.exportJSON(), saved);
  engine.importJSON(saved); assert.equal(engine.exportJSON(), saved);
});

test('振荡器兼容无 type 文件，错误类型或内容不会改变正在播放的步态', () => {
  let current;
  let writes = 0;
  const engine = createOscillator({ applyPose: pose => { writes++; return (current = pose); } });
  engine.setParameters(parameters());
  const saved = engine.exportJSON();
  const data = JSON.parse(saved);
  const legacy = { ...data };
  delete legacy.type;
  engine.importJSON(JSON.stringify(legacy));
  assert.equal(engine.exportJSON(), saved);

  engine.play();
  engine.tick(250);
  const before = engine.getState();
  const beforePose = current;
  const beforeWrites = writes;
  for (const type of ['keyframes', 'unknown', '', null, 1, [], {}]) {
    assert.throws(() => engine.importJSON(JSON.stringify({ ...data, type })), /type/);
    assert.deepEqual(engine.getState(), before);
    assert.deepEqual(current, beforePose);
    assert.equal(writes, beforeWrites);
  }
  assert.throws(() => engine.importJSON(JSON.stringify({ ...data, phase: [] })), /phase/);
  assert.deepEqual(engine.getState(), before);
  assert.equal(writes, beforeWrites);
  const timeline = createTimeline({ applyPose: pose => pose });
  assert.throws(() => engine.importJSON(timeline.exportJSON()), /type/);
  assert.throws(() => timeline.importJSON(saved), /type/);
});

test('当前文件和临时步态不需要顺序标记，载入和重载保持四数组的固定顺序', () => {
  const data = {
    type: 'oscillator', name: '固定顺序步态', description: '按界面顺序排列的数组',
    period: oscillatorServoOrder.map((_, i) => 1000 + i * 100),
    amplitude: oscillatorServoOrder.map((_, i) => i + 1),
    offset: oscillatorServoOrder.map((_, i) => i - 6),
    phase: oscillatorServoOrder.map((_, i) => i * 30),
  };
  const engine = createOscillator({ applyPose: pose => pose });
  engine.importJSON(JSON.stringify(data));
  for (const time of [0, 250, 1250]) {
    const actual = sampleOscillators(engine.getState().parameters, time);
    oscillatorServoOrder.forEach((name, i) => near(actual[name], 90 + data.offset[i]
      + data.amplitude[i] * Math.sin(2 * Math.PI * (time % data.period[i]) / data.period[i] + data.phase[i] * Math.PI / 180)));
  }
  const saved = engine.exportJSON();
  assert.deepEqual(JSON.parse(saved), { ...data, robot: 'hexapod', steps: 3 });
  engine.importJSON(saved);
  assert.equal(engine.exportJSON(), saved);
  const untyped = { ...data };
  delete untyped.type;
  engine.importJSON(JSON.stringify(untyped));
  assert.equal(engine.exportJSON(), saved);
});

test('带顺序标记的四数组按标记载入，错误顺序不会覆盖当前动作', () => {
  const engine = createOscillator({ applyPose: pose => pose });
  const order = [...oscillatorServoOrder].reverse();
  const data = { name: '自定义顺序', servoOrder: order, ...parameters(),
    offset: order.map((_, i) => i),
  };
  engine.importJSON(JSON.stringify(data));
  const pose = sampleOscillators(engine.getState().parameters, 250);
  order.forEach((name, i) => near(pose[name], 110 + i));
  const saved = engine.exportJSON();
  for (const servoOrder of [null, [], order.slice(1), Array(12).fill('LFU'), [...order.slice(1), 'UNKNOWN']]) {
    assert.throws(() => engine.importJSON(JSON.stringify({ ...data, servoOrder })), /servoOrder/);
    assert.equal(engine.exportJSON(), saved);
  }
});

test('自定义步态保存步数，未循环时按步数播放', () => {
  let current;
  const engine = createOscillator({ applyPose: pose => (current = pose) });
  engine.setParameters(parameters());
  engine.setMetadata('测试步态', '四组参数');
  engine.setSteps(2);
  engine.seek(250);
  near(current.LFU, 115);
  assert.equal(engine.getState().time, 250);
  engine.setLoop(false);
  engine.play();
  engine.tick(1000);
  assert.equal(engine.getState().time, 1250);
  assert.equal(engine.getState().status, 'playing');
  engine.tick(750);
  assert.equal(engine.getState().time, 2000);
  assert.equal(engine.getState().status, 'stopped');
  engine.play();
  assert.equal(engine.getState().time, 0);
  const json = engine.exportJSON();
  engine.setMetadata('其他动作', '');
  engine.importJSON(json);
  assert.equal(engine.getState().name, '测试步态');
  assert.equal(engine.getState().description, '四组参数');
  assert.equal(engine.getState().steps, 2);
  assert.equal(JSON.parse(engine.exportJSON()).steps, 2);
  for (const invalid of [0, -1, 1.5, NaN, Infinity, '3']) {
    assert.throws(() => engine.setSteps(invalid), /步数/);
    assert.throws(() => engine.importJSON(JSON.stringify({ ...JSON.parse(json), steps: invalid })), /步数/);
    assert.equal(engine.exportJSON(), json);
  }
});

test('关键帧和振荡器交替接管，暂停另一播放器且保留关键帧', () => {
  let current = Object.fromEntries(oscillatorServoOrder.map(name => [name, 90]));
  const controller = { applyPose: pose => (current = pose), getServoAngles: () => current };
  let oscillator;
  const timeline = createTimeline(controller, { onBeforeApply: () => oscillator?.pause() });
  oscillator = createOscillator(controller, { onBeforeApply: () => timeline.pause() });
  timeline.replaceKeyframes([{ time: 0, servos: current }, { time: 1000, servos: current }]);
  timeline.play(); oscillator.play();
  assert.equal(timeline.getState().status, 'paused');
  assert.equal(oscillator.getState().status, 'playing');
  timeline.play();
  assert.equal(oscillator.getState().status, 'paused');
  assert.equal(timeline.getState().keyframes.length, 2);
});
