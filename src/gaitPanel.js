import { gaitOptions } from './gaits.js';
import { createPhysicalTripodGait } from './physicalTripod.js';

export function createGaitPanel({ onOscillatorPreset = () => {}, onModeChange = () => {} } = {}) {
  const container = document.querySelector('#gait-buttons');
  const message = document.querySelector('#gait-status');
  const restore = document.querySelector('#restore-motion');
  const mode = document.querySelector('#gait-mode');
  const oscillatorPanel = document.querySelector('#oscillator-panel');
  const listeners = new AbortController();
  let timeline = null;
  let controller = null;
  let showRestoredPose = () => {};
  let backup = null;
  let timelineState = null;
  let oscillatorState = null;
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
  }

  function render(state) {
    timelineState = state;
    if (mode.value === 'oscillator') {
      renderOscillator(oscillatorState);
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
    } else message.textContent = '两组三足交替支撑，点击开始循环。';
  }
  function renderOscillator(state) {
    oscillatorState = state;
    if (mode.value !== 'oscillator') return;
    const active = gaitOptions.find((option) => option.id === state?.preset);
    buttons.forEach((button, id) => button.setAttribute('aria-pressed', String(active?.id === id)));
    if (!state) { message.textContent = '机器人加载后可使用振荡器。'; return; }
    const status = { playing: '播放中', paused: '已暂停', stopped: '已停止' }[state.status];
    message.textContent = `${active?.label ?? '自定义'} · 振荡器${status}`;
  }
  function setMode(value) {
    mode.value = value;
    oscillatorPanel.hidden = value !== 'oscillator';
    restore.hidden = value === 'oscillator';
    if (value === 'oscillator') renderOscillator(oscillatorState);
    else if (timelineState) render(timelineState);
  }
  function resetToDefaultMode() {
    backup = null;
    restore.disabled = true;
    mode.value = 'keyframes';
    oscillatorPanel.hidden = true;
    restore.hidden = false;
    buttons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
    message.textContent = '已退出步态，机器人回到初始姿态。';
  }
  mode.addEventListener('change', () => {
    onModeChange();
    setMode(mode.value);
  }, { signal: listeners.signal });
  container.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-gait]');
    if (!timeline || !button || button.disabled) return;
    try {
      if (mode.value === 'oscillator') {
        onOscillatorPreset(button.dataset.gait);
        return;
      }
      // 第一次打开步态时备份原动作，切换四种步态不会覆盖这份备份。
      if (!backup) backup = { json: timeline.exportJSON(), state: timeline.getState(), angles: controller.getServoAngles() };
      timeline.replaceAction(createPhysicalTripodGait(button.dataset.gait));
      timeline.setLoop(true);
      timeline.play();
      restore.disabled = false;
    } catch (error) { message.textContent = error.message; }
  }, { signal: listeners.signal });
  restore.addEventListener('click', () => {
    if (!timeline || !backup) return;
    try {
      timeline.importJSON(backup.json);
      timeline.setSpeed(backup.state.speed);
      timeline.setLoop(backup.state.loop);
      timeline.seek(backup.state.time);
      showRestoredPose(controller.applyPose(backup.angles));
      backup = null;
      restore.disabled = true;
      message.textContent = '原动作已恢复，可通过时间轴继续播放。';
    } catch (error) { message.textContent = error.message; }
  }, { signal: listeners.signal });
  return {
    connect(nextTimeline, nextController, onRestorePose) {
      timeline = nextTimeline;
      controller = nextController;
      showRestoredPose = onRestorePose;
      buttons.forEach((button) => { button.disabled = false; });
      mode.disabled = false;
      render(timeline.getState());
    },
    render, renderOscillator, setMode, resetToDefaultMode,
    fail() {
      buttons.forEach((button) => { button.disabled = true; });
      restore.disabled = true;
      mode.disabled = true;
      message.textContent = '机器人加载后可使用步态。';
    },
    dispose() { listeners.abort(); timeline = null; controller = null; backup = null; },
  };
}
