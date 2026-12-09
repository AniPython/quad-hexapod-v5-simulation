import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimeline, validateKeyframes } from '../src/timeline.js';
import { robotConfig } from '../src/robotConfig.js';

const pose = (angle) => Object.fromEntries(Object.keys(robotConfig).map((name) => [name, angle]));
function setup(frames = []) {
  let current = pose(90);
  let writes = 0;
  const timeline = createTimeline({
    getServoAngles: () => ({ ...current }),
    applyPose: (angles) => { current = { ...angles }; writes++; return { ...current }; },
  });
  timeline.replaceKeyframes(frames);
  return { timeline, angles: () => current, writes: () => writes };
}
const frame = (time, angle) => ({ time, servos: pose(angle) });

test('旧表情字段在动作导入时移除，关键帧姿态保持完整', () => {
  const { timeline } = setup([{ ...frame(0, 90), face: { mood: 'happy', look: 'left' } },
    { ...frame(400, 120), face: { blink: true } }]);
  const restored = setup().timeline;
  restored.importJSON(timeline.exportJSON());
  const frames = restored.getState().keyframes;
  assert.deepEqual(frames.map(item => item.servos), [pose(90), pose(120)]);
  assert.equal(frames.some(item => Object.hasOwn(item, 'face')), false);
});

test('完整 12 关节在不等长区间按 degree 线性插值', () => {
  const { timeline, angles } = setup([frame(1500, 160), frame(0, 20), frame(500, 100)]);
  timeline.seek(250);
  assert.deepEqual(angles(), pose(60));
  timeline.seek(750);
  assert.deepEqual(angles(), pose(115));
  timeline.seek(500);
  assert.deepEqual(angles(), pose(100));
  timeline.seek(99999);
  assert.deepEqual(angles(), pose(160));
  timeline.seek(-10);
  assert.deepEqual(angles(), pose(20));
});

test('每帧保存独立快照，同一时间更新而非插入重复帧', () => {
  const { timeline, angles } = setup();
  const saved = pose(35);
  timeline.addKeyframe(500, saved);
  saved.LFU = 170;
  const snapshot = timeline.getState();
  snapshot.keyframes[0].servos.LFU = 1;
  assert.equal(timeline.getState().keyframes[0].servos.LFU, 35);
  timeline.addKeyframe(500, pose(70));
  assert.equal(timeline.getState().keyframes.length, 1);
  timeline.addKeyframe(0); // 默认从控制层读取完整的当前角度。
  assert.deepEqual(timeline.getState().keyframes.map(({ time }) => time), [0, 500]);
  assert.deepEqual(angles(), pose(70));
});

test('暂停冻结，继续播放从当前位置开始，停止回到起点，结束后可重播', () => {
  const { timeline, angles, writes } = setup([frame(0, 0), frame(1000, 100)]);
  assert.equal(timeline.play(), true);
  timeline.tick(200);
  assert.equal(timeline.getState().time, 200);
  assert.deepEqual(angles(), pose(20));
  timeline.pause();
  const count = writes();
  timeline.tick(9000);
  assert.equal(timeline.getState().time, 200);
  assert.equal(writes(), count);
  timeline.play();
  timeline.tick(100);
  assert.equal(timeline.getState().time, 300);
  timeline.stop();
  assert.equal(timeline.getState().time, 0);
  assert.equal(timeline.getState().status, 'stopped');
  assert.deepEqual(angles(), pose(0));
  timeline.play();
  timeline.tick(2000);
  assert.equal(timeline.getState().status, 'finished');
  assert.equal(timeline.getState().time, 1000);
  assert.deepEqual(angles(), pose(100));
  timeline.play();
  assert.equal(timeline.getState().time, 0);
  assert.deepEqual(angles(), pose(0));
});

test('速度与循环保留超出时长的余量，循环交界回到第一帧', () => {
  const { timeline, angles } = setup([frame(0, 10), frame(1000, 110)]);
  timeline.setLoop(true);
  timeline.setSpeed(2);
  timeline.play();
  timeline.tick(625);
  assert.equal(timeline.getState().time, 250);
  assert.deepEqual(angles(), pose(35));
  timeline.tick(1875);
  assert.equal(timeline.getState().time, 0);
  assert.deepEqual(angles(), pose(10));
  timeline.setSpeed(0.5);
  timeline.tick(200);
  assert.equal(timeline.getState().time, 100);
  timeline.setLoop(false);
  timeline.tick(2000);
  assert.equal(timeline.getState().status, 'finished');
});

test('空动作和单帧不可播放，首帧前保持姿态，删除所有帧不会产生 NaN', () => {
  const { timeline, angles } = setup();
  assert.equal(timeline.play(), false);
  timeline.addKeyframe(500, pose(40));
  assert.equal(timeline.play(), false);
  timeline.seek(0);
  assert.deepEqual(angles(), pose(40));
  timeline.addKeyframe(1500, pose(140));
  timeline.seek(200);
  assert.deepEqual(angles(), pose(40));
  timeline.seek(1000);
  assert.deepEqual(angles(), pose(90));
  timeline.play();
  timeline.removeKeyframe(1500);
  assert.equal(timeline.getState().time, 500);
  assert.notEqual(timeline.getState().status, 'playing');
  timeline.removeKeyframe(500);
  timeline.setLoop(true);
  timeline.tick(2000);
  assert.equal(timeline.getState().time, 0);
  assert.equal(timeline.play(), false);
});

test('JSON 可往返，坏文件和不完整角度不会替换已有动作', () => {
  const { timeline } = setup([frame(0, 15), frame(1000, 135)]);
  const json = timeline.exportJSON();
  assert.equal(JSON.parse(json).type, 'keyframes');
  const another = setup().timeline;
  another.importJSON(json);
  assert.deepEqual(another.getState().keyframes, timeline.getState().keyframes);
  const before = another.exportJSON();
  for (const invalid of [
    'not json', JSON.stringify({ version: 2, keyframes: [] }),
    JSON.stringify({ version: 1, keyframes: [frame(0, 40), frame(0, 60)] }),
    JSON.stringify({ version: 1, keyframes: [{ time: 0, servos: { LFU: 90 } }] }),
    JSON.stringify({ version: 1, keyframes: [frame(-1, 40)] }),
    JSON.stringify({ version: 1, keyframes: [frame(0, 181)] }),
  ]) {
    assert.throws(() => another.importJSON(invalid));
    assert.equal(another.exportJSON(), before);
  }
});

test('关键帧兼容无 type 文件，错误类型或内容不会改变正在播放的动作', () => {
  const { timeline, angles, writes } = setup([frame(0, 15), frame(1000, 135)]);
  const data = JSON.parse(timeline.exportJSON());
  const legacy = { ...data };
  delete legacy.type;
  const another = setup().timeline;
  another.importJSON(JSON.stringify(legacy));
  assert.equal(another.exportJSON(), timeline.exportJSON());

  timeline.play();
  timeline.tick(250);
  const before = timeline.getState();
  const beforeAngles = angles();
  const beforeWrites = writes();
  for (const type of ['oscillator', 'unknown', '', null, 1, [], {}]) {
    assert.throws(() => timeline.importJSON(JSON.stringify({ ...data, type })), /type/);
    assert.deepEqual(timeline.getState(), before);
    assert.deepEqual(angles(), beforeAngles);
    assert.equal(writes(), beforeWrites);
  }
  assert.throws(() => timeline.importJSON(JSON.stringify({ ...data, keyframes: [{ time: 0, servos: {} }] })), /12 个舵机/);
  assert.deepEqual(timeline.getState(), before);
  assert.equal(writes(), beforeWrites);
});

test('非法时间、角度、速度和时间增量明确报错且不改已保存数据', () => {
  const { timeline } = setup([frame(0, 90), frame(500, 100)]);
  const original = timeline.exportJSON();
  for (const time of [-1, NaN, Infinity, 0.5, '500']) assert.throws(() => timeline.addKeyframe(time, pose(50)));
  for (const angle of [NaN, Infinity, '90', -1, 181]) assert.throws(() => timeline.addKeyframe(1000, { ...pose(90), RBD: angle }));
  for (const speed of [0, -1, NaN, Infinity, '2', 5]) assert.throws(() => timeline.setSpeed(speed));
  for (const delta of [-1, NaN, Infinity]) assert.throws(() => timeline.tick(delta));
  assert.throws(() => timeline.seek(NaN));
  assert.throws(() => timeline.setLoop('yes'));
  assert.throws(() => validateKeyframes({}));
  assert.equal(timeline.exportJSON(), original);
});
