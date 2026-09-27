import { oscillatorGaits, oscillatorServoOrder } from './oscillatorGaits.js';
import { gaitOptions } from './gaits.js';

export function createOscillatorPanel() {
  const panel = document.querySelector('#oscillator-panel');
  const fields = ['period', 'amplitude', 'offset', 'phase'];
  const inputs = Object.fromEntries(fields.map((field) => [field, panel.querySelector(`#oscillator-${field}`)]));
  const status = panel.querySelector('#oscillator-status');
  const message = panel.querySelector('#oscillator-message');
  const play = panel.querySelector('#oscillator-play');
  const pause = panel.querySelector('#oscillator-pause');
  const stop = panel.querySelector('#oscillator-stop');
  const speed = panel.querySelector('#oscillator-speed');
  const apply = panel.querySelector('#oscillator-apply');
  const save = panel.querySelector('#oscillator-save');
  const load = panel.querySelector('#oscillator-load');
  const file = panel.querySelector('#oscillator-file');
  const listeners = new AbortController();
  let oscillator = null;
  let disposed = false;
  let dirty = false;
  panel.querySelector('#oscillator-order').textContent = oscillatorServoOrder.join(', ');

  function render(state = oscillator?.getState(), reason = '') {
    if (!oscillator || !state) return;
    if (reason === 'parameters' || reason === 'connect') {
      fields.forEach((field) => { inputs[field].value = JSON.stringify(state.parameters[field]); });
      dirty = false;
    }
    const labels = { stopped: '已停止', playing: '播放中', paused: '已暂停' };
    status.value = `${Math.round(state.time)}ms · ${labels[state.status]} · ${state.speed}×`;
    play.disabled = state.status === 'playing' || dirty;
    pause.disabled = state.status !== 'playing';
    save.disabled = dirty;
    speed.value = String(state.speed);
  }
  function action(fn) {
    if (!oscillator) return;
    try { fn(); } catch (error) { message.textContent = error.message; }
  }
  function listen(element, event, fn) { element.addEventListener(event, fn, { signal: listeners.signal }); }
  for (const field of fields) listen(inputs[field], 'input', () => {
    if (!oscillator) return;
    oscillator.pause();
    dirty = true;
    message.textContent = '参数已修改，点击“应用并播放”生效。';
    render();
  });
  listen(apply, 'click', () => action(() => {
    const parameters = Object.fromEntries(fields.map((field) => {
      try { return [field, JSON.parse(inputs[field].value)]; }
      catch { throw new Error(`${field} 不是有效的 JSON 数组，请使用英文逗号`); }
    }));
    oscillator.setParameters(parameters);
    oscillator.play();
    message.textContent = '已应用自定义参数，从相位起点开始播放。';
  }));
  listen(play, 'click', () => action(() => oscillator.play()));
  listen(pause, 'click', () => action(() => oscillator.pause()));
  listen(stop, 'click', () => action(() => oscillator.stop()));
  listen(speed, 'change', () => action(() => oscillator.setSpeed(Number(speed.value))));
  listen(save, 'click', () => action(() => {
    const url = URL.createObjectURL(new Blob([oscillator.exportJSON()], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'hexapod-oscillator.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    message.textContent = '已保存逻辑角度参数，使用“载入参数”可恢复。';
  }));
  listen(load, 'click', () => { if (oscillator) file.click(); });
  listen(file, 'change', async () => {
    const selected = file.files[0];
    if (!selected || !oscillator) return;
    oscillator.pause();
    try {
      const json = await selected.text();
      if (disposed) return;
      oscillator.importJSON(json);
      message.textContent = '参数已载入为逻辑角度（旧版自动转换），点击“播放”开始。';
    } catch (error) {
      if (!disposed) message.textContent = `载入失败：${error.message}。原参数已保留。`;
    } finally { file.value = ''; }
  });
  listen(document, 'visibilitychange', () => { if (document.hidden) oscillator?.pause(); });
  function fail() {
    panel.querySelectorAll('input, textarea, button, select').forEach((control) => { control.disabled = true; });
    message.textContent = '机器人加载后可使用振荡器。';
  }
  fail();
  return {
    connect(nextOscillator) {
      oscillator = nextOscillator;
      panel.querySelectorAll('input, textarea, button, select').forEach((control) => { control.disabled = false; });
      message.textContent = '选择上方动作或编辑四个数组。';
      render(oscillator.getState(), 'connect');
    },
    startPreset(id) {
      if (!oscillator) return;
      const parameters = oscillatorGaits[id];
      if (!parameters) throw new Error(`未知振荡器步态：${id}`);
      oscillator.setParameters(parameters, id);
      oscillator.setMetadata(gaitOptions.find((option) => option.id === id)?.label ?? '自定义步态动作', '');
      oscillator.play();
      message.textContent = '已载入动作参数；可暂停后编辑数组。';
    },
    render, fail,
    dispose() { disposed = true; listeners.abort(); oscillator?.pause(); oscillator = null; },
  };
}
