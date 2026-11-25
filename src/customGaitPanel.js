import { activeRobot, servoCount, robotStorageKey } from './robotProfile.js';
import { validateOscillatorParameters } from './oscillator.js';
import { oscillatorGaits, oscillatorServoOrder } from './oscillatorGaits.js';
import { gaitOptions } from './gaits.js';
import { toPythonCode, highlightPython, downloadPython } from './pythonCode.js';

const fields = ['period', 'amplitude', 'offset', 'phase'];
const fieldLabels = { period: '周期', amplitude: '振幅', offset: '偏移', phase: '相位' };
const gaitServos = [
  ['LFD', '左前下'], ['LFU', '左前上'], ['RFU', '右前上'], ['RFD', '右前下'],
  ['LMD', '左中下'], ['LMU', '左中上'], ['RMU', '右中上'], ['RMD', '右中下'],
  ['LBD', '左后下'], ['LBU', '左后上'], ['RBU', '右后上'], ['RBD', '右后下'],
].filter(([name]) => oscillatorServoOrder.includes(name));
const gaitServoOrder = gaitServos.map(([name]) => name);
const displayIndices = gaitServoOrder.map((name) => oscillatorServoOrder.indexOf(name));

export function createCustomGaitPanel({ onTemporaryGaitActivate = () => {} } = {}) {
  const temporaryGaitStorageKey = robotStorageKey('temporary-gait');
  const panel = document.querySelector('#custom-gait-panel');
  const get = (id) => panel.querySelector(`#${id}`);
  const selections = {};
  const batches = {};
  const arrayButtons = {};
  const edited = Object.fromEntries(fields.map((field) => [field, new Set()]));
  const inputs = Object.fromEntries(fields.map((field) => {
    const controls = gaitServos.map(([servo, label]) => {
      const cell = document.createElement('div');
      cell.className = 'gait-input-cell';
      const input = document.createElement('input');
      input.type = 'number';
      input.step = '1';
      input.inputMode = 'numeric';
      input.required = true;
      input.disabled = true;
      input.placeholder = `${label} ${servo}`;
      input.setAttribute('aria-label', `${fieldLabels[field]} ${label} ${servo}`);
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.disabled = true;
      checkbox.setAttribute('aria-label', `选择${fieldLabels[field]} ${label} ${servo}`);
      cell.append(input, checkbox);
      return { cell, input, checkbox };
    });
    const grid = get(`gait-${field}`);
    grid.replaceChildren(...controls.map(({ cell }) => cell));
    selections[field] = controls.map(({ checkbox }) => checkbox);
    const toolbar = grid.parentElement.querySelector('.gait-batch-controls');
    arrayButtons[field] = toolbar.querySelector('[data-gait-array-open]');
    batches[field] = {
      input: toolbar.querySelector(`#gait-${field}-batch`),
      all: toolbar.querySelector('[data-gait-select-all]'),
      none: toolbar.querySelector('[data-gait-select-none]'),
    };
    return [field, controls.map(({ input }) => input)];
  }));
  const name = get('gait-motion-name');
  const eyeLook = get('gait-eye-look');
  const description = get('gait-motion-description');
  const steps = get('gait-motion-steps');
  const radios = [...panel.querySelectorAll('[name="gait-edit-mode"]')];
  const scrub = get('gait-timeline-scrub');
  const previewTime = get('gait-preview-time');
  const previewDuration = get('gait-preview-duration');
  const apply = get('gait-apply');
  const play = get('gait-timeline-play');
  const pause = get('gait-timeline-pause');
  const stop = get('gait-timeline-stop');
  const loop = get('gait-timeline-loop');
  const speed = get('gait-timeline-speed');
  const newMotion = get('gait-new-motion');
  const load = get('gait-load-motion');
  const save = get('gait-save-motion');
  const sample = get('gait-motion-sample-open');
  const file = get('gait-motion-file');
  const message = get('gait-timeline-message');
  const arrayPanel = document.querySelector('#gait-array-panel');
  const arrayTitle = document.querySelector('#gait-array-title');
  const arrayInput = document.querySelector('#gait-array-input');
  const arrayApply = document.querySelector('#gait-array-apply');
  const arrayCancel = document.querySelector('#gait-array-cancel');
  const arrayClose = document.querySelector('#gait-array-close');
  const arrayHandle = document.querySelector('#gait-array-drag-handle');
  const samplePanel = document.querySelector('#gait-python-panel');
  const sampleCode = document.querySelector('#gait-python-code');
  const sampleStatus = document.querySelector('#gait-python-status');
  const sampleCopy = document.querySelector('#gait-python-copy');
  const sampleDownload = document.querySelector('#gait-python-download');
  const sampleClose = document.querySelector('#gait-python-close');
  const sampleHandle = document.querySelector('#gait-python-drag-handle');
  const temporaryGaitButton = document.querySelector('#temporary-gait');
  const copyToTemporaryGait = document.querySelector('#copy-to-temporary-gait');
  const copyConfirm = document.querySelector('#copy-gait-confirm');
  const copyConfirmTitle = document.querySelector('#copy-gait-confirm-title');
  const copyConfirmDescription = document.querySelector('#copy-gait-confirm-description');
  const copyCancel = document.querySelector('#copy-gait-cancel');
  const copyContinue = document.querySelector('#copy-gait-continue');
  const listeners = new AbortController();
  let oscillator = null;
  let editable = false;
  let dirty = false;
  let disposed = false;
  let sampleJSON = '';
  let arrayField = null;
  let temporaryGaitJSON = readTemporaryGait();
  let activeTemporaryGait = false;
  let confirmAction = null;

  function showMessage(value, warning = false) {
    message.textContent = value;
    message.className = warning ? 'warning' : 'info';
  }
  function listen(element, event, handler) {
    element.addEventListener(event, handler, { signal: listeners.signal });
  }
  function action(handler) {
    if (!oscillator) return;
    try { handler(); } catch (error) { showMessage(error.message, true); }
  }
  function readTemporaryGait() {
    try {
      const stored = localStorage.getItem(temporaryGaitStorageKey);
      if (!stored) return '';
      validateOscillatorParameters(JSON.parse(stored));
      return stored;
    } catch {
      try { localStorage.removeItem(temporaryGaitStorageKey); } catch { /* 浏览器存储不可用。 */ }
      return '';
    }
  }
  function renderTemporaryGaitButton() {
    const storedName = temporaryGaitJSON ? JSON.parse(temporaryGaitJSON).name : '';
    const gaitName = typeof storedName === 'string' ? storedName.trim() : '';
    temporaryGaitButton.textContent = temporaryGaitJSON ? `临时动作-${gaitName || '未命名步态'}` : '未载入';
    temporaryGaitButton.title = temporaryGaitJSON ? '载入已保存的临时步态' : '将当前步态保存为临时步态';
    temporaryGaitButton.setAttribute('aria-pressed', String(activeTemporaryGait));
  }
  function saveTemporaryGait() {
    if (!oscillator) return;
    const nextJSON = oscillator.exportJSON();
    if (nextJSON !== temporaryGaitJSON) {
      temporaryGaitJSON = nextJSON;
      try { localStorage.setItem(temporaryGaitStorageKey, nextJSON); }
      catch { showMessage('浏览器本地存储不可用，临时步态暂时只保存在当前页面。', true); }
    }
    activeTemporaryGait = true;
    renderTemporaryGaitButton();
  }
  function createTemporaryGait() {
    oscillator.setParameters(oscillator.getState().parameters);
    saveTemporaryGait();
    onTemporaryGaitActivate();
  }
  function clearTemporaryGait() {
    temporaryGaitJSON = '';
    activeTemporaryGait = false;
    try { localStorage.removeItem(temporaryGaitStorageKey); } catch { /* 浏览器存储不可用。 */ }
    renderTemporaryGaitButton();
  }
  function restoreTemporaryGait() {
    try {
      oscillator.pause();
      oscillator.importJSON(temporaryGaitJSON);
      activeTemporaryGait = true;
      renderTemporaryGaitButton();
      onTemporaryGaitActivate();
      return true;
    } catch (error) {
      clearTemporaryGait();
      showMessage(`本地临时步态无法载入，已清除失效数据：${error.message}`, true);
      return false;
    }
  }
  function setEditable(value) {
    if (value && !activeTemporaryGait) {
      if (temporaryGaitJSON) {
        if (!restoreTemporaryGait()) createTemporaryGait();
      } else createTemporaryGait();
    }
    if (!value && editable && activeTemporaryGait && !dirty) saveTemporaryGait();
    editable = Boolean(value);
    closeArrayPanel();
    radios.forEach((radio) => { radio.checked = (radio.value === 'editable') === editable; });
    name.disabled = !editable;
    eyeLook.disabled = !editable;
    description.disabled = !editable;
    steps.disabled = !editable;
    fields.forEach((field) => {
      inputs[field].forEach((input) => { input.disabled = !editable; });
      selections[field].forEach((checkbox) => { checkbox.disabled = !editable; });
      Object.values(batches[field]).forEach((control) => { control.disabled = !editable; });
    });
    render();
  }
  function refreshSample() {
    if (!oscillator || samplePanel.hidden) return;
    const json = oscillator.exportJSON();
    if (json === sampleJSON) return;
    sampleJSON = json;
    sampleCode.innerHTML = highlightPython(toPythonCode(json));
  }
  function render(state = oscillator?.getState(), reason = '') {
    if (!oscillator || !state) return;
    if (reason === 'connect' || reason === 'parameters') {
      fields.forEach((field) => {
        inputs[field].forEach((input, position) => {
          input.value = String(Math.round(state.parameters[field][displayIndices[position]]));
        });
        selections[field].forEach((checkbox) => { checkbox.checked = false; });
        batches[field].input.value = '';
        edited[field].clear();
      });
      dirty = false;
    }
    if (activeTemporaryGait && editable && !dirty && reason !== 'tick') saveTemporaryGait();
    renderTemporaryGaitButton();
    if (reason !== 'metadata' || document.activeElement !== name) name.value = state.name;
    if (reason !== 'metadata' || document.activeElement !== description) description.value = state.description;
    if (reason !== 'metadata' || document.activeElement !== steps) steps.value = String(state.steps);
    eyeLook.value = state.eyeLook;
    const duration = Math.max(...state.parameters.period);
    const previewRange = state.loop ? duration : duration * state.steps;
    const displayTime = state.loop && state.status !== 'stopped' ? state.time % duration : Math.min(state.time, previewRange);
    scrub.max = String(previewRange);
    scrub.value = String(displayTime);
    scrub.setAttribute('aria-valuetext', `${Math.round(displayTime)} 毫秒`);
    previewTime.textContent = `${Math.round(displayTime)}ms`;
    previewDuration.textContent = `预览范围 0–${Math.round(previewRange)}ms`;
    play.disabled = dirty || state.status === 'playing';
    pause.disabled = state.status !== 'playing';
    stop.disabled = false;
    apply.disabled = !editable || !dirty;
    save.disabled = dirty;
    sample.disabled = dirty;
    copyToTemporaryGait.disabled = dirty;
    loop.checked = state.loop;
    speed.value = String(state.speed);
    refreshSample();
  }
  function markParameterChanged(messageText = '参数已修改，点击“应用参数”生效。') {
    oscillator?.pause();
    dirty = true;
    render();
    showMessage(messageText);
  }
  function applyBatch(field) {
    const text = batches[field].input.value.trim();
    if (!text) return;
    const value = Number(text);
    if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(value)) {
      showMessage(`${fieldLabels[field]}的批量值请输入整数。`, true);
      return;
    }
    const selected = selections[field].flatMap((checkbox, index) => checkbox.checked ? [index] : []);
    if (selected.length === 0) {
      showMessage(`请先勾选要批量设置的${fieldLabels[field]}输入框。`, true);
      return;
    }
    selected.forEach((index) => {
      inputs[field][index].value = String(value);
      edited[field].add(index);
    });
    markParameterChanged(`已批量设置 ${selected.length} 个${fieldLabels[field]}，点击“应用参数”生效。`);
  }
  function closeArrayPanel() {
    const opener = arrayButtons[arrayField];
    const restoreFocus = arrayPanel.contains(document.activeElement);
    arrayPanel.hidden = true;
    arrayField = null;
    if (restoreFocus) opener?.focus({ preventScroll: true });
  }
  function openArrayPanel(field) {
    arrayField = field;
    arrayTitle.textContent = `${fieldLabels[field]}数组(${editable ? '可编辑' : '只读'})`;
    arrayInput.value = `[${inputs[field].map((input) => input.value).join(', ')}]`;
    arrayInput.setAttribute('aria-label', `${fieldLabels[field]}数组`);
    arrayInput.removeAttribute('aria-invalid');
    arrayInput.readOnly = !editable;
    arrayApply.disabled = !editable;
    arrayPanel.hidden = false;
    arrayInput.focus({ preventScroll: true });
  }
  listen(arrayApply, 'click', () => action(() => {
    if (!editable || !arrayField) return;
    const field = arrayField;
    const match = /^\[([\s\S]*)\]$/.exec(arrayInput.value.trim());
    if (!match) {
      arrayInput.setAttribute('aria-invalid', 'true');
      showMessage(`${fieldLabels[field]}数组格式不正确：请使用方括号包裹，以英文逗号分隔 ${servoCount} 个整数。`, true);
      return;
    }
    const entries = match[1].trim() ? match[1].split(',').map((entry) => entry.trim()) : [];
    if (entries.length !== inputs[field].length) {
      arrayInput.setAttribute('aria-invalid', 'true');
      showMessage(`${fieldLabels[field]}数组必须包含 ${servoCount} 个整数，当前有 ${entries.length} 个元素。`, true);
      return;
    }
    const values = entries.map(Number);
    if (entries.some((entry, index) => !/^-?\d+$/.test(entry) || !Number.isSafeInteger(values[index]))) {
      arrayInput.setAttribute('aria-invalid', 'true');
      showMessage(`${fieldLabels[field]}数组的 ${servoCount} 个元素必须全部为整数，且不能超出安全整数范围。`, true);
      return;
    }
    values.forEach((value, index) => {
      inputs[field][index].value = String(value);
      edited[field].add(index);
    });
    closeArrayPanel();
    markParameterChanged(`已填入 ${servoCount} 个${fieldLabels[field]}，点击“应用参数”生效。`);
  }));
  listen(arrayCancel, 'click', closeArrayPanel);
  listen(arrayClose, 'click', closeArrayPanel);
  listen(arrayPanel, 'keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); closeArrayPanel(); }
  });
  listen(arrayInput, 'input', () => arrayInput.removeAttribute('aria-invalid'));
  fields.forEach((field) => {
    listen(arrayButtons[field], 'click', () => action(() => openArrayPanel(field)));
    inputs[field].forEach((input, index) => listen(input, 'input', () => {
      edited[field].add(index);
      markParameterChanged();
    }));
    selections[field].forEach((checkbox) => listen(checkbox, 'change', () => {
      if (checkbox.checked) applyBatch(field);
    }));
    listen(batches[field].input, 'input', () => applyBatch(field));
    listen(batches[field].all, 'click', () => {
      selections[field].forEach((checkbox) => { checkbox.checked = true; });
      applyBatch(field);
    });
    listen(batches[field].none, 'click', () => {
      selections[field].forEach((checkbox) => { checkbox.checked = false; });
    });
  });
  listen(apply, 'click', () => action(() => {
    const current = oscillator.getState().parameters;
    const parameters = Object.fromEntries(fields.map((field) => {
      const values = [...current[field]];
      edited[field].forEach((index) => {
        const input = inputs[field][index];
        const text = input.value.trim();
        const value = Number(text);
        if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(value)) {
          throw new Error(`${fieldLabels[field]}：${gaitServos[index][1]}（${gaitServos[index][0]}）请输入整数。`);
        }
        values[displayIndices[index]] = value;
      });
      return [field, values];
    }));
    validateOscillatorParameters(parameters);
    oscillator.setParameters(parameters);
    showMessage('已应用步态参数，可预览或播放。');
  }));
  function updateMetadata() {
    action(() => oscillator.setMetadata(name.value, description.value));
  }
  listen(name, 'input', () => { if (name.value.trim()) updateMetadata(); });
  listen(eyeLook, 'change', () => action(() => oscillator.setEyeLook(eyeLook.value)));
  listen(description, 'input', updateMetadata);
  listen(name, 'change', updateMetadata);
  listen(description, 'change', updateMetadata);
  listen(steps, 'input', () => {
    if (!/^\d+$/.test(steps.value)) return;
    action(() => oscillator.setSteps(Number(steps.value)));
  });
  listen(steps, 'change', () => {
    if (!oscillator) return;
    try {
      if (!/^\d+$/.test(steps.value)) throw new Error('步数必须是大于 0 的整数');
      oscillator.setSteps(Number(steps.value));
    } catch (error) {
      steps.value = String(oscillator.getState().steps);
      showMessage(error.message, true);
    }
  });
  listen(scrub, 'input', () => action(() => oscillator.seek(Number(scrub.value))));
  listen(play, 'click', () => action(() => oscillator.play()));
  listen(pause, 'click', () => action(() => oscillator.pause()));
  listen(stop, 'click', () => action(() => oscillator.stop()));
  listen(loop, 'change', () => action(() => oscillator.setLoop(loop.checked)));
  listen(speed, 'change', () => action(() => oscillator.setSpeed(Number(speed.value))));
  listen(save, 'click', () => action(() => {
    if (editable) oscillator.setMetadata(name.value, description.value);
    const url = URL.createObjectURL(new Blob([oscillator.exportJSON()], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${activeRobot.id}-gait.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showMessage('已保存步态动作 JSON。');
  }));
  function showOverwriteConfirm(action) {
    confirmAction = action;
    const label = { new: '新建', load: '载入', copy: '复制' }[action];
    copyConfirmTitle.textContent = `确认${label}步态`;
    copyConfirmDescription.firstElementChild.textContent = `${label}动作会覆盖临时步态，原有内容将被替换。`;
    copyContinue.textContent = `继续${label}`;
    copyConfirm.showModal();
  }
  listen(newMotion, 'click', () => { if (oscillator) showOverwriteConfirm('new'); });
  listen(load, 'click', () => { if (oscillator) showOverwriteConfirm('load'); });
  listen(file, 'change', async () => {
    const selected = file.files[0];
    if (!selected || !oscillator) return;
    oscillator.pause();
    try {
      const json = await selected.text();
      if (disposed) return;
      oscillator.importJSON(json);
      saveTemporaryGait();
      setEditable(true);
      onTemporaryGaitActivate();
      showMessage('已载入步态动作，参数可编辑。');
    } catch (error) {
      if (!disposed) showMessage(`载入失败：${error.message}。原动作已保留。`, true);
    } finally { file.value = ''; }
  });
  listen(sample, 'click', () => action(() => {
    if (editable) oscillator.setMetadata(name.value, description.value);
    sampleStatus.textContent = '';
    samplePanel.hidden = false;
    refreshSample();
    samplePanel.focus({ preventScroll: true });
  }));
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
  listen(sampleDownload, 'click', () => action(() => {
    refreshSample();
    downloadPython(sampleCode.textContent, `${activeRobot.id}-gait.py`);
    sampleStatus.textContent = '已下载PY文件。';
  }));
  function makeDraggable(floatingPanel, handle) {
    listen(handle, 'pointerdown', (event) => {
      if (event.target.closest('button') || event.button !== 0) return;
      const rect = floatingPanel.getBoundingClientRect();
      const offsetX = event.clientX - rect.left;
      const offsetY = event.clientY - rect.top;
      handle.setPointerCapture(event.pointerId);
      const move = (moveEvent) => {
        floatingPanel.style.left = `${Math.max(0, Math.min(window.innerWidth - floatingPanel.offsetWidth, moveEvent.clientX - offsetX))}px`;
        floatingPanel.style.top = `${Math.max(0, Math.min(window.innerHeight - floatingPanel.offsetHeight, moveEvent.clientY - offsetY))}px`;
        floatingPanel.style.right = 'auto';
        floatingPanel.style.bottom = 'auto';
      };
      const end = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
      };
      handle.addEventListener('pointermove', move, { signal: listeners.signal });
      handle.addEventListener('pointerup', end, { once: true, signal: listeners.signal });
      handle.addEventListener('pointercancel', end, { once: true, signal: listeners.signal });
    });
  }
  makeDraggable(samplePanel, sampleHandle);
  makeDraggable(arrayPanel, arrayHandle);
  listen(temporaryGaitButton, 'click', () => action(() => {
    if (!temporaryGaitJSON) {
      createTemporaryGait();
      setEditable(true);
      showMessage('已将当前步态保存为临时步态，并进入编辑状态。');
      return;
    }
    if (!activeTemporaryGait && !restoreTemporaryGait()) return;
    setEditable(true);
    onTemporaryGaitActivate();
    showMessage('已载入临时步态，当前为编辑状态。');
  }));
  listen(copyToTemporaryGait, 'click', () => { if (oscillator && !dirty) showOverwriteConfirm('copy'); });
  listen(copyCancel, 'click', () => copyConfirm.close());
  listen(copyConfirm, 'close', () => { confirmAction = null; });
  listen(copyContinue, 'click', () => action(() => {
    const confirmedAction = confirmAction;
    confirmAction = null;
    copyConfirm.close();
    if (confirmedAction === 'load') file.click();
    if (confirmedAction === 'new') {
      setEditable(false);
      activeTemporaryGait = false;
      oscillator.importJSON(JSON.stringify({
        type: 'oscillator', robot: activeRobot.id,
        name: '未命名步态',
        description: '',
        steps: 3,
        ...Object.fromEntries(Object.entries({ period: 2000, amplitude: 10, offset: 0, phase: 0 })
          .map(([field, value]) => [field, oscillatorServoOrder.map(() => value)])),
      }));
      saveTemporaryGait();
      setEditable(true);
      onTemporaryGaitActivate();
      showMessage('已新建步态动作：周期 2000ms、振幅 10°、偏移 0°、相位 0°；已覆盖临时步态并进入编辑状态。');
    }
    if (confirmedAction === 'copy') {
      oscillator.pause();
      createTemporaryGait();
      setEditable(true);
      showMessage('已将当前步态复制到临时步态，并保存到浏览器本地。');
    }
  }));
  listen(document, 'visibilitychange', () => { if (document.hidden) oscillator?.pause(); });
  renderTemporaryGaitButton();
  return {
    captureDraft() {
      return { editable, dirty, activeTemporaryGait,
        values: Object.fromEntries(fields.map(field => [field, inputs[field].map(input => input.value)])),
        selections: Object.fromEntries(fields.map(field => [field, selections[field].map(input => input.checked)])),
        edited: Object.fromEntries(fields.map(field => [field, [...edited[field]]])),
      };
    },
    restoreDraft(draft) {
      if (!draft) return;
      activeTemporaryGait = Boolean(draft.activeTemporaryGait);
      dirty = Boolean(draft.dirty);
      setEditable(Boolean(draft.editable));
      fields.forEach(field => {
        inputs[field].forEach((input, i) => { input.value = draft.values[field][i]; });
        selections[field].forEach((input, i) => { input.checked = Boolean(draft.selections[field][i]); });
        edited[field] = new Set(draft.edited[field]);
      });
      render();
      if (dirty) showMessage('已恢复尚未应用的参数，点击“应用参数”生效。');
    },
    connect(nextOscillator) {
      oscillator = nextOscillator;
      [scrub, play, pause, stop, loop, speed, newMotion, load, save, sample].forEach((control) => { control.disabled = false; });
      temporaryGaitButton.disabled = false;
      copyToTemporaryGait.disabled = false;
      Object.values(arrayButtons).forEach((button) => { button.disabled = false; });
      setEditable(false);
      render(oscillator.getState(), 'connect');
      showMessage('当前为只读状态，可预览和播放；切换到“编辑”后可设置参数。');
    },
    startPreset(id) {
      if (!oscillator) return;
      const parameters = oscillatorGaits[id];
      if (!parameters) throw new Error(`未知振荡器步态：${id}`);
      if (activeTemporaryGait && !dirty) saveTemporaryGait();
      activeTemporaryGait = false;
      setEditable(false);
      renderTemporaryGaitButton();
      oscillator.setParameters(parameters, id);
      oscillator.setMetadata(gaitOptions.find((option) => option.id === id)?.label ?? '自定义步态动作', '');
      oscillator.setSteps(3);
      showMessage('已载入内置步态，按空格键或播放按钮开始播放，可在此预览或编辑参数。');
    },
    render,
    fail(text = '机器人加载后可使用步态。') {
      closeArrayPanel();
      panel.querySelectorAll('button, input, select, textarea').forEach((control) => { control.disabled = true; });
      temporaryGaitButton.disabled = true;
      copyToTemporaryGait.disabled = true;
      showMessage(text, true);
    },
    dispose() { disposed = true; listeners.abort(); oscillator = null; samplePanel.hidden = true; closeArrayPanel(); copyConfirm.close(); },
  };
}
