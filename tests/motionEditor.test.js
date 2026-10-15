import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotionEditor, snapTimelineTime } from '../src/motionEditor.js';
import { createTimeline } from '../src/timeline.js';
import { robotConfig } from '../src/robotConfig.js';

const pose = angle => Object.fromEntries(Object.keys(robotConfig).map(name => [name, angle]));
function setup() {
  let current = pose(90);
  const changes = [];
  const timeline = createTimeline({ getServoAngles: () => ({ ...current }),
    applyPose: angles => (current = { ...angles }) }, { onChange: state => changes.push(state.time) });
  timeline.replaceAction({ name: '测试动作', rootMotion: { distancePerCycle: 0.1, turnPerCycle: 0 },
    keyframes: [{ time: 0, name: '起点', servos: pose(60) }, { time: 500, name: '终点', servos: pose(120) }] });
  const editor = createMotionEditor(timeline);
  editor.navigate(0);
  const editPose = (angle, end = true) => {
    editor.beforePoseEdit();
    current = pose(angle);
    editor.poseEdited();
    if (end) editor.endGesture();
  };
  return { timeline, editor, editPose, changes, current: () => current };
}

test('切换帧、预览和重新载入编辑状态均保留独立草稿，动作数据不受影响', () => {
  const { timeline, editor, editPose, current } = setup();
  const original = timeline.exportJSON();
  editPose(75);
  editor.setDraft('name', '抬腿');
  editor.endGesture();
  editor.navigate(500);
  editPose(135);
  editor.navigate(250);
  assert.deepEqual(current(), pose(90));
  editor.navigate(0);
  assert.deepEqual(current(), pose(75));
  assert.equal(editor.getState().draft.name, '抬腿');
  assert.equal(editor.getState().pending.length, 2);
  assert.equal(timeline.exportJSON(), original);
  const saved = editor.capture();
  const restored = createMotionEditor(timeline);
  restored.restore(JSON.parse(JSON.stringify(saved)));
  restored.navigate(500);
  assert.deepEqual(current(), pose(135));
  assert.equal(restored.getState().pending.length, 2);
});

test('整次姿态拖动只撤销一步，撤销和重做同时恢复预览姿态及草稿', () => {
  const { editor, editPose, current } = setup();
  editPose(70, false);
  editPose(80, false);
  // 持久化草稿不应结束拖动手势。
  editor.capture();
  editPose(95);
  editor.undo();
  assert.deepEqual(current(), pose(60));
  assert.equal(editor.getState().dirty, false);
  assert.equal(editor.getState().canUndo, false);
  editor.redo();
  assert.deepEqual(current(), pose(95));
  assert.equal(editor.getState().dirty, true);
});

test('应用可以移动时间及清空帧名，时间冲突整体拒绝且保留草稿', () => {
  const { timeline, editor, editPose } = setup();
  editPose(80);
  editor.setDraft('time', 500);
  editor.endGesture();
  const before = timeline.exportJSON();
  assert.throws(() => editor.apply(), /已有关键帧/);
  assert.equal(timeline.exportJSON(), before);
  assert.equal(editor.getState().dirty, true);
  editor.setDraft('time', 200);
  editor.setDraft('name', '');
  editor.apply();
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [200, 500]);
  assert.equal(timeline.getState().keyframes[0].name, '');
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(80));
  assert.equal(editor.getState().pending.length, 0);
  editor.undo();
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [0, 500]);
  assert.equal(editor.getState().dirty, true);
});

test('在播放头时间插入支持末帧以外；冲突不自动偏移或覆盖', () => {
  const { timeline, editor, editPose } = setup();
  const original = timeline.exportJSON();
  assert.throws(() => editor.insert(0), /已有关键帧/);
  editor.navigate(500);
  assert.throws(() => editor.insert(timeline.getState().time), /已有关键帧/);
  assert.equal(timeline.exportJSON(), original);
  editor.navigate(200);
  editor.insert(timeline.getState().time);
  assert.equal(editor.getState().draft.sourceTime, 200);
  editor.navigate(900);
  assert.equal(timeline.getState().time, 900);
  editPose(100);
  editor.insert(900);
  assert.equal(editor.getState().pending.length, 0);
  assert.deepEqual(timeline.getState().keyframes.at(-1).servos, pose(100));
  assert.throws(() => editor.insert(Number.MAX_SAFE_INTEGER + 1));
});

test('复制帧及拖动复制使用独立快照，粘贴冲突不会损伤原帧', () => {
  const { timeline, editor, editPose } = setup();
  editor.copy();
  editPose(80);
  editor.navigate(250);
  editor.paste();
  assert.deepEqual(timeline.getState().keyframes.find(frame => frame.time === 250).servos, pose(60));
  const before = timeline.exportJSON();
  assert.throws(() => editor.paste(), /已有关键帧/);
  assert.equal(timeline.exportJSON(), before);
  editor.move(0, 350, true);
  assert.deepEqual(timeline.getState().keyframes.find(frame => frame.time === 350).servos, pose(80));
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  editor.undo();
  assert.equal(timeline.getState().keyframes.some(frame => frame.time === 350), false);
});

test('拖动帧只调整时间，未应用姿态随帧保留，并能整体撤销重做', () => {
  const { timeline, editor, editPose, current } = setup();
  editPose(85);
  editor.move(0, 200);
  assert.equal(editor.getState().draft.sourceTime, 200);
  assert.equal(editor.getState().draft.time, 200);
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  assert.deepEqual(current(), pose(85));
  editor.undo();
  assert.equal(editor.getState().draft.sourceTime, 0);
  assert.deepEqual(current(), pose(85));
  editor.redo();
  assert.equal(editor.getState().draft.sourceTime, 200);
  assert.equal(editor.getState().pending.length, 1);
});

test('自动写入姿态保留手势撤销粒度，元数据与身体运动也可正确恢复', () => {
  const { timeline, editor, editPose } = setup();
  editor.setAutoWrite(true);
  editPose(75, false);
  editPose(90);
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(90));
  assert.equal(editor.getState().dirty, false);
  editor.undo();
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  assert.equal(editor.getState().canUndo, false);
  editor.redo();
  editor.setMetadata('name', '新动作');
  editor.endGesture();
  editor.undo();
  assert.equal(timeline.getState().name, '测试动作');
  assert.deepEqual(timeline.getState().rootMotion, { distancePerCycle: 0.1, turnPerCycle: 0 });
});

test('播放头与选择独立；重新编辑时回到所选帧且保留此前草稿', () => {
  const { timeline, editor, editPose } = setup();
  editPose(80);
  timeline.play();
  timeline.tick(200);
  assert.equal(editor.getState().draft.sourceTime, 0);
  assert.equal(timeline.getState().time, 200);
  editPose(85);
  assert.equal(timeline.getState().time, 0);
  assert.equal(timeline.getState().status, 'paused');
  editor.revert();
  assert.equal(editor.getState().pending.length, 0);
  editor.undo();
  assert.equal(editor.getState().dirty, true);
});

test('吸附按像素容差对齐帧及播放头，也支持网格与临时关闭', () => {
  assert.equal(snapTimelineTime(123, { step: 50 }), 100);
  assert.equal(snapTimelineTime(123, { step: 50, enabled: false }), 123);
  assert.equal(snapTimelineTime(123, { candidates: [120], pixelsPerMs: 1 }), 120);
  assert.equal(snapTimelineTime(123, { candidates: [120], pixelsPerMs: 4 }), 100);
  assert.equal(snapTimelineTime(-50), 0);
});

test('删除帧可恢复其原姿态和未应用草稿，新修改会使旧重做失效', () => {
  const { timeline, editor, editPose, current } = setup();
  editPose(85);
  editor.remove();
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [500]);
  assert.equal(editor.getState().pending.length, 0);
  editor.undo();
  assert.equal(editor.getState().draft.sourceTime, 0);
  assert.deepEqual(current(), pose(85));
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  editPose(95);
  assert.equal(editor.getState().canRedo, false);
});

test('新姿态草稿和移入同一时刻的帧草稿可以分别返回和还原', () => {
  const { editor, editPose, current } = setup();
  editor.navigate(250);
  editPose(100);
  editor.navigate(0);
  editPose(80);
  editor.move(0, 250);
  assert.equal(editor.getState().pending.length, 2);
  assert.deepEqual(current(), pose(80));
  editor.navigate(250, false);
  assert.equal(editor.getState().draft.sourceTime, null);
  assert.deepEqual(current(), pose(100));
  editor.revert();
  assert.equal(editor.getState().pending.length, 1);
  editor.navigate(250);
  assert.deepEqual(current(), pose(80));
});

test('拖动移动和复制关键帧保留播放头，全程不发出跳转时间，撤销亦保留', () => {
  const { timeline, editor, editPose, changes } = setup();
  editPose(80);
  editor.navigate(250);
  changes.length = 0;
  editor.move(0, 200, false, { preservePlayhead: true });
  assert.equal(timeline.getState().time, 250);
  assert.ok(changes.length > 0 && changes.every(time => time === 250));
  assert.equal(editor.getState().draft.sourceTime, 200);
  assert.deepEqual(editor.getState().draft.servos, pose(80));
  assert.equal(editor.getState().dirty, true);
  editor.undo();
  assert.equal(timeline.getState().time, 250);
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [0, 500]);
  editor.redo();
  changes.length = 0;
  editor.move(200, 800, true, { preservePlayhead: true });
  assert.equal(timeline.getState().time, 250);
  assert.ok(changes.every(time => time === 250));
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [200, 500, 800]);
  assert.deepEqual(timeline.getState().keyframes.at(-1).servos, pose(80));
});
