import { frameMetadata, newFrameId, zeroBodyPose } from './frameMetadata.js';
import { bodyBasePose, createBodyBasePose } from './bodyIK.js';
import { poses } from './poses.js';
import { frameColor } from './frameColors.js';

export function presetBodyPose(servos) {
  const z = servos.LFD;
  if (!Number.isFinite(z) || z < 0 || z > 90 || z % 5 !== 0) return null;
  const base = createBodyBasePose(z);
  return Object.keys(servos).length === Object.keys(base).length
    && Object.entries(base).every(([name, angle]) => servos[name] === angle) ? zeroBodyPose(z) : null;
}
// 编辑状态与 DOM 分离：当前帧的手动修改、一次手势一次撤销，以及不覆盖已有帧的编辑操作。
const clone = (value) => structuredClone(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function planFrameMove(frames, ids, delta) {
  const selected = new Set(ids);
  if (!selected.size || !Number.isSafeInteger(delta)) throw new Error('请选择关键帧并使用整数毫秒偏移');
  if ([...selected].some(id => !frames.some(frame => frame.id === id))) throw new Error('所选关键帧已不存在');
  const occupied = new Set();
  return frames.map(frame => {
    const time = frame.time + (selected.has(frame.id) ? delta : 0);
    if (!Number.isSafeInteger(time) || time < 0) throw new Error('移动后的帧时间超出有效范围');
    if (occupied.has(time)) throw new Error(`${time}ms 已有其他关键帧，整组未移动`);
    occupied.add(time);
    return { ...frame, time };
  }).sort((a, b) => a.time - b.time);
}

export function snapTimelineTime(time, { enabled = true, step = 100, candidates = [], pixelsPerMs = 1 } = {}) {
  const raw = Math.max(0, Math.round(time));
  if (!enabled) return raw;
  const nearest = candidates.filter(Number.isSafeInteger).filter(t => t >= 0)
    .sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw))[0];
  if (nearest !== undefined && Math.abs(nearest - raw) * pixelsPerMs <= 8) return nearest;
  return Math.max(0, Math.round(raw / step) * step);
}

export function createMotionEditor(timeline, { onChange = () => {} } = {}) {
  let draft = null;
  let clipboard = null;
  let undoStack = [];
  let redoStack = [];
  let gesture = null;
  const frameAt = (time) => timeline.getState().keyframes.find(frame => frame.time === time);
  const baseline = (value) => value.sourceTime === null ? value.base : frameAt(value.sourceTime);
  function dirty(value = draft) {
    if (!value) return false;
    const base = baseline(value);
    return !base || !same(base.face, value.face) || base.time !== value.time || base.name !== value.name || !same(base.servos, value.servos) || base.editMode !== value.editMode || !same(base.bodyPose, value.bodyPose);
  }
  function snapshot() {
    return { action: JSON.parse(timeline.exportJSON()), time: timeline.getState().time,
      pose: timeline.getCurrentPose(), draft: clone(draft) };
  }
  function restore(value) {
    draft = clone(value.draft);
    timeline.replaceAction(value.action);
    timeline.seek(value.time, { allowBeyondEnd: true });
    timeline.previewPose(value.pose);
    onChange();
  }
  function remember(before) {
    if (same(before, snapshot())) return;
    undoStack.push(before);
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
  }
  function beginGesture() {
    if (!gesture) gesture = snapshot();
  }
  function endGesture() {
    if (!gesture) return;
    const before = gesture;
    gesture = null;
    remember(before);
    onChange();
  }
  function transact(fn) {
    endGesture();
    const before = snapshot();
    fn();
    remember(before);
    onChange();
  }
  function navigate(time, select = true) {
    endGesture();
    const frame = select ? frameAt(time) : null;
    timeline.seek(time, { allowBeyondEnd: true });
    const base = frame ?? { ...frameMetadata(), time, name: '', servos: timeline.getCurrentPose() };
    const next = { ...frameMetadata(base), sourceTime: frame?.time ?? null, anchorTime: time, time, name: base.name,
      servos: clone(base.servos), base: clone(base) };
    draft = next;
    timeline.previewPose(draft.servos);
    onChange();
  }
  function requireVacant(time, except = null) {
    if (!Number.isSafeInteger(time) || time < 0) throw new Error('请输入非负整数时间，单位为毫秒');
    if (time !== except && frameAt(time)) throw new Error(`${time}ms 已有关键帧，请移动播放头或修改目标时间；已有帧未被覆盖。`);
  }
  function insert(time, pose = timeline.getCurrentPose(), name = draft?.name ?? '', metadata = draft) {
    requireVacant(time);
    transact(() => {
      timeline.addKeyframe(time, pose, name, { metadata: { ...frameMetadata(metadata ?? {}), id: newFrameId() } });
      navigate(time);
    });
  }
  function apply() {
    if (draft?.sourceTime === null || !draft) throw new Error('请先选中要应用修改的关键帧');
    requireVacant(draft.time, draft.sourceTime);
    transact(() => {
      const next = clone(draft);
      draft = null;
      timeline.updateKeyframe(next.sourceTime, next.time, next.servos, next.name, { metadata: next });
      navigate(next.time);
    });
  }
  // 将编辑手势和写回合并为一条撤销记录；校验失败时保留草稿。
  function finishEdit(autoSave = false) {
    if (!autoSave || !draft || draft.sourceTime === null || !dirty()) {
      endGesture();
      return false;
    }
    requireVacant(draft.time, draft.sourceTime);
    const before = gesture ?? snapshot();
    const next = clone(draft);
    gesture = null;
    try {
      timeline.updateKeyframe(next.sourceTime, next.time, next.servos, next.name, { metadata: next });
      navigate(next.time);
    } catch (error) {
      gesture = before;
      throw error;
    }
    remember(before);
    onChange();
    return true;
  }
  function setDraft(field, value) {
    if (!draft) navigate(Math.round(timeline.getState().time));
    beginGesture();
    draft[field] = value;
    onChange();
  }
  function beforePoseEdit() {
    if (!draft) navigate(Math.round(timeline.getState().time));
    // 播放不会改变选中帧。开始编辑时回到明确显示的写入目标。
    if (timeline.getState().time !== draft.anchorTime) {
      timeline.seek(draft.anchorTime, { allowBeyondEnd: true });
      timeline.previewPose(draft.servos);
    }
    beginGesture();
  }
  function poseEdited(bodyPose) {
    if (bodyPose) {
      if (draft.editMode !== 'body') throw new Error('请先切换为身体姿态帧');
      draft.bodyPose = frameMetadata({ ...draft, bodyPose }).bodyPose;
    } else if (draft.editMode === 'body') throw new Error('身体姿态帧不能直接修改舵机');
    draft.servos = timeline.getCurrentPose();
    onChange();
  }
  function move(from, to, duplicate = false, { preservePlayhead = false } = {}) {
    if (from === to && !duplicate) return;
    requireVacant(to, duplicate ? null : from);
    const saved = frameAt(from);
    if (!saved) throw new Error('原关键帧已不存在');
    transact(() => {
      const editing = draft?.sourceTime === from ? clone(draft) : null;
      if (duplicate) {
        timeline.addKeyframe(to, editing?.servos ?? saved.servos, editing?.name ?? saved.name, { preserveTime: preservePlayhead, metadata: { ...frameMetadata(editing ?? saved), id: newFrameId() } });
      } else {
        draft = null;
        timeline.updateKeyframe(from, to, saved.servos, saved.name, { preserveTime: preservePlayhead });
        if (editing) {
          editing.sourceTime = to;
          editing.anchorTime = to;
          if (editing.time === from) editing.time = to;
        }
      }
      const selected = duplicate ? null : editing;
      if (preservePlayhead) {
        const frame = frameAt(to);
        draft = clone(selected ?? { ...frameMetadata(frame), sourceTime: to, anchorTime: to, time: to,
          name: frame.name, servos: frame.servos, base: frame });
      } else {
        navigate(to);
        if (selected) { draft = selected; timeline.previewPose(draft.servos); }
      }
    });
  }
  function moveMany(ids, delta) {
    const action = JSON.parse(timeline.exportJSON());
    action.keyframes = planFrameMove(action.keyframes, ids, delta);
    if (!delta) return;
    const selected = new Set(ids), time = timeline.getState().time;
    transact(() => {
      if (draft?.sourceTime !== null && selected.has(draft?.id)) {
        if (draft.time === draft.sourceTime) draft.time += delta;
        draft.sourceTime += delta;
        draft.anchorTime += delta;
      }
      timeline.replaceAction(action);
      timeline.seek(time, { allowBeyondEnd: true });
      if (draft) timeline.previewPose(draft.servos);
    });
  }
  function getState() {
    return { draft: clone(draft), dirty: dirty(),
      canUndo: undoStack.length > 0 || gesture !== null, canRedo: redoStack.length > 0,
      hasClipboard: clipboard !== null, clipboardCount: clipboard?.length ?? 0 };
  }
  function setFixedInterval(interval, ids = null) {
    if (!Number.isSafeInteger(interval) || interval <= 0) throw new Error('请输入正整数间隔，单位为毫秒');
    const action = JSON.parse(timeline.exportJSON());
    const selected = ids === null ? new Set(action.keyframes.map(frame => frame.id)) : new Set(ids);
    const frames = action.keyframes.filter(frame => selected.has(frame.id));
    if (frames.length !== selected.size) throw new Error('所选关键帧已不存在，请重新选择');
    if (frames.length < 2) throw new Error('至少需要两个关键帧才能设置固定间隔');
    const first = frames[0].time;
    const selectedIndex = action.keyframes.findIndex(frame => frame.time === draft?.sourceTime);
    const time = timeline.getState().time;
    let index = 0, shift = 0, previous = -1;
    action.keyframes.forEach(frame => {
      // Unselected frames follow the preceding selected frame without changing their gaps.
      if (selected.has(frame.id)) shift = first + index++ * interval - frame.time;
      const nextTime = frame.time + shift;
      if (!Number.isSafeInteger(nextTime) || nextTime < 0) throw new Error('间隔过大，调整后的帧时间超出安全范围');
      if (nextTime <= previous) throw new Error('间隔过小，会与选区内未选中的帧重叠或改变顺序，请扩大间隔或连续选择');
      frame.time = nextTime;
      previous = nextTime;
    });
    transact(() => {
      if (selectedIndex >= 0) {
        const nextTime = action.keyframes[selectedIndex].time;
        draft.sourceTime = nextTime;
        draft.anchorTime = nextTime;
        draft.time = nextTime;
      }
      timeline.replaceAction(action);
      timeline.seek(time, { allowBeyondEnd: true });
      if (draft) timeline.previewPose(draft.servos);
    });
  }
  function saveFramePose(servos) {
    if (!draft || draft.sourceTime === null) throw new Error('请先选择要保存数组的关键帧');
    const frame = frameAt(draft.sourceTime);
    if (!frame) throw new Error('所选关键帧已不存在，请重新选择');
    if (draft.editMode === 'body') throw new Error('身体姿态帧不能直接修改舵机');
    const next = clone(servos);
    transact(() => {
      timeline.updateKeyframe(frame.time, frame.time, next, frame.name);
      draft.servos = next;
      timeline.seek(draft.anchorTime, { allowBeyondEnd: true });
      timeline.previewPose(draft.servos);
    });
  }
  return {
    setFrameColor(ids, color) {
      if (!frameColor(color)) throw new Error('关键帧标记颜色无效');
      const selected = new Set(ids);
      if (!selected.size) throw new Error('请先选择关键帧');
      const action = JSON.parse(timeline.exportJSON());
      if ([...selected].some(id => !action.keyframes.some(frame => frame.id === id))) throw new Error('所选关键帧已不存在');
      if (action.keyframes.filter(frame => selected.has(frame.id)).every(frame => frame.markerColor === color)) return;
      const time = timeline.getState().time;
      action.keyframes = action.keyframes.map(frame => selected.has(frame.id) ? { ...frame, markerColor: color } : frame);
      transact(() => {
        if (draft && selected.has(draft.id)) draft.markerColor = color;
        timeline.replaceAction(action);
        timeline.seek(time, { allowBeyondEnd: true });
        if (draft) timeline.previewPose(draft.servos);
      });
    },
    applyQuickPose(id) {
      if (!Object.hasOwn(poses, id)) throw new Error('快捷姿态不存在');
      if (!draft || draft.sourceTime === null) throw new Error('请先选择一个关键帧');
      const saved = frameAt(draft.sourceTime);
      if (!saved) throw new Error('所选关键帧已不存在');
      const servos = clone(poses[id]);
      const bodyPose = draft.editMode === 'body' ? presetBodyPose(servos) : null;
      const metadata = { ...draft, editMode: draft.editMode === 'body' && !bodyPose ? 'servo' : draft.editMode,
        bodyPose: bodyPose ?? zeroBodyPose() };
      transact(() => {
        timeline.updateKeyframe(saved.time, saved.time, servos, saved.name, { metadata });
        draft = { ...draft, servos, editMode: metadata.editMode, bodyPose: metadata.bodyPose };
        timeline.seek(draft.anchorTime, { allowBeyondEnd: true });
        timeline.previewPose(draft.servos);
      });
    },
    setFrameMode(mode) {
      if (!['servo', 'body', 'foot'].includes(mode)) throw new Error('关键帧编辑类型无效');
      if (!draft) navigate(Math.round(timeline.getState().time));
      if (draft.editMode === mode) return;
      transact(() => {
        const next = { ...draft, editMode: mode, bodyPose: zeroBodyPose(),
          servos: mode === 'body' ? { ...bodyBasePose } : clone(draft.servos) };
        if (next.sourceTime !== null) {
          const saved = frameAt(next.sourceTime);
          timeline.updateKeyframe(saved.time, saved.time, next.servos, saved.name, { metadata: next });
        }
        draft = next;
        timeline.previewPose(draft.servos);
      });
    },
    resetBodyFrame() {
      if (draft?.editMode !== 'body' || draft.sourceTime === null) throw new Error('请先选择身体姿态帧');
      transact(() => {
        const saved = frameAt(draft.sourceTime);
        const z = draft.bodyPose.z ?? 30;
        const next = { ...draft, bodyPose: zeroBodyPose(z), servos: createBodyBasePose(z) };
        timeline.updateKeyframe(saved.time, saved.time, next.servos, saved.name, { metadata: next });
        draft = next;
        timeline.previewPose(draft.servos);
      });
    },
    getState, navigate, beginGesture, endGesture, finishEdit, beforePoseEdit, poseEdited, setDraft, apply, insert, move, moveMany, saveFramePose, setFixedInterval,
    revert() {
      if (!draft) return;
      transact(() => {
        const time = draft.anchorTime;
        const selected = draft.sourceTime !== null;
        draft = null;
        navigate(time, selected);
      });
    },
    remove(ids = null) {
      const selected = new Set(ids ?? (draft && draft.sourceTime !== null ? [draft.id] : []));
      if (!selected.size) return 0;
      const action = JSON.parse(timeline.exportJSON());
      if ([...selected].some(id => !action.keyframes.some(frame => frame.id === id))) throw new Error('所选关键帧已不存在');
      action.keyframes = action.keyframes.filter(frame => !selected.has(frame.id));
      const time = Math.round(timeline.getState().time);
      transact(() => {
        if (selected.has(draft?.id)) draft = null;
        timeline.replaceAction(action);
        if (!draft) navigate(time);
        else { timeline.seek(time, { allowBeyondEnd: true }); timeline.previewPose(draft.servos); }
      });
      return selected.size;
    },
    copy(ids = null) {
      const frames = timeline.getState().keyframes;
      const selected = new Set(ids ?? (draft?.sourceTime !== null && draft ? [draft.id] : []));
      if (!selected.size) throw new Error('请先选择要复制的关键帧');
      const sources = frames.filter(frame => selected.has(frame.id)).sort((a, b) => a.time - b.time);
      if (sources.length !== selected.size) throw new Error('所选关键帧已不存在，请重新选择');
      const start = sources[0].time;
      clipboard = sources.map(frame => {
        const value = draft?.id === frame.id && draft.sourceTime === frame.time ? draft : frame;
        return { ...frameMetadata(value), servos: clone(value.servos), name: value.name, offset: frame.time - start };
      });
      onChange();
      return clipboard.length;
    },
    paste() {
      if (!clipboard) throw new Error('请先复制关键帧');
      const at = Math.round(timeline.getState().time);
      // Plan the entire insertion before changing anything, including overflow checks.
      const pasted = clipboard.map(frame => {
        const time = at + frame.offset;
        if (!Number.isSafeInteger(time) || time < 0) throw new Error('粘贴后的帧时间超出有效范围');
        if (clipboard.length === 1) requireVacant(time);
        return { ...frameMetadata(frame), id: newFrameId(), time, servos: clone(frame.servos), name: frame.name };
      });
      const action = JSON.parse(timeline.exportJSON());
      if (clipboard.length > 1) {
        const following = action.keyframes.filter(frame => frame.time >= at);
        if (following.length) {
          const nextTime = pasted[pasted.length - 1].time + 460;
          if (!Number.isSafeInteger(nextTime)) throw new Error('粘贴后的帧时间超出有效范围');
          const shift = Math.max(0, nextTime - Math.min(...following.map(frame => frame.time)));
          action.keyframes = action.keyframes.map(frame => {
            if (frame.time < at) return frame;
            const time = frame.time + shift;
            if (!Number.isSafeInteger(time)) throw new Error('后移后的帧时间超出有效范围');
            return { ...frame, time };
          });
        }
      }
      action.keyframes.push(...pasted);
      transact(() => {
        timeline.replaceAction(action);
        navigate(at);
      });
      return pasted.map(frame => frame.id);
    },
    undo() {
      endGesture();
      if (!undoStack.length) return;
      redoStack.push(snapshot());
      restore(undoStack.pop());
    },
    redo() {
      endGesture();
      if (!redoStack.length) return;
      undoStack.push(snapshot());
      restore(redoStack.pop());
    },
    setMetadata(field, value) {
      beginGesture();
      if (field === 'name') timeline.setName(value);
      else timeline.setDescription(value);
      onChange();
    },
    capture() { return { time: timeline.getState().time, draft: clone(draft) }; },
    restore(value) {
      if (!value) return;
      draft = clone(value.draft);
      undoStack = []; redoStack = []; gesture = null;
      timeline.seek(value.time ?? draft?.anchorTime ?? 0, { allowBeyondEnd: true });
      if (draft && timeline.getState().time === draft.anchorTime) timeline.previewPose(draft.servos);
      onChange();
    },
    reset({ navigate: shouldNavigate = true } = {}) {
      draft = null; undoStack = []; redoStack = []; gesture = null;
      if (shouldNavigate) navigate(Math.round(timeline.getState().time));
      else onChange();
    },
  };
}
