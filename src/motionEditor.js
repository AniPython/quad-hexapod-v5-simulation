// 编辑状态与 DOM 分离：姿态草稿、一次手势一次撤销，以及不覆盖已有帧的编辑操作。
const clone = (value) => structuredClone(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function snapTimelineTime(time, { enabled = true, step = 50, candidates = [], pixelsPerMs = 1 } = {}) {
  const raw = Math.max(0, Math.round(time));
  if (!enabled) return raw;
  const nearest = candidates.filter(Number.isSafeInteger).filter(t => t >= 0)
    .sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw))[0];
  if (nearest !== undefined && Math.abs(nearest - raw) * pixelsPerMs <= 8) return nearest;
  return Math.max(0, Math.round(raw / step) * step);
}

export function createMotionEditor(timeline, { onChange = () => {} } = {}) {
  let draft = null;
  let parked = new Map();
  let clipboard = null;
  let autoWrite = false;
  let undoStack = [];
  let redoStack = [];
  let gesture = null;
  const frameAt = (time) => timeline.getState().keyframes.find(frame => frame.time === time);
  const keyFor = (value) => `${value.sourceTime === null ? 'new' : 'frame'}:${value.anchorTime}`;
  const baseline = (value) => value.sourceTime === null ? value.base : frameAt(value.sourceTime);
  function dirty(value = draft) {
    if (!value) return false;
    const base = baseline(value);
    return !base || base.time !== value.time || base.name !== value.name || !same(base.servos, value.servos);
  }
  function park() {
    if (!draft) return;
    if (dirty()) parked.set(keyFor(draft), clone(draft));
    else parked.delete(keyFor(draft));
  }
  function snapshot() {
    return { action: JSON.parse(timeline.exportJSON()), time: timeline.getState().time,
      pose: timeline.getCurrentPose(), draft: clone(draft), parked: clone([...parked]) };
  }
  function restore(value) {
    draft = clone(value.draft);
    parked = new Map(clone(value.parked));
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
    park();
    const frame = select ? frameAt(time) : null;
    timeline.seek(time, { allowBeyondEnd: true });
    const base = frame ?? { time, name: '', servos: timeline.getCurrentPose() };
    const next = { sourceTime: frame?.time ?? null, anchorTime: time, time, name: base.name,
      servos: clone(base.servos), base: clone(base) };
    draft = clone(parked.get(keyFor(next)) ?? next);
    timeline.previewPose(draft.servos);
    onChange();
  }
  function requireVacant(time, except = null) {
    if (!Number.isSafeInteger(time) || time < 0) throw new Error('请输入非负整数时间，单位为毫秒');
    if (time !== except && frameAt(time)) throw new Error(`${time}ms 已有关键帧，请移动播放头或修改目标时间；已有帧未被覆盖。`);
  }
  function insert(time, pose = timeline.getCurrentPose(), name = draft?.name ?? '') {
    requireVacant(time);
    transact(() => {
      park();
      parked.delete(`new:${time}`);
      if (draft?.sourceTime === null && draft.anchorTime === time) draft = null;
      timeline.addKeyframe(time, pose, name);
      navigate(time);
    });
  }
  function apply() {
    if (draft?.sourceTime === null || !draft) throw new Error('请先选中要应用修改的关键帧');
    requireVacant(draft.time, draft.sourceTime);
    transact(() => {
      const next = clone(draft);
      parked.delete(keyFor(next));
      // 清除旧草稿后再修改，避免导航时重新停放旧的源帧。
      draft = null;
      timeline.updateKeyframe(next.sourceTime, next.time, next.servos, next.name);
      navigate(next.time);
    });
  }
  function setDraft(field, value) {
    if (!draft) navigate(Math.round(timeline.getState().time));
    beginGesture();
    draft[field] = value;
    park();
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
  function poseEdited() {
    draft.servos = timeline.getCurrentPose();
    if (autoWrite && draft.sourceTime !== null) {
      const saved = frameAt(draft.sourceTime);
      timeline.updateKeyframe(saved.time, saved.time, draft.servos, saved.name);
    }
    park();
    onChange();
  }
  function move(from, to, duplicate = false, { preservePlayhead = false } = {}) {
    if (from === to && !duplicate) return;
    requireVacant(to, duplicate ? null : from);
    const saved = frameAt(from);
    if (!saved) throw new Error('原关键帧已不存在');
    transact(() => {
      park();
      const pending = parked.get(`frame:${from}`);
      if (duplicate) {
        timeline.addKeyframe(to, pending?.servos ?? saved.servos, pending?.name ?? saved.name, { preserveTime: preservePlayhead });
      } else {
        draft = null;
        parked.delete(`frame:${from}`);
        timeline.updateKeyframe(from, to, saved.servos, saved.name, { preserveTime: preservePlayhead });
        if (pending) {
          pending.sourceTime = to;
          pending.anchorTime = to;
          if (pending.time === from) pending.time = to;
          parked.set(`frame:${to}`, pending);
        }
      }
      if (preservePlayhead) {
        const frame = frameAt(to);
        draft = clone(parked.get(`frame:${to}`) ?? { sourceTime: to, anchorTime: to, time: to,
          name: frame.name, servos: frame.servos, base: frame });
      } else navigate(to);
    });
  }
  function getState() {
    const pending = new Map(parked);
    if (draft) {
      if (dirty()) pending.set(keyFor(draft), draft);
      else pending.delete(keyFor(draft));
    }
    return { draft: clone(draft), dirty: dirty(), pending: [...pending.values()].map(clone),
      canUndo: undoStack.length > 0 || gesture !== null, canRedo: redoStack.length > 0,
      hasClipboard: clipboard !== null, autoWrite };
  }
  return {
    getState, navigate, beginGesture, endGesture, beforePoseEdit, poseEdited, setDraft, apply, insert, move,
    revert() {
      if (!draft) return;
      transact(() => {
        const time = draft.anchorTime;
        const selected = draft.sourceTime !== null;
        parked.delete(keyFor(draft));
        draft = null;
        navigate(time, selected);
      });
    },
    remove() {
      if (draft?.sourceTime === null || !draft) return;
      transact(() => {
        const at = draft.sourceTime;
        parked.delete(keyFor(draft));
        draft = null;
        timeline.removeKeyframe(at);
        navigate(Math.round(timeline.getState().time));
      });
    },
    copy() {
      if (draft?.sourceTime === null || !draft) throw new Error('请先选择要复制的关键帧');
      clipboard = { servos: clone(draft.servos), name: draft.name };
      onChange();
    },
    paste() {
      if (!clipboard) throw new Error('请先复制关键帧');
      insert(Math.round(timeline.getState().time), clipboard.servos, clipboard.name);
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
    setAutoWrite(value) { endGesture(); autoWrite = Boolean(value); onChange(); },
    setMetadata(field, value) {
      beginGesture();
      if (field === 'name') timeline.setName(value);
      else timeline.setDescription(value);
      onChange();
    },
    capture() { park(); return { time: timeline.getState().time, draft: clone(draft), parked: clone([...parked]), autoWrite }; },
    restore(value) {
      if (!value) return;
      draft = clone(value.draft);
      parked = new Map(clone(value.parked ?? []));
      autoWrite = Boolean(value.autoWrite);
      undoStack = []; redoStack = []; gesture = null;
      timeline.seek(value.time ?? draft?.anchorTime ?? 0, { allowBeyondEnd: true });
      if (draft && timeline.getState().time === draft.anchorTime) timeline.previewPose(draft.servos);
      onChange();
    },
    reset({ navigate: shouldNavigate = true } = {}) {
      draft = null; parked.clear(); undoStack = []; redoStack = []; gesture = null;
      if (shouldNavigate) navigate(Math.round(timeline.getState().time));
      else onChange();
    },
  };
}
