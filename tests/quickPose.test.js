import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotionEditor } from '../src/motionEditor.js';
import { createTimeline } from '../src/timeline.js';
import { activeRobot } from '../src/robotProfile.js';
import { poses, poseOptions } from '../src/poses.js';

for (const mode of activeRobot.id === 'quad' ? ['servo', 'foot', 'body'] : ['servo', 'foot']) {
  test(`${activeRobot.id} ${mode}: 全部快捷姿态精确写入当前帧，保留其他帧和草稿，一次撤销重做`, () => {
    for (const preset of poseOptions) {
      let current = { ...poses.stand };
      const timeline = createTimeline({ getServoAngles: () => current, applyPose: value => (current = { ...value }) });
      timeline.replaceKeyframes([{ time: 0, name: '起点', servos: poses.stand }, { time: 500, name: '其他帧', servos: poses.lieDown }]);
      const editor = createMotionEditor(timeline);
      editor.navigate(0);
      editor.setFrameMode(mode);
      editor.setDraft('name', '未保存名字'); editor.endGesture();
      const before = timeline.exportJSON(), draft = editor.getState().draft;
      editor.applyQuickPose(preset.id);
      const frames = timeline.getState().keyframes;
      assert.deepEqual(frames[0].servos, poses[preset.id]);
      assert.deepEqual(frames[1].servos, poses.lieDown);
      assert.equal(frames[0].id, draft.id);
      assert.equal(frames[0].name, '起点');
      assert.equal(editor.getState().draft.name, '未保存名字');
      assert.equal(frames[0].editMode, mode === 'body' && preset.id.startsWith('lift') ? 'servo' : mode);
      if (frames[0].editMode === 'body') assert.equal(frames[0].bodyPose.z, poses[preset.id].LFD);
      assert.deepEqual(current, poses[preset.id]);
      const after = timeline.exportJSON();
      if (after !== before || JSON.stringify(editor.getState().draft) !== JSON.stringify(draft)) {
        editor.undo(); assert.equal(timeline.exportJSON(), before); assert.deepEqual(editor.getState().draft, draft);
        editor.redo(); assert.equal(timeline.exportJSON(), after);
      }
      assert.throws(() => editor.applyQuickPose('missing'));
      editor.navigate(250, false);
      assert.throws(() => editor.applyQuickPose(preset.id));
      assert.equal(timeline.exportJSON(), after);
    }
  });
}
