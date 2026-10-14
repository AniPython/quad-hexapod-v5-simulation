import { activeRobot, robotStorageKey } from './robotProfile.js';
// 时间轴 UI：记录、预览和播放操作，插值由 timeline.js 统一完成。
import { highlightJSON } from './jsonHighlight.js';
import { robotConfig } from './robotConfig.js';

export function createTimelinePanel({ onEditModeChange = () => {}, onTemporaryActionActivate = () => {} } = {}) {
  const temporaryActionStorageKey = robotStorageKey('temporary-action');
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
  let disposed = false;
  let sampleJSON = '';
  let editable = false;
  let temporaryActionJSON = readTemporaryAction();
  let activeTemporaryAction = false;
  let editingSourceTime = null;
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
      editingSourceTime = null;
      timeline.importJSON(temporaryActionJSON);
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
    setEditMode(false);
    activeTemporaryAction = false;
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
    if (!nextEditable && editable) saveTemporaryAction();
    editable = Boolean(nextEditable);
    if (!editable) editingSourceTime = null;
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

  function validDraftTime() {
    const value = Number(draftTime.value);
    if (!draftTime.value.trim() || !Number.isSafeInteger(value) || value < 0) {
      throw new Error('请输入非负整数时间，单位为毫秒');
    }
    return value;
  }
  function render(state = timeline?.getState()) {
    if (!timeline || !state) return;
    if (editable && activeTemporaryAction) saveTemporaryAction();
    if (document.activeElement !== nameInput) nameInput.value = state.name;
    renderTemporaryMotionButton();
    const { time, duration, keyframes, status } = state;
    let at = null;
    try { at = validDraftTime(); } catch { /* 输入过程中允许暂时留空。 */ }
    const displayEnd = Math.max(1500, Math.ceil(Math.max(duration, at ?? 0, editingSourceTime ?? 0) / 500) * 500);
    const signature = `${displayEnd}:${keyframes.map((frame) => `${frame.time}:${frame.name ?? ''}`).join(',')}`;
    if (signature !== markerSignature) {
      markers.replaceChildren();
      for (const frame of keyframes) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'keyframe-marker';
        button.dataset.time = String(frame.time);
        button.style.left = `${frame.time / displayEnd * 100}%`;
        button.title = `${frame.name ? `${frame.name} · ` : ''}${frame.time}ms：点击预览或更新此帧`;
        button.setAttribute('aria-label', `预览 ${frame.name ? `${frame.name}，` : ''}${frame.time} 毫秒关键帧`);
        markers.appendChild(button);
      }
      ticks.replaceChildren();
      for (let time = 0; time <= displayEnd; time += 500) {
        const tick = document.createElement('span');
        tick.textContent = `${time}ms`;
        tick.style.left = `${time / displayEnd * 100}%`;
        ticks.appendChild(tick);
      }
      markerSignature = signature;
    }
    markers.querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.time) === time));
    });
    cursor.style.left = `${time / displayEnd * 100}%`;
    scrub.max = String(displayEnd);
    scrub.value = String(time);
    scrub.disabled = keyframes.length === 0;
    scrub.setAttribute('aria-valuetext', `${Math.round(time)} 毫秒`);
    const sourceExists = editingSourceTime !== null && keyframes.some((frame) => frame.time === editingSourceTime);
    const targetConflict = at !== null && at !== editingSourceTime && keyframes.some((frame) => frame.time === at);
    const showTarget = editable && sourceExists && at !== null && at !== editingSourceTime;
    targetMarker.hidden = !showTarget;
    if (showTarget) targetMarker.style.left = `${at / displayEnd * 100}%`;
    play.disabled = keyframes.length < 2 || status === 'playing';
    pause.disabled = status !== 'playing';
    stop.disabled = keyframes.length === 0;
    copyToTemporary.disabled = keyframes.length === 0;
    save.disabled = keyframes.length === 0;
    loop.checked = state.loop;
    speed.value = String(state.speed);
    const exists = keyframes.some((frame) => frame.time === at);
    update.disabled = !editable || !sourceExists || at === null || targetConflict;
    update.title = targetConflict ? '目标时间已存在其他关键帧' : '更新所选关键帧及其目标时间';
    add.textContent = exists || sourceExists ? '向后添加关键帧' : '添加关键帧';
    add.title = exists || sourceExists
      ? '从当前时间向后每隔 100ms 寻找空位置，不会覆盖已有关键帧'
      : '在当前时间添加关键帧';
    add.disabled = !editable || at === null;
    const removeTime = editingSourceTime ?? at;
    remove.disabled = !editable || removeTime === null || !keyframes.some((frame) => frame.time === removeTime);
  }
  function action(fn) {
    if (!timeline) return;
    try { fn(); }
    catch (error) { showMessage(error.message, 'warning'); }
  }
  function listen(element, event, fn) {
    element.addEventListener(event, fn, { signal: listeners.signal });
  }
  listen(draftTime, 'input', () => render());
  listen(descriptionInput, 'input', () => action(() => timeline.setDescription(descriptionInput.value)));
  listen(nameInput, 'input', () => {
    if (nameInput.value.trim()) action(() => timeline.setName(nameInput.value));
  });
  listen(nameInput, 'change', () => {
    if (!nameInput.value.trim()) {
      nameInput.value = timeline?.getState().name ?? '';
      showMessage('动作名称不能为空。', 'warning');
    } else nameInput.value = timeline?.getState().name ?? nameInput.value.trim();
  });
  listen(add, 'click', () => action(() => {
    const at = validDraftTime();
    const frames = timeline.getState().keyframes;
    const occupied = new Set(frames.map((frame) => frame.time));
    let insertAt = at;
    if (occupied.has(insertAt) || editingSourceTime !== null) {
      if (!Number.isSafeInteger(insertAt + 100)) throw new Error('无法在当前时间之后找到有效的关键帧位置');
      insertAt += 100;
    }
    if (occupied.has(insertAt)) throw new Error('目标时间点已存在帧, 添加帧失败');
    timeline.addKeyframe(insertAt, undefined, draftName.value);
    editingSourceTime = null;
    showMessage(insertAt === at
      ? `已保存 ${insertAt}ms 的完整姿态。`
      : `已向后添加关键帧至 ${insertAt}ms，未覆盖现有帧。`);
    draftTime.value = String(insertAt);
    draftName.value = '';
    render();
  }));
  listen(update, 'click', () => action(() => {
    const at = validDraftTime();
    if (editingSourceTime === null) throw new Error('请先选择要更新的关键帧');
    const previousTime = editingSourceTime;
    timeline.updateKeyframe(previousTime, at, undefined, draftName.value);
    editingSourceTime = at;
    showMessage(previousTime === at ? `已更新 ${at}ms 的关键帧。` : `已将关键帧从 ${previousTime}ms 移到 ${at}ms。`);
    render();
  }));
  listen(remove, 'click', () => action(() => {
    const at = editingSourceTime ?? validDraftTime();
    timeline.removeKeyframe(at);
    editingSourceTime = null;
    showMessage(`已删除 ${at}ms 关键帧。`);
  }));
  listen(markers, 'click', (event) => action(() => {
    const button = event.target.closest('button[data-time]');
    if (!button) return;
    editingSourceTime = Number(button.dataset.time);
    draftTime.value = button.dataset.time;
    draftName.value = timeline.getState().keyframes.find((frame) => frame.time === editingSourceTime)?.name ?? '';
    timeline.seek(editingSourceTime);
    render();
    showMessage(editable
      ? '已预览此帧。调整姿态后点击“更新关键帧”保存修改。'
      : '只读预览此帧；切换到“编辑”后可修改姿态并更新关键帧。');
  }));
  listen(scrub, 'input', () => action(() => {
    editingSourceTime = null;
    timeline.seek(Number(scrub.value));
    draftTime.value = String(Math.round(timeline.getState().time));
    render();
  }));
  listen(play, 'click', () => action(() => {
    if (timeline.play()) showMessage('帧间线性插值播放；手动调整姿态会暂停。');
  }));
  listen(pause, 'click', () => action(() => timeline.pause()));
  listen(stop, 'click', () => action(() => {
    timeline.stop();
    showMessage('已回到起点姿态。');
  }));
  listen(loop, 'change', () => action(() => timeline.setLoop(loop.checked)));
  listen(speed, 'change', () => action(() => timeline.setSpeed(Number(speed.value))));
  listen(save, 'click', () => action(() => {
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
      editingSourceTime = 0;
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
      saveTemporaryAction();
      syncMetadataFromTimeline();
      setEditMode(true);
      onTemporaryActionActivate();
      showMessage('已新建动作：仅含一帧，全部舵机为 90°；已覆盖临时动作并进入编辑状态。');
    }
    if (confirmedAction === 'copy') {
      timeline.pause();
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
      const imported = JSON.parse(timeline.exportJSON());
      saveTemporaryAction();
      syncMetadataFromTimeline();
      setEditMode(true);
      onTemporaryActionActivate();
      draftTime.value = String(timeline.getState().duration + 500);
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
      return { editable, activeTemporaryAction, time: draftTime.value, name: draftName.value, editingSourceTime };
    },
    restoreDraft(draft) {
      if (!draft) return;
      activeTemporaryAction = Boolean(draft.activeTemporaryAction);
      setEditMode(Boolean(draft.editable));
      draftTime.value = draft.time;
      draftName.value = draft.name;
      editingSourceTime = draft.editingSourceTime;
      syncMetadataFromTimeline();
      render();
    },
    connect(nextTimeline) {
      timeline = nextTimeline;
      panel.querySelectorAll('button, input, select').forEach((control) => { control.disabled = false; });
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
    dispose() {
      disposed = true;
      listeners.abort();
      timeline?.pause();
      timeline = null;
    },
  };
}
