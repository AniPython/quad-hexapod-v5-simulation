import { activeRobot, robotStorageKey } from './robotProfile.js';
// 时间轴 UI：记录、预览和播放操作，插值由 timeline.js 统一完成。
import { highlightJSON } from './jsonHighlight.js';
import { robotConfig } from './robotConfig.js';
import { createMotionEditor, snapTimelineTime } from './motionEditor.js';

export function createTimelinePanel({ onEditModeChange = () => {}, onTemporaryActionActivate = () => {} } = {}) {
  const temporaryActionStorageKey = robotStorageKey('temporary-action');
  const editorStorageKey = robotStorageKey('temporary-action-editor');
  const panel = document.querySelector('#timeline-panel');
  const draftTime = panel.querySelector('#keyframe-time');
  const draftName = panel.querySelector('#keyframe-name');
  const update = panel.querySelector('#update-keyframe');
  const add = panel.querySelector('#add-keyframe');
  const remove = panel.querySelector('#remove-keyframe');
  const play = panel.querySelector('#timeline-play');
  const pause = panel.querySelector('#timeline-pause');
  const stop = panel.querySelector('#timeline-stop');
  const copyToTemporary = document.querySelector('#copy-to-temporary-motion');
  const loop = panel.querySelector('#timeline-loop');
  const speed = panel.querySelector('#timeline-speed');
  const scrub = panel.querySelector('#timeline-scrub');
  const markers = panel.querySelector('#timeline-markers');
  const targetMarker = panel.querySelector('#keyframe-target-marker');
  const cursor = panel.querySelector('#timeline-cursor');
  const ticks = panel.querySelector('#timeline-ticks');
  const viewport = panel.querySelector('#timeline-viewport');
  const content = panel.querySelector('#timeline-content');
  const snap = panel.querySelector('#timeline-snap');
  const step = panel.querySelector('#timeline-step');
  const position = panel.querySelector('#timeline-position');
  const draftStatus = panel.querySelector('#keyframe-draft-status');
  const draftList = panel.querySelector('#keyframe-drafts');
  const seekTime = panel.querySelector('#timeline-seek-time');
  const autoWrite = panel.querySelector('#keyframe-auto-write');
  const undo = panel.querySelector('#timeline-undo');
  const redo = panel.querySelector('#timeline-redo');
  const copy = panel.querySelector('#keyframe-copy');
  const paste = panel.querySelector('#keyframe-paste');
  const revert = panel.querySelector('#revert-keyframe');
  const message = panel.querySelector('#timeline-message');
  const save = document.querySelector('#save-motion');
  const newMotion = document.querySelector('#new-motion');
  const load = document.querySelector('#load-motion');
  const loadConfirm = document.querySelector('#load-motion-confirm');
  const loadConfirmTitle = document.querySelector('#load-motion-confirm-title');
  const loadConfirmDescription = document.querySelector('#load-motion-confirm-description');
  const loadCancel = document.querySelector('#load-motion-cancel');
  const loadContinue = document.querySelector('#load-motion-continue');
  const file = document.querySelector('#motion-file');
  const sampleOpen = document.querySelector('#motion-sample-open');
  const samplePanel = document.querySelector('#motion-sample-panel');
  const sampleCode = document.querySelector('#motion-sample-code');
  const sampleStatus = document.querySelector('#motion-sample-status');
  const sampleCopy = document.querySelector('#motion-sample-copy');
  const sampleCopyPython = document.querySelector('#motion-sample-copy-python');
  const sampleClose = document.querySelector('#motion-sample-close');
  const descriptionInput = document.querySelector('#motion-description');
  const nameInput = document.querySelector('#motion-name');
  const temporaryMotionButton = document.querySelector('#temporary-motion');
  const editModeRadios = [...panel.querySelectorAll('[name="motion-edit-mode"]')];
  const sampleHandle = document.querySelector('#motion-sample-drag-handle');
  const listeners = new AbortController();
  let timeline = null;
  let markerSignature = '';
  let tickSignature = '';
  let draftSignature = '';
  let disposed = false;
  let sampleJSON = '';
  let editable = false;
  let temporaryActionJSON = readTemporaryAction();
  let activeTemporaryAction = false;
  let editor = null;
  let displayEnd = 500;
  let pixelsPerMs = 1;
  let drag = null;
  let suppressMarkerClick = false;
  let lastPersistedEditor = '';
  let confirmAction = null;

  function showMessage(text, type = 'info') {
    message.textContent = text;
    message.classList.remove('info', 'warning');
    message.classList.add(type);
  }

  function readTemporaryAction() {
    try {
      const stored = localStorage.getItem(temporaryActionStorageKey);
      if (!stored) return '';
      const parsed = JSON.parse(stored);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.keyframes)) {
        throw new Error('临时动作数据格式无效');
      }
      return stored;
    } catch {
      try { localStorage.removeItem(temporaryActionStorageKey); } catch { /* 浏览器存储不可用。 */ }
      return '';
    }
  }

  function persistTemporaryAction() {
    try { localStorage.setItem(temporaryActionStorageKey, temporaryActionJSON); }
    catch { showMessage('浏览器本地存储不可用，临时动作暂时只保存在当前页面。', 'warning'); }
  }
  function persistEditor() {
    if (!editor || !activeTemporaryAction) return;
    const value = JSON.stringify({ action: temporaryActionJSON, editor: editor.capture() });
    if (value === lastPersistedEditor) return;
    lastPersistedEditor = value;
    try { localStorage.setItem(editorStorageKey, value); }
    catch { showMessage('草稿无法写入浏览器，当前页面内仍可继续编辑。', 'warning'); }
  }

  function clearTemporaryAction() {
    temporaryActionJSON = '';
    activeTemporaryAction = false;
    try { localStorage.removeItem(temporaryActionStorageKey); } catch { /* 浏览器存储不可用。 */ }
    renderTemporaryMotionButton();
  }

  function renderTemporaryMotionButton() {
    let motionName = '';
    if (temporaryActionJSON) {
      try { motionName = JSON.parse(temporaryActionJSON).name?.trim() ?? ''; } catch { /* 后续恢复时会清理无效快照。 */ }
    }
    temporaryMotionButton.textContent = temporaryActionJSON
      ? `临时动作-${motionName || '未命名动作'}`
      : '未载入临时动作';
    temporaryMotionButton.title = temporaryActionJSON ? '载入已保存的临时动作' : '将当前动作保存为临时动作';
    temporaryMotionButton.setAttribute('aria-pressed', String(activeTemporaryAction));
  }

  function saveTemporaryAction() {
    if (!timeline) return;
    const nextJSON = timeline.exportJSON();
    if (nextJSON !== temporaryActionJSON) {
      temporaryActionJSON = nextJSON;
      persistTemporaryAction();
    }
    activeTemporaryAction = true;
    renderTemporaryMotionButton();
  }

  function restoreTemporaryAction() {
    try {
      editor?.reset();
      timeline.importJSON(temporaryActionJSON);
      editor?.reset();
      try {
        const saved = JSON.parse(localStorage.getItem(editorStorageKey) ?? 'null');
        if (saved?.action === temporaryActionJSON) editor?.restore(saved.editor);
      } catch { /* 旧草稿失效不影响动作载入。 */ }
      saveTemporaryAction();
      syncMetadataFromTimeline();
      render();
      return true;
    } catch (error) {
      clearTemporaryAction();
      showMessage(`本地临时动作无法载入，已清除失效数据：${error.message}`, 'warning');
      return false;
    }
  }

  function deactivateTemporaryAction() {
    editor?.endGesture();
    persistEditor();
    setEditMode(false);
    activeTemporaryAction = false;
    editor?.reset();
    renderTemporaryMotionButton();
  }

  function syncMetadataFromTimeline() {
    const state = timeline.getState();
    nameInput.value = state.name;
    descriptionInput.value = state.description;
  }

  function setEditMode(nextEditable) {
    if (nextEditable && !activeTemporaryAction) {
      if (temporaryActionJSON) {
        if (!restoreTemporaryAction()) saveTemporaryAction();
      } else saveTemporaryAction();
    }
    if (!nextEditable && editable) { editor?.endGesture(); saveTemporaryAction(); persistEditor(); }
    editable = Boolean(nextEditable);
    editModeRadios.forEach((radio) => { radio.checked = (radio.value === 'editable') === editable; });
    nameInput.disabled = !editable;
    descriptionInput.disabled = !editable;
    draftTime.disabled = !editable;
    draftName.disabled = !editable;
    add.disabled = !editable || add.disabled;
    remove.disabled = !editable || remove.disabled;
    onEditModeChange(editable);
    render();
  }

  function refreshSample() {
    if (!timeline || samplePanel.hidden) return;
    const json = timeline.exportJSON();
    if (json === sampleJSON) return;
    sampleJSON = json;
    sampleCode.innerHTML = highlightJSON(json);
  }

  function render(state = timeline?.getState(), reason) {
    if (!timeline || !state) return;
    if (reason === 'frames' && !activeTemporaryAction) editor?.reset({ navigate: false });
    if (editable && activeTemporaryAction && reason !== 'tick') saveTemporaryAction();
    if (document.activeElement !== nameInput) nameInput.value = state.name;
    if (document.activeElement !== descriptionInput) descriptionInput.value = state.description;
    renderTemporaryMotionButton();
    const { time, duration, keyframes, status } = state;
    const edit = editor?.getState();
    const draft = edit?.draft;
    const selectedTime = draft?.sourceTime ?? null;
    const at = draft ? draft.time : Math.round(time);
    const validTime = Number.isSafeInteger(at) && at >= 0;
    if (document.activeElement !== draftTime) draftTime.value = at === null ? '' : String(at);
    if (document.activeElement !== draftName) draftName.value = draft?.name ?? '';
    if (!drag) displayEnd = Math.ceil(Math.max(duration + 500, time, validTime ? at : 0) / 500) * 500;
    const baseWidth = Math.max(280, viewport.clientWidth - 32);
    pixelsPerMs = baseWidth / displayEnd;
    content.style.width = `${baseWidth + 32}px`;
    const signature = JSON.stringify([displayEnd, keyframes.map(frame => [frame.time, frame.name])]);
    if (signature !== markerSignature) {
      markers.replaceChildren();
      for (const frame of keyframes) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'keyframe-marker';
        button.dataset.time = String(frame.time);
        button.title = `${frame.name ? `${frame.name} · ` : ''}${frame.time}ms：点击选中，拖动改时间，Alt 拖动复制`;
        button.setAttribute('aria-label', `预览 ${frame.name ? `${frame.name}，` : ''}${frame.time} 毫秒关键帧`);
        markers.appendChild(button);
      }
      markerSignature = signature;
    }
    markers.querySelectorAll('button').forEach((button) => {
      const frameTime = Number(button.dataset.time);
      button.style.left = `${16 + frameTime * pixelsPerMs}px`;
      button.setAttribute('aria-pressed', String(frameTime === selectedTime));
      button.classList.toggle('has-draft', Boolean(edit?.pending.some(value => value.sourceTime === frameTime)));
      button.disabled = Boolean(drag && drag.sourceTime !== frameTime);
    });
    const gridMs = Number(step.value);
    content.style.setProperty('--timeline-grid', `${gridMs * pixelsPerMs}px`);
    const tickStep = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 30000, 60000]
      .find(value => value * pixelsPerMs >= 75) ?? Math.ceil(100 / pixelsPerMs / 60000) * 60000;
    // 只生成可见刻度，长动作也不会堆积大量节点。
    const startTick = Math.max(0, Math.floor((viewport.scrollLeft - 16) / pixelsPerMs / tickStep) * tickStep);
    const lastTick = Math.min(displayEnd, (viewport.scrollLeft + viewport.clientWidth) / pixelsPerMs);
    const nextTicks = `${pixelsPerMs}:${tickStep}:${startTick}:${Math.ceil(lastTick / tickStep)}`;
    if (nextTicks !== tickSignature) {
      ticks.replaceChildren();
      function appendTick(tickTime) {
        const tick = document.createElement('span');
        tick.textContent = `${tickTime}ms`;
        tick.style.left = `${16 + tickTime * pixelsPerMs}px`;
        if (tickTime === 0) tick.style.transform = 'none';
        else if (tickTime === displayEnd) tick.style.transform = 'translateX(-100%)';
        ticks.appendChild(tick);
      }
      for (let tickTime = startTick; tickTime <= lastTick; tickTime += tickStep) {
        // 末端始终显示准确时间，附近的普通刻度让位，避免标签重叠。
        if (tickTime > 0 && tickTime < displayEnd && lastTick >= displayEnd
          && (displayEnd - tickTime) * pixelsPerMs < 75) continue;
        appendTick(tickTime);
      }
      if (lastTick >= displayEnd && displayEnd % tickStep !== 0) appendTick(displayEnd);
      tickSignature = nextTicks;
    }
    cursor.style.left = `${16 + time * pixelsPerMs}px`;
    cursor.classList.toggle('is-at-start', time * pixelsPerMs < 44);
    cursor.classList.toggle('is-at-end', time * pixelsPerMs > baseWidth - 44);
    cursor.firstElementChild.textContent = `${Math.round(time)}ms`;
    position.textContent = `播放头 ${Math.round(time)}ms · ${selectedTime === null ? '未选中关键帧' : `选中帧 ${selectedTime}ms`}`;
    if (document.activeElement !== seekTime) seekTime.value = String(Math.round(time));
    scrub.max = String(displayEnd);
    scrub.value = String(time);
    scrub.disabled = keyframes.length === 0;
    scrub.setAttribute('aria-valuetext', `${Math.round(time)} 毫秒`);
    const sourceExists = selectedTime !== null && keyframes.some((frame) => frame.time === selectedTime);
    const targetConflict = validTime && at !== selectedTime && keyframes.some((frame) => frame.time === at);
    const showTarget = editable && sourceExists && validTime && at !== selectedTime;
    targetMarker.hidden = !showTarget;
    if (showTarget) targetMarker.style.left = `${16 + at * pixelsPerMs}px`;
    play.disabled = keyframes.length < 2 || status === 'playing';
    pause.disabled = status !== 'playing';
    stop.disabled = keyframes.length === 0;
    copyToTemporary.disabled = keyframes.length === 0;
    save.disabled = keyframes.length === 0;
    loop.checked = state.loop;
    speed.value = String(state.speed);
    update.disabled = !editable || !sourceExists || !validTime || targetConflict || !edit?.dirty;
    update.title = targetConflict ? '目标时间已存在其他关键帧' : '更新所选关键帧及其目标时间';
    const occupied = keyframes.some(frame => frame.time === Math.round(time));
    add.disabled = !editable;
    add.title = occupied ? `${Math.round(time)}ms 已有帧，请先移动播放头；不会覆盖已有帧` : `在 ${Math.round(time)}ms 插入当前姿态`;
    remove.disabled = !editable || !sourceExists;
    revert.disabled = !editable || !edit?.dirty;
    undo.disabled = !editable || !edit?.canUndo;
    redo.disabled = !editable || !edit?.canRedo;
    copy.disabled = !sourceExists;
    paste.disabled = !editable || !edit?.hasClipboard;
    autoWrite.disabled = !editable;
    autoWrite.checked = Boolean(edit?.autoWrite);
    draftTime.disabled = !editable || !sourceExists;
    const nextDraftSignature = JSON.stringify(edit?.pending.map(value => [value.sourceTime, value.anchorTime, value.name]));
    if (nextDraftSignature !== draftSignature) {
      draftList.replaceChildren(new Option('跳转草稿', ''));
      for (const value of edit?.pending ?? []) {
        draftList.appendChild(new Option(`${value.sourceTime === null ? '新姿态' : '帧'} ${value.anchorTime}ms${value.name ? ` · ${value.name}` : ''}`, `${value.sourceTime === null ? 'new' : 'frame'}:${value.anchorTime}`));
      }
      draftSignature = nextDraftSignature;
    }
    draftList.disabled = !edit?.pending.length;
    draftStatus.classList.toggle('is-dirty', Boolean(edit?.dirty));
    draftStatus.textContent = `${sourceExists ? `编辑 ${selectedTime}ms 帧` : '新姿态草稿'} · ${edit?.dirty ? '有未应用修改' : '无待应用修改'}${edit?.pending.length ? ` · 共 ${edit.pending.length} 份草稿已保留` : ''}${edit?.autoWrite && sourceExists ? ` · 姿态自动写入 ${selectedTime}ms` : ''}${targetConflict ? ' · 目标时间已被占用' : ''}`;
    if (reason !== 'tick' && !drag && !disposed) {
      // capture 不结束输入手势，避免每次 render 拆散滑块的撤销记录。
      persistEditor();
    }
  }
  function action(fn) {
    if (!timeline) return;
    try { fn(); }
    catch (error) { showMessage(error.message, 'warning'); }
  }
  function listen(element, event, fn) {
    element.addEventListener(event, fn, { signal: listeners.signal });
  }
  editModeRadios.forEach(radio => listen(radio, 'change', () => {
    if (radio.checked) setEditMode(radio.value === 'editable');
  }));
  function revealTime(time) {
    const x = 16 + time * pixelsPerMs;
    if (x < viewport.scrollLeft + 24 || x > viewport.scrollLeft + viewport.clientWidth - 24) {
      viewport.scrollLeft = Math.max(0, x - viewport.clientWidth / 2);
    }
  }
  function pointerTime(event, candidates = [], offsetX = 0) {
    const raw = (event.clientX - content.getBoundingClientRect().left - 16 - offsetX) / pixelsPerMs;
    return Math.min(displayEnd, snapTimelineTime(raw, {
      enabled: snap.checked && !event.shiftKey, step: Number(step.value), candidates, pixelsPerMs,
    }));
  }
  listen(step, 'change', () => render());
  listen(seekTime, 'change', () => action(() => {
    if (!seekTime.value.trim() || !Number.isSafeInteger(Number(seekTime.value)) || Number(seekTime.value) < 0) throw new Error('定位时间必须是非负整数毫秒');
    editor.navigate(Number(seekTime.value));
    revealTime(timeline.getState().time);
  }));
  listen(draftList, 'change', () => action(() => {
    if (draftList.value === '') return;
    const [kind, time] = draftList.value.split(':');
    editor.navigate(Number(time), kind === 'frame');
    draftList.value = '';
    revealTime(timeline.getState().time);
  }));
  listen(viewport, 'scroll', () => render());
  listen(viewport, 'pointerdown', (event) => action(() => {
    if (event.button !== 0 || event.clientY > content.getBoundingClientRect().bottom) return;
    suppressMarkerClick = false;
    const marker = event.target.closest('button[data-time]');
    if (marker) {
      if (!editable) return;
      editor.endGesture();
      timeline.pause();
      drag = { pointerId: event.pointerId, sourceTime: Number(marker.dataset.time),
        startX: event.clientX, startY: event.clientY, targetTime: Number(marker.dataset.time), duplicate: event.altKey, moved: false };
    } else {
      const onPlayhead = cursor.contains(event.target);
      const currentTime = timeline.getState().time;
      const offsetX = onPlayhead ? event.clientX - content.getBoundingClientRect().left - 16 - currentTime * pixelsPerMs : 0;
      editor.navigate(onPlayhead ? Math.round(currentTime) : pointerTime(event, timeline.getState().keyframes.map(frame => frame.time)));
      drag = { pointerId: event.pointerId, sourceTime: null, offsetX };
    }
    viewport.classList.add('is-dragging');
    viewport.focus({ preventScroll: true });
    viewport.setPointerCapture(event.pointerId);
    event.preventDefault();
  }));
  listen(viewport, 'pointermove', (event) => action(() => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const rect = viewport.getBoundingClientRect();
    if (event.clientX < rect.left + 28) viewport.scrollLeft -= 18;
    if (event.clientX > rect.right - 28) viewport.scrollLeft += 18;
    const state = timeline.getState();
    if (drag.sourceTime === null) {
      editor.navigate(pointerTime(event, state.keyframes.map(frame => frame.time), drag.offsetX));
      return;
    }
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4 && !drag.moved) return;
    drag.moved = true;
    drag.targetTime = pointerTime(event, [state.time, ...state.keyframes.filter(frame => frame.time !== drag.sourceTime).map(frame => frame.time)]);
    const delta = drag.targetTime - drag.sourceTime;
    const conflict = state.keyframes.some(frame => frame.time === drag.targetTime && (drag.duplicate || frame.time !== drag.sourceTime));
    targetMarker.hidden = false;
    targetMarker.style.left = `${16 + drag.targetTime * pixelsPerMs}px`;
    targetMarker.classList.toggle('is-conflict', conflict);
    position.textContent = `${drag.duplicate ? '复制' : '移动'} ${drag.sourceTime} → ${drag.targetTime}ms（${delta >= 0 ? '+' : ''}${delta}ms）${conflict ? ' · 位置已占用，无法放置' : ''}`;
    viewport.classList.add('is-dragging');
  }));
  function finishDrag(event, cancelled = false) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const finished = drag;
    drag = null;
    suppressMarkerClick = finished.sourceTime !== null;
    if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    viewport.classList.remove('is-dragging');
    targetMarker.classList.remove('is-conflict');
    action(() => {
      if (!cancelled && finished.moved) {
        editor.move(finished.sourceTime, finished.targetTime, finished.duplicate, { preservePlayhead: true });
        showMessage(`已${finished.duplicate ? '复制' : '移动'}到 ${finished.targetTime}ms，可撤销。`);
      } else if (!cancelled && finished.sourceTime !== null) {
        editor.navigate(finished.sourceTime);
      }
    });
    render();
  }
  listen(viewport, 'pointerup', event => finishDrag(event));
  listen(viewport, 'pointercancel', event => finishDrag(event, true));
  listen(viewport, 'lostpointercapture', event => finishDrag(event, true));
  listen(document, 'keydown', (event) => {
    if (!timeline || panel.hidden || !editable || loadConfirm.open || !samplePanel.hidden
      || event.target.closest('textarea, select, [contenteditable="true"]')
      || (event.target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button'].includes(event.target.type))
      || window.getSelection()?.toString()) return;
    const modifier = event.ctrlKey || event.metaKey;
    if (!modifier) return;
    const key = event.key.toLowerCase();
    const commands = { z: event.shiftKey ? () => editor.redo() : () => editor.undo(),
      y: () => editor.redo(), c: () => editor.copy(), v: () => editor.paste() };
    if (!commands[key]) return;
    event.preventDefault();
    action(commands[key]);
  });
  const resizeObserver = new ResizeObserver(() => render());
  resizeObserver.observe(viewport);
  listen(draftTime, 'input', () => action(() => editor.setDraft('time', draftTime.value.trim() ? Number(draftTime.value) : null)));
  listen(draftName, 'input', () => action(() => editor.setDraft('name', draftName.value)));
  for (const input of [draftTime, draftName, nameInput, descriptionInput]) listen(input, 'change', () => editor?.endGesture());
  listen(descriptionInput, 'input', () => action(() => editor.setMetadata('description', descriptionInput.value)));
  listen(nameInput, 'input', () => {
    if (nameInput.value.trim()) action(() => editor.setMetadata('name', nameInput.value));
  });
  listen(nameInput, 'change', () => {
    if (!nameInput.value.trim()) {
      nameInput.value = timeline?.getState().name ?? '';
      showMessage('动作名称不能为空。', 'warning');
    } else nameInput.value = timeline?.getState().name ?? nameInput.value.trim();
  });
  listen(add, 'click', () => action(() => {
    const at = Math.round(timeline.getState().time);
    editor.insert(at);
    showMessage(`已在播放头 ${at}ms 插入当前姿态。`);
  }));
  listen(update, 'click', () => action(() => {
    editor.apply();
    showMessage(`已应用 ${timeline.getState().time}ms 的关键帧修改。`);
  }));
  listen(revert, 'click', () => action(() => { editor.revert(); showMessage('已还原当前草稿，可撤销。'); }));
  listen(autoWrite, 'change', () => action(() => {
    editor.setAutoWrite(autoWrite.checked);
    showMessage(autoWrite.checked ? '下次调整将把当前完整姿态写入所选帧；时间和帧名仍需手动应用。' : '已切换为手动应用姿态修改。');
  }));
  listen(undo, 'click', () => action(() => editor.undo()));
  listen(redo, 'click', () => action(() => editor.redo()));
  listen(copy, 'click', () => action(() => { editor.copy(); showMessage('已复制所选帧姿态，可在播放头处粘贴。'); }));
  listen(paste, 'click', () => action(() => { editor.paste(); showMessage('已在播放头处粘贴关键帧。'); }));
  listen(remove, 'click', () => action(() => {
    editor.remove();
    showMessage('已删除所选关键帧，可撤销。');
  }));
  listen(markers, 'click', (event) => action(() => {
    const suppressed = suppressMarkerClick && event.detail > 0;
    suppressMarkerClick = false;
    if (suppressed) return;
    const button = event.target.closest('button[data-time]');
    if (!button) return;
    editor.navigate(Number(button.dataset.time));
    showMessage(editable
      ? '已选中此帧。调整后可应用修改，切换帧会保留未应用草稿。'
      : '只读预览此帧；切换到“编辑”后可修改姿态并更新关键帧。');
  }));
  listen(scrub, 'input', () => action(() => {
    editor.navigate(Math.round(Number(scrub.value)));
    revealTime(timeline.getState().time);
  }));
  listen(play, 'click', () => action(() => {
    editor.endGesture();
    if (timeline.play()) showMessage('正在播放已应用的关键帧；未应用草稿已保留。');
  }));
  listen(pause, 'click', () => action(() => timeline.pause()));
  listen(stop, 'click', () => action(() => {
    editor.endGesture();
    timeline.stop();
    showMessage('已回到起点姿态。');
  }));
  listen(loop, 'change', () => action(() => timeline.setLoop(loop.checked)));
  listen(speed, 'change', () => action(() => timeline.setSpeed(Number(speed.value))));
  listen(save, 'click', () => action(() => {
    editor.endGesture();
    if (editor.getState().pending.length) {
      showMessage('仍有未应用草稿，请从“跳转草稿”逐个应用、插入或还原后再导出。', 'warning');
      return;
    }
    if (editable && activeTemporaryAction) saveTemporaryAction();
    const json = activeTemporaryAction && temporaryActionJSON ? temporaryActionJSON : timeline.exportJSON();
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${activeRobot.id}-motion.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showMessage(activeTemporaryAction
      ? '已导出临时动作 JSON；临时动作已保存到浏览器本地存储。'
      : '已导出动作 JSON。刷新页面前请保存动作。');
  }));
  function showOverwriteConfirm(action) {
    confirmAction = action;
    const label = { new: '新建', load: '载入', copy: '复制' }[action];
    loadConfirmTitle.textContent = `确认${label}动作`;
    loadConfirmDescription.firstElementChild.textContent = `${label}动作会覆盖临时动作，原有内容及未应用草稿将被替换。`;
    loadContinue.textContent = `继续${label}`;
    loadConfirm.showModal();
  }
  listen(newMotion, 'click', () => { if (timeline) showOverwriteConfirm('new'); });
  listen(load, 'click', () => { if (timeline) showOverwriteConfirm('load'); });
  listen(copyToTemporary, 'click', () => { if (timeline) showOverwriteConfirm('copy'); });
  listen(loadCancel, 'click', () => loadConfirm.close());
  listen(loadConfirm, 'close', () => { confirmAction = null; });
  listen(loadContinue, 'click', () => action(() => {
    const confirmedAction = confirmAction;
    confirmAction = null;
    loadConfirm.close();
    if (confirmedAction === 'load') file.click();
    if (confirmedAction === 'new') {
      setEditMode(false);
      activeTemporaryAction = false;
      draftTime.value = '0';
      draftName.value = '';
      timeline.replaceAction({
        name: '未命名动作',
        description: '',
        keyframes: [{
          time: 0,
          servos: Object.fromEntries(Object.keys(robotConfig).map((name) => [name, 90])),
        }],
      });
      editor.reset();
      saveTemporaryAction();
      syncMetadataFromTimeline();
      setEditMode(true);
      onTemporaryActionActivate();
      showMessage('已新建动作：仅含一帧，全部舵机为 90°；已覆盖临时动作并进入编辑状态。');
    }
    if (confirmedAction === 'copy') {
      timeline.pause();
      editor.reset();
      saveTemporaryAction();
      setEditMode(true);
      onTemporaryActionActivate();
      showMessage('已将当前动作复制到临时动作，并保存到浏览器本地。');
    }
  }));
  listen(temporaryMotionButton, 'click', () => action(() => {
    if (!temporaryActionJSON) {
      saveTemporaryAction();
    setEditMode(true);
    onTemporaryActionActivate();
      showMessage('已将当前动作保存为临时动作，并进入编辑状态。');
      return;
    }
    if (!activeTemporaryAction) {
      if (!restoreTemporaryAction()) return;
    }
    setEditMode(true);
    onTemporaryActionActivate();
    showMessage('已载入临时动作，当前为编辑状态。');
  }));
  listen(sampleOpen, 'click', () => {
    if (!timeline) return;
    sampleStatus.textContent = '';
    samplePanel.hidden = false;
    refreshSample();
    samplePanel.focus({ preventScroll: true });
  });
  listen(sampleClose, 'click', () => { samplePanel.hidden = true; });
  async function copySample(asPython = false) {
    const json = sampleCode.textContent;
    const text = asPython ? `data = ${json}` : json;
    const successMessage = asPython ? '已复制 py 字典' : '已复制JSON内容';
    try {
      await navigator.clipboard.writeText(text);
      sampleStatus.textContent = successMessage;
    } catch {
      const temporary = document.createElement('textarea');
      temporary.value = text;
      temporary.style.position = 'fixed';
      temporary.style.opacity = '0';
      document.body.append(temporary);
      temporary.select();
      const copied = document.execCommand('copy');
      temporary.remove();
      sampleStatus.textContent = copied ? successMessage : '复制失败，请选择代码后手动复制。';
    }
  }
  listen(sampleCopy, 'click', () => copySample());
  listen(sampleCopyPython, 'click', () => copySample(true));
  listen(sampleHandle, 'pointerdown', (event) => {
    if (event.target.closest('button') || event.button !== 0) return;
    const rect = samplePanel.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    sampleHandle.setPointerCapture(event.pointerId);
    const move = (moveEvent) => {
      samplePanel.style.left = `${Math.max(0, Math.min(window.innerWidth - samplePanel.offsetWidth, moveEvent.clientX - offsetX))}px`;
      samplePanel.style.top = `${Math.max(0, Math.min(window.innerHeight - samplePanel.offsetHeight, moveEvent.clientY - offsetY))}px`;
      samplePanel.style.right = 'auto';
      samplePanel.style.bottom = 'auto';
    };
    const end = () => {
      sampleHandle.removeEventListener('pointermove', move);
      sampleHandle.removeEventListener('pointerup', end);
      sampleHandle.removeEventListener('pointercancel', end);
    };
    sampleHandle.addEventListener('pointermove', move);
    sampleHandle.addEventListener('pointerup', end, { once: true });
    sampleHandle.addEventListener('pointercancel', end, { once: true });
  });
  listen(file, 'change', async () => {
    const selected = file.files[0];
    if (!selected || !timeline) return;
    timeline.pause();
    const wasEditable = editable;
    const wasActiveTemporaryAction = activeTemporaryAction;
    try {
      const json = await selected.text();
      if (disposed) return;
      const source = JSON.parse(json);
      if (!Array.isArray(source.keyframes) || source.keyframes.length === 0) {
        throw new Error('动作文件没有可播放的关键帧');
      }
      setEditMode(false);
      activeTemporaryAction = false;
      renderTemporaryMotionButton();
      timeline.importJSON(json);
      editor.reset();
      const imported = JSON.parse(timeline.exportJSON());
      saveTemporaryAction();
      syncMetadataFromTimeline();
      setEditMode(true);
      onTemporaryActionActivate();
      render();
      showMessage(`已将「${imported.name}」的 ${timeline.getState().keyframes.length} 个关键帧载入临时动作，并保存到浏览器本地。`);
    } catch (error) {
      activeTemporaryAction = wasActiveTemporaryAction;
      setEditMode(wasEditable);
      if (!disposed) showMessage(`载入失败：${error.message}。原动作已保留。`, 'warning');
    } finally { file.value = ''; }
  });
  // 后台标签页暂停，避免返回时因大时间增量跳过整段动作。
  listen(document, 'visibilitychange', () => { if (document.hidden) timeline?.pause(); });

  function fail(text) {
    panel.querySelectorAll('button, input, select').forEach((control) => { control.disabled = true; });
    [save, newMotion, load, sampleOpen, copyToTemporary].forEach((control) => { control.disabled = true; });
    temporaryMotionButton.disabled = true;
    showMessage(text, text.startsWith('正在加载') ? 'info' : 'warning');
  }
  fail('正在加载机器人…');
  return {
    captureDraft() {
      editor?.endGesture();
      return { editable, activeTemporaryAction, editor: editor?.capture(),
        scrollLeft: viewport.scrollLeft, snap: snap.checked, step: step.value };
    },
    restoreDraft(draft) {
      if (!draft) return;
      activeTemporaryAction = Boolean(draft.activeTemporaryAction);
      setEditMode(Boolean(draft.editable));
      if (draft.editor) editor.restore(draft.editor);
      snap.checked = draft.snap ?? true;
      step.value = draft.step ?? '50';
      syncMetadataFromTimeline();
      render();
      viewport.scrollLeft = draft.scrollLeft ?? 0;
    },
    connect(nextTimeline) {
      timeline = nextTimeline;
      editor = createMotionEditor(timeline, { onChange: () => render() });
      editor.reset();
      panel.querySelectorAll('button, input, select').forEach((control) => { control.disabled = false; });
      panel.querySelector('.edit-mode-switch').disabled = false;
      copyToTemporary.disabled = timeline.getState().keyframes.length === 0;
      load.disabled = false;
      sampleOpen.disabled = false;
      temporaryMotionButton.disabled = false;
      showMessage('当前为只读状态，可预览和播放；切换到“编辑”后可调整姿态与关键帧。');
      descriptionInput.value = timeline.getState().description;
      nameInput.value = timeline.getState().name;
      renderTemporaryMotionButton();
      setEditMode(false);
      render();
    },
    render, refreshSample, fail, setEditMode, deactivateTemporaryAction,
    beforePoseEdit() { if (editable) editor?.beforePoseEdit(); },
    poseEdited() { if (editable) editor?.poseEdited(); },
    endPoseEdit() { if (editable) editor?.endGesture(); },
    dispose() {
      editor?.endGesture();
      persistEditor();
      disposed = true;
      resizeObserver.disconnect();
      listeners.abort();
      timeline?.pause();
      timeline = null;
    },
  };
}
