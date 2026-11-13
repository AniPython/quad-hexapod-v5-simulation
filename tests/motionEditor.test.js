import { activeRobot } from '../src/robotProfile.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotionEditor, snapTimelineTime } from '../src/motionEditor.js';
import { createTimeline } from '../src/timeline.js';
import { robotConfig } from '../src/robotConfig.js';

const pose = angle => Object.fromEntries(Object.keys(robotConfig).map(name => [name, angle]));
test('内置动作单帧及多帧复制后切换临时动作，剪贴板保留且源动作不变', () => {
  for (const count of [1, 2]) {
    const { timeline, editor } = setup();
    const source = timeline.exportJSON();
    const frames = timeline.getState().keyframes.slice(0, count);
    editor.navigate(frames[0].time);
    editor.copy(count === 1 ? null : frames.map(frame => frame.id));
    assert.equal(timeline.exportJSON(), source);
    editor.reset();
    timeline.replaceAction({ name: '临时动作', keyframes: [{ time: 0, servos: pose(90) }] });
    const temporary = timeline.exportJSON();
    editor.reset({ navigate: false });
    timeline.importJSON(temporary);
    editor.reset();
    assert.equal(editor.getState().clipboardCount, count);
    editor.navigate(1000, false);
    const ids = editor.paste();
    const pasted = timeline.getState().keyframes.filter(frame => ids.includes(frame.id));
    assert.deepEqual(pasted, frames.map((frame, i) => ({ ...frame, id: ids[i], time: frame.time + 1000 })));
    assert.ok(ids.every(id => !frames.some(frame => frame.id === id)));
    editor.undo();
    assert.equal(timeline.exportJSON(), temporary);
  }
});

test('固定间隔保留非零首帧及帧内容，避开旧时间冲突并支持整次撤销重做', () => {
  const { timeline, editor } = setup();
  timeline.addKeyframe(1000, pose(80), '第三帧');
  editor.move(0, 100);
  editor.navigate(500);
  editor.setDraft('name', '未保存名称');
  editor.endGesture();
  const before = JSON.parse(timeline.exportJSON());
  editor.setFixedInterval(900);
  const after = JSON.parse(timeline.exportJSON());
  assert.deepEqual(after, { ...before, keyframes: before.keyframes.map((frame, i) => ({ ...frame, time: 100 + i * 900 })) });
  assert.equal(editor.getState().draft.sourceTime, 1000);
  assert.equal(editor.getState().draft.name, '未保存名称');
  assert.equal(timeline.getState().time, 500);
  editor.undo();
  assert.deepEqual(JSON.parse(timeline.exportJSON()), before);
  assert.equal(editor.getState().draft.sourceTime, 500);
  editor.redo();
  assert.deepEqual(JSON.parse(timeline.exportJSON()), after);
});

test('多选固定间隔只调整选区，后续帧整体前后移动并保留草稿，可撤销重做', () => {
  for (const interval of [200, 700]) {
    const { timeline, editor } = setup();
    timeline.addKeyframe(1000, pose(80));
    timeline.addKeyframe(1500, pose(85));
    timeline.addKeyframe(1800, pose(95));
    const original = timeline.getState().keyframes;
    editor.navigate(1500);
    editor.setDraft('name', '未保存名称');
    editor.endGesture();
    const before = timeline.exportJSON();
    editor.setFixedInterval(interval, original.slice(1, 3).map(frame => frame.id));
    const shift = interval - 500;
    assert.deepEqual(timeline.getState().keyframes, original.map((frame, i) => ({
      ...frame, time: i < 2 ? frame.time : frame.time + shift,
    })));
    assert.equal(editor.getState().draft.sourceTime, 1500 + shift);
    assert.equal(editor.getState().draft.name, '未保存名称');
    assert.equal(timeline.getState().time, 1500);
    const after = timeline.exportJSON();
    editor.undo(); assert.equal(timeline.exportJSON(), before);
    editor.redo(); assert.equal(timeline.exportJSON(), after);
  }
});

test('非连续选择保留中间未选帧的前置间隔，拒绝交叉及后续帧溢出', () => {
  const { timeline, editor } = setup();
  timeline.addKeyframe(1000, pose(80));
  timeline.addKeyframe(1400, pose(85));
  const frames = timeline.getState().keyframes;
  const ids = [frames[0].id, frames[2].id];
  const before = timeline.exportJSON();
  assert.throws(() => editor.setFixedInterval(400, ids), /间隔过小/);
  assert.equal(timeline.exportJSON(), before);
  editor.setFixedInterval(800, ids);
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [0, 500, 800, 1200]);
  timeline.addKeyframe(Number.MAX_SAFE_INTEGER, pose(90));
  const large = timeline.exportJSON();
  assert.throws(() => editor.setFixedInterval(1000, ids), /安全范围/);
  assert.equal(timeline.exportJSON(), large);
});

test('固定间隔拒绝非法输入及时间溢出，失败不修改动作', () => {
  const { timeline, editor } = setup();
  timeline.addKeyframe(1000, pose(80));
  const before = timeline.exportJSON();
  for (const value of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => editor.setFixedInterval(value));
    assert.equal(timeline.exportJSON(), before);
  }
});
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

test('保存帧数组只更新所选帧角度，保留待应用时间与帧名，整次保存可以撤销和重做', () => {
  const { timeline, editor, editPose, current } = setup();
  const original = JSON.parse(timeline.exportJSON());
  editPose(75);
  editor.setDraft('time', 200);
  editor.setDraft('name', '待应用帧名');
  editor.endGesture();
  editor.saveFramePose(pose(85));
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [0, 500]);
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(85));
  assert.equal(timeline.getState().keyframes[0].name, '起点');
  assert.deepEqual(timeline.getState().keyframes[1], original.keyframes[1]);
  assert.deepEqual(JSON.parse(timeline.exportJSON()).rootMotion, original.rootMotion);
  assert.equal(editor.getState().draft.time, 200);
  assert.equal(editor.getState().draft.name, '待应用帧名');
  assert.deepEqual(current(), pose(85));
  editor.undo();
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  assert.deepEqual(current(), pose(75));
  editor.redo();
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(85));
  assert.deepEqual(current(), pose(85));
});

test('保存帧数组拒绝非法姿态及未选中的帧，失败保留帧数据和编辑姿态', () => {
  const { timeline, editor, current } = setup();
  const original = timeline.exportJSON();
  const draft = editor.getState().draft;
  assert.throws(() => editor.saveFramePose(pose(181)), /角度无效/);
  assert.equal(timeline.exportJSON(), original);
  assert.deepEqual(editor.getState().draft, draft);
  assert.deepEqual(current(), pose(60));
  editor.navigate(250);
  assert.throws(() => editor.saveFramePose(pose(85)), /请先选择/);
  assert.equal(timeline.exportJSON(), original);
});

test('姿态调整只在当前帧生效，切换时读取已保存姿态，不保留跨帧缓存', () => {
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
  assert.deepEqual(current(), pose(60));
  assert.equal(editor.getState().draft.name, '起点');
  assert.equal(editor.getState().dirty, false);
  assert.equal(timeline.exportJSON(), original);
  editPose(80);
  const saved = editor.capture();
  const restored = createMotionEditor(timeline);
  restored.restore(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(current(), pose(80));
  restored.navigate(500);
  assert.deepEqual(current(), pose(120));
});

test('整次姿态拖动只撤销一步，撤销和反撤销同时恢复当前编辑姿态', () => {
  const { editor, editPose, current } = setup();
  editPose(70, false);
  editPose(80, false);
  // 捕获当前编辑状态不应结束拖动手势。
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

test('应用可以移动时间及清空帧名，时间冲突整体拒绝且保留当前修改', () => {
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
  assert.equal(editor.getState().dirty, false);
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
  assert.equal(editor.getState().dirty, false);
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
  editor.navigate(0);
  editPose(80);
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
  assert.equal(editor.getState().dirty, true);
});

test('姿态始终手动应用，旧状态中的自动写入设置不会恢复，元数据可撤销', () => {
  const { timeline, editor, editPose } = setup();
  editor.restore({ ...editor.capture(), autoWrite: true });
  editPose(75, false);
  editPose(90);
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  assert.equal(editor.getState().dirty, true);
  editor.undo();
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  assert.equal(editor.getState().canUndo, false);
  editor.redo();
  editor.apply();
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(90));
  editor.setMetadata('name', '新动作');
  editor.endGesture();
  editor.undo();
  assert.equal(timeline.getState().name, '测试动作');
  assert.deepEqual(timeline.getState().rootMotion, { distancePerCycle: 0.1, turnPerCycle: 0 });
});

test('播放头与选择独立；重新编辑时回到所选帧，当前修改可以还原', () => {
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
  assert.equal(editor.getState().dirty, false);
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

test('删除帧可恢复其原姿态和当前修改，新修改会使旧反撤销失效', () => {
  const { timeline, editor, editPose, current } = setup();
  editPose(85);
  editor.remove();
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [500]);
  assert.equal(editor.getState().dirty, false);
  editor.undo();
  assert.equal(editor.getState().draft.sourceTime, 0);
  assert.deepEqual(current(), pose(85));
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  editPose(95);
  assert.equal(editor.getState().canRedo, false);
});

test('切换位置后不恢复旧的未应用姿态，旧缓存状态也不会恢复', () => {
  const { editor, editPose, current } = setup();
  editor.navigate(250);
  editPose(100);
  editor.navigate(0);
  editPose(80);
  editor.move(0, 250);
  assert.deepEqual(current(), pose(80));
  editor.navigate(250, false);
  assert.equal(editor.getState().draft.sourceTime, null);
  assert.deepEqual(current(), pose(60));
  editor.revert();
  assert.equal(editor.getState().dirty, false);
  editor.navigate(250);
  assert.deepEqual(current(), pose(60));
  editor.restore({ ...editor.capture(), parked: [['frame:250', { servos: pose(100) }]] });
  editor.navigate(250);
  assert.deepEqual(current(), pose(60));
});

test('拖动移动和复制关键帧保留播放头，全程不发出跳转时间，撤销亦保留', () => {
  const { timeline, editor, editPose, changes } = setup();
  editPose(80);
  timeline.seek(250);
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


test('自动保存只在编辑结束写回，整个手势一次撤销并可重做', () => {
  const { timeline, editor, editPose } = setup();
  editPose(75, false);
  editPose(85, false);
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  assert.equal(editor.finishEdit(true), true);
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(85));
  assert.equal(editor.getState().dirty, false);
  assert.equal(editor.finishEdit(true), false);
  editor.undo();
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(60));
  assert.equal(editor.getState().canUndo, false);
  editor.redo();
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(85));
});

test('关闭自动保存保留草稿，重新开启写回；无选中帧不自动插入', () => {
  const { timeline, editor } = setup();
  editor.setDraft('name', '新帧名');
  editor.finishEdit(false);
  assert.equal(timeline.getState().keyframes[0].name, '起点');
  editor.finishEdit(true);
  assert.equal(timeline.getState().keyframes[0].name, '新帧名');
  editor.navigate(250);
  editor.setDraft('name', '新草稿');
  assert.equal(editor.finishEdit(true), false);
  assert.equal(timeline.getState().keyframes.length, 2);
});

test('自动保存拒绝冲突与非法时间，保留草稿，修正后可保存', () => {
  const { timeline, editor } = setup();
  for (const time of [500, null, -1, 1.5]) {
    editor.setDraft('time', time);
    assert.throws(() => editor.finishEdit(true));
    assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [0, 500]);
    assert.equal(editor.getState().draft.time, time);
  }
  editor.setDraft('time', 200);
  editor.finishEdit(true);
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [200, 500]);
  editor.undo();
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [0, 500]);
});

test('足尖帧保留角度、支持保存导入和撤销重做', () => {
  const { timeline, editor, editPose } = setup();
  const original = timeline.getCurrentPose();
  editor.setFrameMode('foot');
  assert.deepEqual(timeline.getCurrentPose(), original);
  editPose(75, false);
  editor.finishEdit(true);
  assert.equal(timeline.getState().keyframes[0].editMode, 'foot');
  assert.deepEqual(timeline.getState().keyframes[0].servos, pose(75));
  editor.undo();
  assert.deepEqual(timeline.getState().keyframes[0].servos, original);
  editor.redo();
  const exported = JSON.parse(timeline.exportJSON());
  timeline.replaceAction(exported);
  assert.equal(timeline.getState().keyframes[0].editMode, 'foot');
  editor.setFrameMode('servo');
  assert.deepEqual(timeline.getCurrentPose(), pose(75));
});


test('多选整体移动允许占用组内旧时间，保留 UUID、间隔、草稿及播放头，一次撤销重做', () => {
  const { timeline, editor, editPose } = setup();
  timeline.addKeyframe(2000, pose(80), '组外帧');
  editor.navigate(500);
  editPose(75);
  editor.setDraft('name', '待保存名称');
  editor.endGesture();
  const before = timeline.exportJSON();
  const draft = editor.getState().draft;
  const ids = timeline.getState().keyframes.slice(0, 2).map(frame => frame.id);
  editor.moveMany(ids, 500);
  const moved = timeline.getState().keyframes;
  assert.deepEqual(moved.map(frame => frame.time), [500, 1000, 2000]);
  assert.deepEqual(moved.slice(0, 2).map(frame => frame.id), ids);
  assert.equal(editor.getState().draft.sourceTime, 1000);
  assert.equal(editor.getState().draft.name, '待保存名称');
  assert.deepEqual(editor.getState().draft.servos, pose(75));
  assert.equal(timeline.getState().time, 500);
  const after = timeline.exportJSON();
  editor.undo();
  assert.equal(timeline.exportJSON(), before);
  assert.deepEqual(editor.getState().draft, draft);
  editor.redo();
  assert.equal(timeline.exportJSON(), after);
});

test('整组移动遇到组外冲突、负时间、丢失帧或溢出时整体拒绝，零偏移无撤销记录', () => {
  const { timeline, editor } = setup();
  timeline.addKeyframe(1000, pose(80));
  const ids = timeline.getState().keyframes.slice(0, 2).map(frame => frame.id);
  const before = timeline.exportJSON();
  const draft = editor.getState().draft;
  for (const delta of [500, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => editor.moveMany(ids, delta));
    assert.equal(timeline.exportJSON(), before);
    assert.deepEqual(editor.getState().draft, draft);
  }
  assert.throws(() => editor.moveMany(['missing'], 100));
  assert.throws(() => editor.moveMany([], 100));
  editor.moveMany(ids, 0);
  assert.equal(editor.getState().canUndo, false);
});


test('多帧复制保留间隔、类型和当前草稿，粘贴生成新 UUID，整组撤销重做', () => {
  const { timeline, editor, editPose } = setup();
  editor.navigate(500); editor.setFrameMode('foot');
  timeline.addKeyframe(1200, pose(80), '身体帧', { metadata: { editMode: activeRobot.id === 'quad' ? 'body' : 'servo', bodyPose: { x: 2, y: 3, r: 4, rx: 5, ry: 6, z: 30 } } });
  editPose(75);
  editor.setDraft('name', '复制草稿'); editor.setDraft('time', 700); editor.endGesture();
  const originals = timeline.getState().keyframes;
  const ids = originals.map(frame => frame.id);
  assert.equal(editor.copy(ids.slice().reverse()), 3);
  assert.equal(editor.getState().clipboardCount, 3);
  editor.navigate(2000, false);
  const before = timeline.exportJSON();
  const pastedIds = editor.paste();
  const pasted = timeline.getState().keyframes.filter(frame => pastedIds.includes(frame.id));
  assert.deepEqual(pasted.map(frame => frame.time), [2000, 2500, 3200]);
  assert.deepEqual(pasted.map(frame => frame.editMode), ['servo', 'foot', activeRobot.id === 'quad' ? 'body' : 'servo']);
  assert.deepEqual(pasted[1].servos, pose(75));
  assert.equal(pasted[1].name, '复制草稿');
  assert.deepEqual(pasted[2].bodyPose, originals[2].bodyPose);
  assert.ok(pastedIds.every(id => !ids.includes(id)));
  const after = timeline.exportJSON();
  editor.undo(); assert.equal(timeline.exportJSON(), before);
  editor.redo(); assert.equal(timeline.exportJSON(), after);
  editor.navigate(4000, false);
  const repeatedIds = editor.paste();
  assert.ok(repeatedIds.every(id => !ids.includes(id) && !pastedIds.includes(id)));
});

test('多帧粘贴插入并整体后移原帧，保留元数据和间距，可一次撤销重做', () => {
  for (const at of [0, 200, 500]) {
    const { timeline, editor } = setup();
    timeline.addKeyframe(800, pose(80));
    const originals = timeline.getState().keyframes;
    editor.copy(originals.slice(0, 2).map(frame => frame.id));
    editor.navigate(at, false);
    const before = timeline.exportJSON();
    const ids = editor.paste();
    const frames = timeline.getState().keyframes;
    assert.deepEqual(frames.filter(frame => ids.includes(frame.id)).map(frame => frame.time), [at, at + 500]);
    const firstFollowing = originals.find(frame => frame.time >= at).time;
    assert.deepEqual(frames.filter(frame => !ids.includes(frame.id)), originals.map(frame => ({
      ...frame, time: frame.time < at ? frame.time : frame.time + at + 960 - firstFollowing,
    })));
    const after = timeline.exportJSON();
    editor.undo(); assert.equal(timeline.exportJSON(), before);
    editor.redo(); assert.equal(timeline.exportJSON(), after);
  }
});

test('多帧粘贴时间或后移时间溢出时不留下部分帧，剪贴板仍可用', () => {
  const { timeline, editor } = setup();
  const ids = timeline.getState().keyframes.map(frame => frame.id);
  editor.copy(ids);
  timeline.addKeyframe(Number.MAX_SAFE_INTEGER, pose(80));
  editor.navigate(500, false);
  const before = timeline.exportJSON();
  assert.throws(() => editor.paste(), /后移/);
  assert.equal(timeline.exportJSON(), before);
  assert.equal(editor.getState().clipboardCount, 2);
  editor.navigate(Number.MAX_SAFE_INTEGER, false);
  assert.throws(() => editor.paste());
  assert.equal(timeline.exportJSON(), before);
  editor.navigate(3000, false);
  assert.equal(editor.paste().length, 2);
  assert.throws(() => editor.copy([]));
  assert.throws(() => editor.copy(['missing']));
});


test('整组删除保留未选中帧及剪贴板，一次撤销重做，也可删除全部帧', () => {
  const { timeline, editor } = setup();
  timeline.addKeyframe(1200, pose(75));
  const ids = timeline.getState().keyframes.slice(0, 2).map(frame => frame.id);
  editor.copy(ids);
  const before = timeline.exportJSON();
  assert.equal(editor.remove(ids), 2);
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.time), [1200]);
  assert.equal(editor.getState().clipboardCount, 2);
  const after = timeline.exportJSON();
  editor.undo(); assert.equal(timeline.exportJSON(), before);
  editor.redo(); assert.equal(timeline.exportJSON(), after);
  assert.throws(() => editor.remove(['missing']));
  assert.equal(timeline.exportJSON(), after);
  assert.equal(editor.remove([]), 0);
  editor.remove(timeline.getState().keyframes.map(frame => frame.id));
  assert.equal(timeline.getState().keyframes.length, 0);
  editor.undo(); assert.equal(timeline.exportJSON(), after);
});


test('关键帧颜色可批量设置、撤销、复制和导入，保留未应用姿态', () => {
  const { timeline, editor, editPose } = setup();
  timeline.addKeyframe(1200, pose(80));
  const ids = timeline.getState().keyframes.slice(0, 2).map(frame => frame.id);
  editPose(75);
  const before = timeline.exportJSON(), draft = editor.getState().draft;
  editor.setFrameColor(ids, 'purple');
  assert.deepEqual(timeline.getState().keyframes.map(frame => frame.markerColor), ['purple', 'purple', 'blue']);
  assert.deepEqual(editor.getState().draft.servos, pose(75));
  const after = timeline.exportJSON();
  editor.undo(); assert.equal(timeline.exportJSON(), before); assert.deepEqual(editor.getState().draft, draft);
  editor.redo(); assert.equal(timeline.exportJSON(), after);
  editor.copy(ids); editor.navigate(2000, false);
  const pasted = editor.paste();
  assert.ok(timeline.getState().keyframes.filter(frame => pasted.includes(frame.id)).every(frame => frame.markerColor === 'purple'));
  const exported = timeline.exportJSON();
  timeline.importJSON(exported);
  assert.equal(timeline.exportJSON(), exported);
  assert.throws(() => editor.setFrameColor(ids, 'invalid'));
  assert.throws(() => editor.setFrameColor(['missing'], 'red'));
  assert.equal(timeline.exportJSON(), exported);
});

test('六种帧颜色可保存，旧文件缺省为蓝色，非法颜色导入不覆盖动作', () => {
  const { timeline, editor } = setup();
  const id = timeline.getState().keyframes[0].id;
  for (const color of ['blue', 'red', 'orange', 'yellow', 'green', 'purple']) {
    editor.setFrameColor([id], color);
    assert.equal(timeline.getState().keyframes[0].markerColor, color);
  }
  const legacy = JSON.parse(timeline.exportJSON());
  legacy.keyframes.forEach(frame => delete frame.markerColor);
  timeline.importJSON(JSON.stringify(legacy));
  assert.ok(timeline.getState().keyframes.every(frame => frame.markerColor === 'blue'));
  const before = timeline.exportJSON();
  const invalid = JSON.parse(before); invalid.keyframes[0].markerColor = '#123456';
  assert.throws(() => timeline.importJSON(JSON.stringify(invalid)));
  assert.equal(timeline.exportJSON(), before);
});
