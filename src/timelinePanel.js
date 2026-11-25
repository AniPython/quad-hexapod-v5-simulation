import { createFrameColorMenu } from './frameColorMenu.js';
import { frameColor } from './frameColors.js';
import { createQuickPoseMenu } from './quickPoseMenu.js';
import { poseOptions } from './poses.js';
import { newFrameId } from './frameMetadata.js';
import { intersectingFrameIds } from './timelineSelection.js';
import { activeRobot, robotStorageKey } from './robotProfile.js';
// 时间轴 UI：记录、预览和播放操作，插值由 timeline.js 统一完成。
import { toPythonCode, highlightPython, downloadPython } from './pythonCode.js';
import { robotConfig, servoPanelOrder } from './robotConfig.js';
import { createMotionEditor, snapTimelineTime, planFrameMove } from './motionEditor.js';
import { formatFrameArray, parseFrameArray } from './frameArray.js';

export function createTimelinePanel({ onEditModeChange = () => {}, onTemporaryActionActivate = () => {}, onFrameEditState = () => {} } = {}) {
  const temporaryActionStorageKey = robotStorageKey('temporary-action');
  const panel = document.querySelector('#timeline-panel');
  const draftTime = panel.querySelector('#keyframe-time');
  const draftName = panel.querySelector('#keyframe-name');
  const autoSave = panel.querySelector('#keyframe-auto-save');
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
  const fixedInterval = panel.querySelector('#timeline-fixed-interval');
  const applyInterval = panel.querySelector('#timeline-apply-interval');
  const position = panel.querySelector('#timeline-position');
  const seekTime = panel.querySelector('#timeline-seek-time');
  const undo = panel.querySelector('#timeline-undo');
  const redo = panel.querySelector('#timeline-redo');
  const copy = panel.querySelector('#keyframe-copy');
  const paste = panel.querySelector('#keyframe-paste');
  const frameArrayOpen = panel.querySelector('#keyframe-array-open');
  const resetFrame = panel.querySelector('#keyframe-reset-all');
  const quickPoseMenu = createQuickPoseMenu(resetFrame);
  const frameMode = document.createElement('select');
  frameMode.id = 'keyframe-edit-mode';
  frameMode.className = 'frame-type-switch';
  frameMode.setAttribute('aria-label', '关键帧编辑类型');
  frameMode.innerHTML = '<option value="servo">关节角度</option>'
    + '<option value="foot">足尖位置</option>'
    + (activeRobot.id === 'quad' ? '<option value="body">身体姿态</option>' : '');
  const modeBar = document.createElement('div');
  modeBar.className = 'frame-mode-bar';
  modeBar.innerHTML = '<span class="frame-mode-caption">当前帧编辑方式</span><div class="frame-mode-buttons" role="group" aria-label="当前帧编辑方式"></div>';
  const modeButtons = [...frameMode.options].map(option => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = option.textContent;
    button.dataset.mode = option.value;
    modeBar.querySelector('.frame-mode-buttons').append(button);
    return button;
  });
  modeBar.append(frameMode);
  function faceSelect(title, options) {
    const label = document.createElement('label');
    label.textContent = title;
    const select = document.createElement('select');
    for (const [value, text] of options) select.add(new Option(text, value));
    label.append(select);
    modeBar.append(label);
    return select;
  }
  const mood = faceSelect('OLED 眼形', [['', '沿用'], ['normal', '普通'], ['happy', '开心'], ['angry', '生气'], ['tired', '疲倦']]);
  const look = faceSelect('视线', [['', '沿用'], ['center', '居中'], ['left', '向左'], ['right', '向右']]);
  const blink = faceSelect('眨眼', [['', '无'], ['once', '一次']]);
  const modeConfirmLabel = document.createElement('label');
  modeConfirmLabel.className = 'frame-mode-confirm-toggle';
  modeConfirmLabel.innerHTML = '<input type="checkbox" checked><span>二次确认</span>';
  modeConfirmLabel.title = '取消勾选后直接切换类别；切换到身体姿态仍会重置姿态，可撤销。';
  const modeConfirmEnabled = modeConfirmLabel.querySelector('input');
  modeBar.append(modeConfirmLabel);
  const frameSaveStatus = document.createElement('p');
  frameSaveStatus.className = 'frame-save-status';
  frameSaveStatus.setAttribute('role', 'status');
  const colorButton = document.createElement('button');
  colorButton.id = 'keyframe-color'; colorButton.type = 'button'; colorButton.disabled = true;
  const colorMenu = createFrameColorMenu(colorButton);
  resetFrame.after(colorButton, remove, modeBar);
  panel.querySelector('.timeline-feedback').prepend(frameSaveStatus);
  const frameModeConfirm = document.createElement('dialog');
  frameModeConfirm.id = 'frame-mode-confirm';
  frameModeConfirm.className = 'load-motion-confirm';
  frameModeConfirm.setAttribute('aria-labelledby', 'frame-mode-confirm-title');
  frameModeConfirm.setAttribute('aria-describedby', 'frame-mode-confirm-description');
  frameModeConfirm.innerHTML = `<h2 id="frame-mode-confirm-title">确认切换帧类型</h2>
    <p id="frame-mode-confirm-description"><span></span><span class="overwrite-confirm-question">是否继续？</span></p>
    <div class="load-motion-confirm-actions"><button type="button" data-cancel autofocus>取消</button><button type="button" data-continue>继续切换</button></div>`;
  document.body.append(frameModeConfirm);
  let pendingFrameMode = null;
  const frameArrayPanel = document.querySelector('#keyframe-array-panel');
  const frameArrayMeta = document.querySelector('#keyframe-array-meta');
  const frameArrayOrder = document.querySelector('#keyframe-array-order');
  const frameArrayInput = document.querySelector('#keyframe-array-input');
  const frameArraySave = document.querySelector('#keyframe-array-save');
  const frameArrayStatus = document.querySelector('#keyframe-array-status');
  const frameArrayClose = document.querySelector('#keyframe-array-close');
  const frameArrayCancel = document.querySelector('#keyframe-array-cancel');
  const frameArrayHandle = document.querySelector('#keyframe-array-drag-handle');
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
  const pythonDownload = document.querySelector('#motion-python-download');
  const samplePanel = document.querySelector('#motion-sample-panel');
  const sampleCode = document.querySelector('#motion-sample-code');
  const sampleStatus = document.querySelector('#motion-sample-status');
  const sampleCopy = document.querySelector('#motion-sample-copy');
  const sampleDownload = document.querySelector('#motion-sample-download');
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
  let disposed = false;
  let sampleJSON = '';
  let editable = false;
  let temporaryActionJSON = readTemporaryAction();
  let activeTemporaryAction = false;
  let editor = null;
  let displayEnd = 500;
  let pixelsPerMs = 1;
  let drag = null;
  let selectedFrameIds = null;
  let selectionActionId = null;
  const selectionBox = document.createElement('div');
  selectionBox.className = 'timeline-selection-box';
  selectionBox.hidden = true;
  content.append(selectionBox);
  let suppressMarkerClick = false;
  let confirmAction = null;
  let frameArraySourceTime = null;
  let frameArraySourceJSON = '';

  frameArrayOrder.replaceChildren(...servoPanelOrder.map((name, index) => {
    const item = document.createElement('span');
    item.textContent = `${index}: ${name}`;
    return item;
  }));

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
    closeFrameArray();
    if (nextEditable && !activeTemporaryAction) {
      if (temporaryActionJSON) {
        if (!restoreTemporaryAction()) saveTemporaryAction();
      } else saveTemporaryAction();
    }
    if (!nextEditable && editable) { editor?.endGesture(); saveTemporaryAction(); }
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
    sampleCode.innerHTML = highlightPython(toPythonCode(json));
  }

  function render(state = timeline?.getState(), reason) {
    if (!timeline || !state) return;
    if (selectionActionId !== state.id) {
      selectionActionId = state.id;
      selectedFrameIds = null;
    }
    if (reason === 'frames' && !activeTemporaryAction) editor?.reset({ navigate: false });
    if (editable && activeTemporaryAction && reason !== 'tick') saveTemporaryAction();
    if (document.activeElement !== nameInput) nameInput.value = state.name;
    if (document.activeElement !== descriptionInput) descriptionInput.value = state.description;
    renderTemporaryMotionButton();
    const { time, duration, keyframes, status } = state;
    const edit = editor?.getState();
    const draft = edit?.draft;
    const selectedTime = draft?.sourceTime ?? null;
    if (selectedFrameIds) {
      const existing = new Set(keyframes.map(frame => frame.id));
      selectedFrameIds = new Set([...selectedFrameIds].filter(id => existing.has(id)));
    }
    mood.value = draft?.face?.mood ?? '';
    look.value = draft?.face?.look ?? '';
    blink.value = draft?.face?.blink ? 'once' : '';
    for (const select of [mood, look, blink]) select.disabled = !editable || status === 'playing';
    const at = draft ? draft.time : Math.round(time);
    const validTime = Number.isSafeInteger(at) && at >= 0;
    if (document.activeElement !== draftTime) draftTime.value = at === null ? '' : String(at);
    if (document.activeElement !== draftName) draftName.value = draft?.name ?? '';
    if (!drag) displayEnd = Math.ceil(Math.max(duration + 500, time, validTime ? at : 0) / 500) * 500;
    const baseWidth = Math.max(280, viewport.clientWidth - 32);
    pixelsPerMs = baseWidth / displayEnd;
    content.style.width = `${baseWidth + 32}px`;
    const signature = JSON.stringify([displayEnd, editable, keyframes.map(frame => [frame.id, frame.time, frame.name, frame.editMode, frame.markerColor])]);
    if (signature !== markerSignature) {
      markers.replaceChildren();
      for (const frame of keyframes) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'keyframe-marker';
        button.dataset.time = String(frame.time);
        button.dataset.editMode = frame.editMode;
        button.dataset.frameId = frame.id;
        const color = frameColor(frame.markerColor ?? 'blue');
        for (const key of ['fill', 'stroke', 'selected', 'border', 'tint', 'ring']) button.style.setProperty(`--frame-${key}`, color[key]);
        const divider = frame.editMode === 'body' ? 'M6 16H26 M16 6V26'
          : frame.editMode === 'foot' ? 'M6 16H26' : '';
        button.innerHTML = `<svg class="keyframe-symbol" viewBox="0 0 32 32" aria-hidden="true"><path class="keyframe-diamond" d="M17.4 3.4L28.6 14.6Q30 16 28.6 17.4L17.4 28.6Q16 30 14.6 28.6L3.4 17.4Q2 16 3.4 14.6L14.6 3.4Q16 2 17.4 3.4Z"/>${divider ? `<path class="keyframe-divider" d="${divider}"/>` : ''}</svg>`;
        button.title = `${frame.editMode === 'body' ? '身体姿态' : frame.editMode === 'foot' ? '足尖位置' : '关节角度'} · ${frame.name ? `${frame.name} · ` : ''}${frame.time}ms：点击选中，Ctrl/Cmd 点击或拖框多选，Ctrl/Cmd+C 复制${editable ? '，拖动改时间，Alt 拖动复制' : '到临时动作使用'}`;
        button.setAttribute('aria-label', `${frame.editMode === 'body' ? '身体姿态' : frame.editMode === 'foot' ? '足尖位置' : '关节角度'}，预览 ${frame.name ? `${frame.name}，` : ''}${frame.time} 毫秒关键帧`);
        markers.appendChild(button);
      }
      markerSignature = signature;
    }
    markers.querySelectorAll('button').forEach((button) => {
      const frameTime = Number(button.dataset.time);
      const delta = drag?.groupIds?.includes(button.dataset.frameId) ? drag.targetTime - drag.sourceTime : 0;
      button.style.left = `${16 + (frameTime + delta) * pixelsPerMs}px`;
      button.setAttribute('aria-pressed', String(selectedFrameIds ? selectedFrameIds.has(button.dataset.frameId) : frameTime === selectedTime));
      button.classList.toggle('is-group-conflict', Boolean(delta && drag.conflict));
      button.disabled = Boolean(drag && !drag.selection && (drag.groupIds ? !drag.groupIds.includes(button.dataset.frameId) : drag.sourceTime !== frameTime));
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
    if (selectedFrameIds?.size > 1) position.textContent += ` · 已多选 ${selectedFrameIds.size} 帧`;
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
    const colorIds = selectedFrameIds ?? new Set(sourceExists ? [draft.id] : []);
    colorMenu.update(keyframes.filter(frame => colorIds.has(frame.id)).map(frame => frame.markerColor ?? 'blue'), !editable || status === 'playing' || !colorIds.size);
    const selectedCount = selectedFrameIds ? selectedFrameIds.size : Number(sourceExists);
    remove.disabled = !editable || selectedCount === 0;
    remove.textContent = selectedCount > 1 ? `删除 ${selectedCount} 帧` : '删除此帧';
    remove.title = '删除所选关键帧（Delete），可撤销';
    remove.setAttribute('aria-keyshortcuts', 'Delete');
    copy.setAttribute('aria-keyshortcuts', 'Control+C Meta+C');
    paste.setAttribute('aria-keyshortcuts', 'Control+V Meta+V');
    revert.disabled = !editable || !edit?.dirty;
    undo.disabled = !editable || !edit?.canUndo;
    redo.disabled = !editable || !edit?.canRedo;
    fixedInterval.disabled = !editable;
    applyInterval.disabled = !editable || keyframes.length < 2;
    const copyCount = selectedFrameIds ? selectedFrameIds.size : Number(sourceExists);
    copy.disabled = copyCount === 0;
    copy.textContent = copyCount > 1 ? `复制 ${copyCount} 帧` : '复制帧';
    paste.textContent = edit?.clipboardCount > 1 ? `粘贴 ${edit.clipboardCount} 帧` : '粘贴帧';
    paste.disabled = !editable || !edit?.hasClipboard;
    frameArrayOpen.disabled = !sourceExists;
    resetFrame.disabled = !editable || !sourceExists || status === 'playing';
    frameArrayOpen.title = sourceExists ? '查看或编辑所选帧的角度数组' : '请先选中一个关键帧';
    if (!frameArrayPanel.hidden && (!sourceExists || selectedTime !== frameArraySourceTime)) closeFrameArray();
    draftTime.disabled = !editable || !sourceExists;
    const bodyMode = draft?.editMode === 'body';
    frameMode.value = draft?.editMode ?? 'servo';
    frameMode.disabled = !editable || !draft || status === 'playing';
    resetFrame.title = '选择单帧姿态立即写入当前帧，可撤销；仅作用于当前编辑帧';
    quickPoseMenu.update(bodyMode);
    modeButtons.forEach(button => {
      button.disabled = frameMode.disabled;
      button.setAttribute('aria-pressed', String(button.dataset.mode === frameMode.value));
    });
    const frameLabel = sourceExists
      ? `第 ${keyframes.findIndex(frame => frame.time === selectedTime) + 1} 帧 · ${selectedTime} ms`
      : `新姿态 · ${at} ms`;
    const saveLabel = !editable ? '预览模式' : !sourceExists ? '尚未插入关键帧'
      : edit?.dirty ? (autoSave.checked ? '有未保存修改 · 编辑结束后自动写入' : '有未保存修改 · 点击“应用修改”')
      : '已写入当前帧';
    const saveStatus = `${frameLabel} · ${saveLabel}`;
    frameSaveStatus.textContent = saveStatus;
    frameSaveStatus.dataset.dirty = String(editable && (!sourceExists || Boolean(edit?.dirty)));
    frameSaveStatus.title = '写入关键帧不等于导出文件；请使用保存动作导出。';
    onFrameEditState({ editable: editable && status !== 'playing', frame: draft, saveStatus });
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
  listen(viewport, 'scroll', () => render());
  listen(viewport, 'pointerdown', (event) => action(() => {
    if (event.button !== 0 || event.clientY > content.getBoundingClientRect().bottom) return;
    if (drag) return;
    suppressMarkerClick = false;
    const marker = event.target.closest('button[data-time]');
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      editor.endGesture(); timeline.pause();
      const current = editor.getState().draft;
      if (!selectedFrameIds) selectedFrameIds = new Set(current?.sourceTime !== null && current?.id ? [current.id] : []);
      const rect = content.getBoundingClientRect();
      drag = { pointerId: event.pointerId, selection: true, markerId: marker?.dataset.frameId,
        startX: event.clientX - rect.left, startY: event.clientY - rect.top,
        baseSelection: new Set(selectedFrameIds), moved: false };
      viewport.setPointerCapture(event.pointerId);
      viewport.focus({ preventScroll: true }); event.preventDefault();
      return;
    }
    if (marker) {
      if (!editable) return;
      editor.endGesture();
      timeline.pause();
      if (event.altKey || !selectedFrameIds?.has(marker.dataset.frameId)) selectedFrameIds = null;
      const groupIds = !event.altKey && selectedFrameIds?.size > 1 ? [...selectedFrameIds] : null;
      drag = { pointerId: event.pointerId, groupIds, sourceTime: Number(marker.dataset.time),
        startX: event.clientX, startY: event.clientY, targetTime: Number(marker.dataset.time), duplicate: event.altKey, moved: false };
    } else {
      selectedFrameIds = null;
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
    if (drag.selection) {
      const bounds = content.getBoundingClientRect();
      const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
      if (Math.hypot(x - drag.startX, y - drag.startY) < 4 && !drag.moved) return;
      drag.moved = true;
      const left = Math.min(x, drag.startX), top = Math.min(y, drag.startY);
      const right = Math.max(x, drag.startX), bottom = Math.max(y, drag.startY);
      selectionBox.hidden = false;
      Object.assign(selectionBox.style, { left: `${left}px`, top: `${top}px`, width: `${right-left}px`, height: `${bottom-top}px` });
      selectedFrameIds = new Set(drag.baseSelection);
      const selection = { left: bounds.left + left, right: bounds.left + right,
        top: bounds.top + top, bottom: bounds.top + bottom };
      for (const id of intersectingFrameIds(markers.querySelectorAll('button[data-frame-id]'), selection)) {
        selectedFrameIds.add(id);
      }
      render();
      return;
    }
    if (drag.sourceTime === null) {
      editor.navigate(pointerTime(event, state.keyframes.map(frame => frame.time), drag.offsetX));
      return;
    }
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4 && !drag.moved) return;
    drag.moved = true;
    drag.targetTime = pointerTime(event, [state.time, ...state.keyframes.filter(frame => drag.groupIds ? !drag.groupIds.includes(frame.id) : frame.time !== drag.sourceTime).map(frame => frame.time)]);
    if (drag.groupIds) {
      const first = Math.min(...state.keyframes.filter(frame => drag.groupIds.includes(frame.id)).map(frame => frame.time));
      drag.targetTime = Math.max(drag.targetTime, drag.sourceTime - first);
    }
    const delta = drag.targetTime - drag.sourceTime;
    let conflict = state.keyframes.some(frame => frame.time === drag.targetTime && (drag.duplicate || frame.time !== drag.sourceTime));
    if (drag.groupIds) {
      try { planFrameMove(state.keyframes, drag.groupIds, delta); conflict = false; }
      catch { conflict = true; }
      drag.conflict = conflict;
      render();
    }
    targetMarker.hidden = false;
    targetMarker.style.left = `${16 + drag.targetTime * pixelsPerMs}px`;
    targetMarker.classList.toggle('is-conflict', conflict);
    position.textContent = `${drag.groupIds ? `整体移动 ${drag.groupIds.length} 帧：` : ''}${drag.duplicate ? '复制' : '移动'} ${drag.sourceTime} → ${drag.targetTime}ms（${delta >= 0 ? '+' : ''}${delta}ms）${conflict ? ' · 位置已占用，无法放置' : ''}`;
    viewport.classList.add('is-dragging');
  }));
  function finishDrag(event, cancelled = false) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const finished = drag;
    drag = null;
    suppressMarkerClick = finished.selection || finished.sourceTime !== null;
    selectionBox.hidden = true;
    if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    viewport.classList.remove('is-dragging');
    targetMarker.classList.remove('is-conflict');
    action(() => {
      if (finished.selection) {
        if (cancelled) selectedFrameIds = finished.baseSelection;
        else if (!finished.moved && finished.markerId) {
          if (selectedFrameIds.has(finished.markerId)) selectedFrameIds.delete(finished.markerId);
          else selectedFrameIds.add(finished.markerId);
        }
        showMessage(`已选中 ${selectedFrameIds.size} 帧；${editable ? '拖动选中帧可整体移动' : '点击“复制帧”或 Ctrl/Cmd+C，再切换到临时动作粘贴'}，Ctrl/Cmd 点击可增减选择。`);
      } else if (!cancelled && finished.moved && finished.groupIds) {
        editor.moveMany(finished.groupIds, finished.targetTime - finished.sourceTime);
        showMessage(`已整体移动 ${finished.groupIds.length} 帧，组内间隔保持不变，可撤销。`);
      } else if (!cancelled && finished.moved) {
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
  listen(window, 'blur', () => { if (drag) finishDrag({ pointerId: drag.pointerId }, true); });
  listen(document, 'keydown', (event) => {
    if (event.key === 'Escape' && drag) { event.preventDefault(); finishDrag({ pointerId: drag.pointerId }, true); return; }
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || drag) return;
    if (document.querySelector('dialog[open], [role="dialog"]:not([hidden]), [role="menu"]:not([hidden])')) return;
    if (!timeline || panel.hidden || loadConfirm.open || frameModeConfirm.open || !samplePanel.hidden || !frameArrayPanel.hidden
      || event.target.isContentEditable || event.target.closest('textarea, select, [role="textbox"]')
      || (event.target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button'].includes(event.target.type))
      || window.getSelection()?.toString()) return;
    const modifier = event.ctrlKey || event.metaKey;
    if (editable && event.key === 'Delete' && !modifier && !event.shiftKey) {
      event.preventDefault();
      if (!remove.disabled) action(deleteSelectedFrames);
      return;
    }
    if (!modifier) return;
    const key = event.key.toLowerCase();
    if (!editable && key !== 'c') return;
    if (key === 'c' && copy.disabled) return;
    const commands = { z: event.shiftKey ? () => editor.redo() : () => editor.undo(),
      y: () => editor.redo(), c: copySelectedFrames, v: pasteFrames };
    if (!commands[key]) return;
    event.preventDefault();
    action(commands[key]);
  });
  const resizeObserver = new ResizeObserver(() => render());
  resizeObserver.observe(viewport);
  function finishEdit() {
    if (!editable || !editor) return;
    action(() => {
      if (editor.finishEdit(autoSave.checked)) showMessage('已自动保存当前关键帧修改，可撤销。');
    });
  }
  listen(autoSave, 'change', () => { finishEdit(); render(); });
  for (const input of [draftTime, draftName]) listen(input, 'blur', finishEdit);
  listen(draftTime, 'input', () => action(() => editor.setDraft('time', draftTime.value.trim() ? Number(draftTime.value) : null)));
  for (const select of [mood, look, blink]) listen(select, 'change', () => action(() => {
    const face = {};
    if (mood.value) face.mood = mood.value;
    if (look.value) face.look = look.value;
    if (blink.value) face.blink = true;
    editor.setDraft('face', Object.keys(face).length ? face : undefined);
    finishEdit();
  }));
  listen(draftName, 'input', () => action(() => editor.setDraft('name', draftName.value)));
  for (const input of [nameInput, descriptionInput]) listen(input, 'focusout', () => editor?.endGesture());
  listen(descriptionInput, 'blur', () => action(() => editor.setMetadata('description', descriptionInput.value)));
  listen(nameInput, 'blur', () => {
    if (nameInput.value.trim()) action(() => editor.setMetadata('name', nameInput.value));
  });
  listen(nameInput, 'blur', () => {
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
  listen(revert, 'click', () => action(() => { editor.revert(); showMessage('已还原当前修改，可撤销。'); }));
  listen(undo, 'click', () => action(() => editor.undo()));
  listen(applyInterval, 'click', () => action(() => {
    const ids = selectedFrameIds?.size > 1 ? [...selectedFrameIds] : null;
    editor.setFixedInterval(Number(fixedInterval.value), ids);
    showMessage(ids
      ? `已将选中的 ${ids.length} 帧间隔设为 ${Number(fixedInterval.value)}ms，首帧不变，后续帧随之平移，可一次撤销。`
      : `已将相邻帧间隔设为 ${Number(fixedInterval.value)}ms，第一帧时间保持不变。`);
  }));
  listen(redo, 'click', () => action(() => editor.redo()));
  function copySelectedFrames() {
    const count = editor.copy(selectedFrameIds ? [...selectedFrameIds] : null);
    showMessage(`已复制 ${count} 帧，粘贴时最早一帧对齐播放头，保留帧间距。`);
  }
  function pasteFrames() {
    if (!editable) return;
    const ids = editor.paste();
    selectedFrameIds = new Set(ids);
    render();
    showMessage(ids.length > 1
      ? `已插入 ${ids.length} 帧，原有后续帧已按需整体后移，与粘贴末帧至少间隔 460ms，可一次撤销。`
      : '已在播放头处粘贴 1 帧，可移动或撤销。');
  }
  listen(copy, 'click', () => action(copySelectedFrames));
  listen(paste, 'click', () => action(pasteFrames));
  modeButtons.forEach(button => listen(button, 'click', () => {
    frameMode.value = button.dataset.mode;
    frameMode.dispatchEvent(new Event('change'));
  }));
  function applyFrameMode(to) {
    closeFrameArray();
    editor.setFrameMode(to);
    showMessage(to !== 'body' ? '已切换帧类型，保留全部角度，可撤销。' : '已转为身体姿态帧，从基准开始编辑，可撤销。');
  }
  listen(frameMode, 'change', () => action(() => {
    if (!editable || frameMode.disabled) return;
    const draft = editor.getState().draft;
    const to = frameMode.value;
    frameMode.value = draft.editMode;
    if (to === draft.editMode) return;
    if (!modeConfirmEnabled.checked) {
      applyFrameMode(to);
      return;
    }
    pendingFrameMode = { id: draft.id, from: draft.editMode, to };
    frameModeConfirm.dataset.targetMode = to;
    frameModeConfirm.querySelector('p').firstElementChild.textContent = to === 'body'
      ? '切换为身体姿态帧将重置当前帧姿态：基准腿角恢复为 30°，平移和旋转归零。可以撤销。'
      : draft.editMode === 'body'
        ? '切换后保留当前舵机角度，但身体姿态参数将清除。可以撤销。'
        : '切换后保留当前舵机角度，使用新的编辑方式调整当前帧。可以撤销。';
    frameModeConfirm.showModal();
  }));
  listen(frameModeConfirm.querySelector('[data-cancel]'), 'click', () => frameModeConfirm.close());
  listen(frameModeConfirm, 'close', () => { pendingFrameMode = null; });
  listen(frameModeConfirm.querySelector('[data-continue]'), 'click', () => action(() => {
    const pending = pendingFrameMode;
    const draft = editor?.getState().draft;
    frameModeConfirm.close();
    if (!editable || !pending || draft?.id !== pending.id || draft.editMode !== pending.from) return;
    applyFrameMode(pending.to);
  }));
  listen(colorButton, 'frame-color-select', event => action(() => {
    if (colorButton.disabled) return;
    const draft = editor.getState().draft;
    const ids = selectedFrameIds ? [...selectedFrameIds] : draft?.sourceTime !== null && draft ? [draft.id] : [];
    editor.setFrameColor(ids, event.detail);
    showMessage(`已将 ${ids.length} 帧标记为${frameColor(event.detail).label}，可撤销。`);
  }));
  listen(resetFrame, 'pose-select', event => {
    const id = event.detail;
    if (!id) return;
    action(() => {
      if (!editable || resetFrame.disabled) return;
      const before = editor.getState().draft?.editMode;
      closeFrameArray();
      editor.applyQuickPose(id);
      const converted = before === 'body' && editor.getState().draft.editMode !== 'body';
      showMessage(`已将“${poseOptions.find(pose => pose.id === id).label}”写入当前帧${converted ? '，已转为关节角度帧' : ''}，可撤销。`);
    });
  });
  function closeFrameArray() {
    const wasOpen = !frameArrayPanel.hidden;
    frameArrayPanel.hidden = true;
    frameArraySourceTime = null;
    frameArraySourceJSON = '';
    if (wasOpen) frameArrayOpen.focus({ preventScroll: true });
  }
  listen(frameArrayOpen, 'click', () => action(() => {
    const draft = editor.getState().draft;
    const frame = timeline.getState().keyframes.find(frame => frame.time === draft?.sourceTime);
    if (!frame) throw new Error('请先选中一个关键帧');
    timeline.pause();
    editor.endGesture();
    frameArraySourceTime = frame.time;
    frameArraySourceJSON = JSON.stringify(frame);
    const arrayEditable = editable && draft.editMode !== 'body';
    frameArrayMeta.textContent = `${frame.name ? `${frame.name} · ` : ''}${frame.time}ms · ${servoPanelOrder.length} 项角度 · ${arrayEditable ? '可编辑' : '只读'}`;
    frameArrayInput.value = formatFrameArray(draft.servos);
    frameArrayInput.readOnly = !arrayEditable;
    frameArrayInput.removeAttribute('aria-invalid');
    frameArraySave.disabled = !arrayEditable;
    frameArrayStatus.textContent = arrayEditable ? '' : '当前为只读；身体姿态帧请通过身体姿态编辑器调整。';
    frameArrayStatus.classList.remove('warning');
    frameArrayPanel.hidden = false;
    frameArrayInput.focus({ preventScroll: true });
  }));
  listen(frameArraySave, 'click', () => {
    if (!timeline || !editable) return;
    try {
      const servos = parseFrameArray(frameArrayInput.value);
      const draft = editor.getState().draft;
      const frame = timeline.getState().keyframes.find(frame => frame.time === frameArraySourceTime);
      if (!frame || draft?.sourceTime !== frameArraySourceTime || JSON.stringify(frame) !== frameArraySourceJSON) {
        throw new Error('所选帧已变化，请关闭并重新打开帧数组。');
      }
      editor.saveFramePose(servos);
      frameArraySourceJSON = JSON.stringify(timeline.getState().keyframes.find(frame => frame.time === frameArraySourceTime));
      frameArrayInput.value = formatFrameArray(servos);
      frameArrayInput.removeAttribute('aria-invalid');
      frameArrayStatus.classList.remove('warning');
      frameArrayStatus.textContent = `已保存 ${frameArraySourceTime}ms 的帧数组。`;
      showMessage(`已保存 ${frameArraySourceTime}ms 的帧数组，可撤销。`);
    } catch (error) {
      frameArrayInput.setAttribute('aria-invalid', 'true');
      frameArrayStatus.classList.add('warning');
      frameArrayStatus.textContent = error.message;
    }
  });
  listen(frameArrayInput, 'blur', (event) => {
    if ([frameArrayCancel, frameArrayClose, frameArraySave].includes(event.relatedTarget)) return;
    if (autoSave.checked && !frameArrayPanel.hidden && !frameArrayInput.readOnly) frameArraySave.click();
  });
  listen(frameArrayInput, 'input', () => {
    frameArrayInput.removeAttribute('aria-invalid');
    frameArrayStatus.classList.remove('warning');
    frameArrayStatus.textContent = '';
  });
  listen(frameArrayClose, 'click', closeFrameArray);
  listen(frameArrayCancel, 'click', closeFrameArray);
  listen(frameArrayPanel, 'keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeFrameArray(); }
  });
  function deleteSelectedFrames() {
    if (!editable) return;
    const count = editor.remove(selectedFrameIds ? [...selectedFrameIds] : null);
    selectedFrameIds = new Set();
    render();
    if (count) showMessage(`已删除 ${count} 个关键帧，可一次撤销。`);
  }
  listen(remove, 'click', () => action(deleteSelectedFrames));
  listen(markers, 'click', (event) => action(() => {
    const suppressed = suppressMarkerClick && event.detail > 0;
    suppressMarkerClick = false;
    if (suppressed) return;
    const button = event.target.closest('button[data-time]');
    if (!button) return;
    if (!selectedFrameIds?.has(button.dataset.frameId)) selectedFrameIds = null;
    editor.navigate(Number(button.dataset.time));
    showMessage(editable
      ? (autoSave.checked ? '已选中此帧，编辑结束后自动保存修改。' : '已选中此帧。调整姿态后点击“应用修改”写入关键帧。')
      : '已选中此帧；可 Ctrl/Cmd 点击或拖框多选，复制后切换到临时动作粘贴。');
  }));
  listen(scrub, 'input', () => action(() => {
    editor.navigate(Math.round(Number(scrub.value)));
    revealTime(timeline.getState().time);
  }));
  listen(play, 'click', () => action(() => {
    editor.endGesture();
    if (timeline.play()) showMessage('正在播放已应用的关键帧。');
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
    loadConfirmDescription.firstElementChild.textContent = `${label}动作会覆盖临时动作，原有内容将被替换。`;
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
      const copied = JSON.parse(timeline.exportJSON());
      timeline.replaceAction({ ...copied, id: newFrameId(),
        keyframes: copied.keyframes.map(frame => ({ ...frame, id: newFrameId() })) });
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
  async function copySample() {
    refreshSample();
    const text = sampleCode.textContent;
    const successMessage = '已复制PY代码。';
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
  listen(pythonDownload, 'click', () => action(() => {
    downloadPython(toPythonCode(timeline.exportJSON()), `${activeRobot.id}-motion.py`);
    showMessage('已下载PY文件。');
  }));
  listen(sampleDownload, 'click', () => action(() => {
    refreshSample();
    downloadPython(sampleCode.textContent, `${activeRobot.id}-motion.py`);
    sampleStatus.textContent = '已下载PY文件。';
  }));
  function makeDraggable(floatingPanel, handle) {
    listen(handle, 'pointerdown', (event) => {
      if (event.target.closest('button') || event.button !== 0) return;
      event.preventDefault();
      const rect = floatingPanel.getBoundingClientRect();
      const offsetX = event.clientX - rect.left;
      const offsetY = event.clientY - rect.top;
      const pointerId = event.pointerId;
      const move = (moveEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        floatingPanel.style.left = `${Math.max(0, Math.min(window.innerWidth - floatingPanel.offsetWidth, moveEvent.clientX - offsetX))}px`;
        floatingPanel.style.top = `${Math.max(0, Math.min(window.innerHeight - floatingPanel.offsetHeight, moveEvent.clientY - offsetY))}px`;
        floatingPanel.style.right = 'auto';
        floatingPanel.style.bottom = 'auto';
      };
      const end = (endEvent) => {
        if (endEvent.type !== 'blur' && endEvent.pointerId !== pointerId) return;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        window.removeEventListener('blur', end);
      };
      window.addEventListener('pointermove', move, { signal: listeners.signal });
      window.addEventListener('pointerup', end, { signal: listeners.signal });
      window.addEventListener('pointercancel', end, { signal: listeners.signal });
      window.addEventListener('blur', end, { signal: listeners.signal });
    });
  }
  makeDraggable(samplePanel, sampleHandle);
  makeDraggable(frameArrayPanel, frameArrayHandle);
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
    closeFrameArray();
    panel.querySelectorAll('button, input, select').forEach((control) => { control.disabled = true; });
    [save, newMotion, load, sampleOpen, pythonDownload, copyToTemporary].forEach((control) => { control.disabled = true; });
    temporaryMotionButton.disabled = true;
    showMessage(text, text.startsWith('正在加载') ? 'info' : 'warning');
  }
  fail('正在加载机器人…');
  return {
    captureDraft() {
      editor?.endGesture();
      return { editable, activeTemporaryAction, editor: editor?.capture(),
        scrollLeft: viewport.scrollLeft, autoSave: autoSave.checked, snap: snap.checked, step: step.value };
    },
    restoreDraft(draft) {
      if (!draft) return;
      activeTemporaryAction = Boolean(draft.activeTemporaryAction);
      setEditMode(Boolean(draft.editable));
      if (draft.editor) editor.restore(draft.editor);
      autoSave.checked = draft.autoSave ?? true;
      snap.checked = draft.snap ?? true;
      step.value = draft.step ?? '100';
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
      pythonDownload.disabled = false;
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
    poseEdited(bodyPose) { if (editable) editor?.poseEdited(bodyPose); },
    endPoseEdit: finishEdit,
    dispose() {
      closeFrameArray();
      editor?.endGesture();
      disposed = true;
      resizeObserver.disconnect();
      listeners.abort();
      frameModeConfirm.close();
      frameModeConfirm.remove();
      selectionBox.remove();
      colorMenu.dispose();
      colorButton.remove();
      quickPoseMenu.dispose();
      modeBar.remove();
      frameSaveStatus.remove();
      timeline?.pause();
      timeline = null;
    },
  };
}
