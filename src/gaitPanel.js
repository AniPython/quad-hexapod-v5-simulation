import { activeRobot } from './robotProfile.js';
import { gaitOptions } from './gaits.js';
import { createPhysicalTripodGait } from './physicalTripod.js';

export function createGaitPanel({ onOscillatorPreset = () => {}, onModeChange = () => {} } = {}) {
  const container = document.querySelector('#gait-buttons');
  const oscillatorContainer = document.querySelector('#oscillator-gait-buttons');
  const message = document.querySelector('#gait-status');
  let mode = 'keyframes';
  const listeners = new AbortController();
  let timeline = null;
  let controller = null;
  let showRestoredPose = () => {};
  let backup = null;
  let timelineState = null;
  let oscillatorState = null;
  let selectionSuppressed = false;
  const buttons = new Map();
  container.replaceChildren();
  for (const option of gaitOptions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.gait = option.id;
    button.textContent = option.label;
    button.disabled = true;
    button.setAttribute('aria-pressed', 'false');
    buttons.set(option.id, button);
    container.appendChild(button);
    const oscillatorButton = document.createElement('button');
    oscillatorButton.type = 'button';
    oscillatorButton.dataset.oscillatorGait = option.id;
    oscillatorButton.textContent = option.label;
    oscillatorButton.disabled = true;
    oscillatorButton.setAttribute('aria-pressed', 'false');
    oscillatorContainer.appendChild(oscillatorButton);
  }

  function render(state) {
    timelineState = state;
    if (mode === 'oscillator') {
      renderOscillator(oscillatorState);
      return;
    }
    if (selectionSuppressed) {
      buttons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
      return;
    }
    const active = gaitOptions.find((option) => state.rootMotion
      && option.distancePerCycle === state.rootMotion.distancePerCycle
      && (option.lateralPerCycle ?? 0) === (state.rootMotion.lateralPerCycle ?? 0)
      && option.turnPerCycle === state.rootMotion.turnPerCycle);
    buttons.forEach((button, id) => button.setAttribute('aria-pressed', String(active?.id === id)));
    if (active) {
      const status = { playing: '播放中', paused: '已暂停', stopped: '已停止', finished: '已结束' }[state.status];
      message.textContent = `${active.label} · ${status} · ${state.speed}×`;
    } else message.textContent = activeRobot.id === 'quad' ? '对角腿交替步态，点击开始循环；可编辑参数调试。' : '两组三足交替支撑，点击开始循环。';
  }
  function renderOscillator(state) {
    oscillatorState = state;
    if (mode !== 'oscillator') return;
    if (selectionSuppressed) {
      oscillatorContainer.querySelectorAll('[data-oscillator-gait]').forEach((button) => button.setAttribute('aria-pressed', 'false'));
      return;
    }
    const active = gaitOptions.find((option) => option.id === state?.preset);
    oscillatorContainer.querySelectorAll('[data-oscillator-gait]').forEach((button) => button.setAttribute('aria-pressed', String(active?.id === button.dataset.oscillatorGait)));
    if (!state) { message.textContent = '机器人加载后可使用振荡器。'; return; }
    const status = { playing: '播放中', paused: '已暂停', stopped: '已停止' }[state.status];
    message.textContent = `${active?.label ?? '自定义'} · 振荡器${status}`;
  }
  function setMode(value) {
    mode = value;
    if (value === 'oscillator') renderOscillator(oscillatorState);
    else if (timelineState) render(timelineState);
  }
  function resetToDefaultMode() {
    backup = null;
    selectionSuppressed = false;
    mode = 'keyframes';
    buttons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
    message.textContent = '已退出步态，机器人回到初始姿态。';
  }
  container.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-gait]');
    if (!timeline || !button || button.disabled) return;
    try {
      selectionSuppressed = false;
      onModeChange();
      mode = 'keyframes';
      // 第一次打开步态时备份原动作，切换四种步态不会覆盖这份备份。
      if (!backup) backup = { json: timeline.exportJSON(), state: timeline.getState(), angles: controller.getServoAngles() };
      timeline.replaceAction({ ...createPhysicalTripodGait(button.dataset.gait), name: button.textContent });
      timeline.setLoop(true);
      timeline.play();
    } catch (error) { message.textContent = error.message; }
  }, { signal: listeners.signal });
  oscillatorContainer.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-oscillator-gait]');
    if (!button || button.disabled) return;
    selectionSuppressed = false;
    onModeChange();
    mode = 'oscillator';
    onOscillatorPreset(button.dataset.oscillatorGait);
  }, { signal: listeners.signal });
  return {
    connect(nextTimeline, nextController, onRestorePose) {
      timeline = nextTimeline;
      controller = nextController;
      showRestoredPose = onRestorePose;
      buttons.forEach((button) => { button.disabled = false; });
      oscillatorContainer.querySelectorAll('button').forEach((button) => { button.disabled = false; });
      render(timeline.getState());
    },
    render, renderOscillator, setMode, resetToDefaultMode,
    activateCustomOscillator() {
      selectionSuppressed = false;
      mode = 'oscillator';
      renderOscillator(oscillatorState);
    },
    clearSelection() {
      selectionSuppressed = true;
      buttons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
      oscillatorContainer.querySelectorAll('[data-oscillator-gait]').forEach((button) => button.setAttribute('aria-pressed', 'false'));
    },
    fail() {
      buttons.forEach((button) => { button.disabled = true; });
      oscillatorContainer.querySelectorAll('button').forEach((button) => { button.disabled = true; });
      message.textContent = '机器人加载后可使用步态。';
    },
    dispose() { listeners.abort(); timeline = null; controller = null; backup = null; },
  };
}
