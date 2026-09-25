// 时间轴 UI：记录、预览和播放操作，插值由 timeline.js 统一完成。
function escapeHTML(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function highlightJSON(json) {
  const tokenPattern = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;
  let result = '';
  let cursor = 0;
  for (const match of json.matchAll(tokenPattern)) {
    result += escapeHTML(json.slice(cursor, match.index));
    const token = match[0];
    const className = match[2] ? 'json-key' : match[1] ? 'json-string' : match[3] ? 'json-number' : 'json-literal';
    result += `<span class="${className}">${escapeHTML(token)}</span>`;
    cursor = match.index + token.length;
  }
  return result + escapeHTML(json.slice(cursor));
}

export function createTimelinePanel() {
  const panel = document.querySelector('#timeline-panel');
  const draftTime = panel.querySelector('#keyframe-time');
  const draftName = panel.querySelector('#keyframe-name');
  const add = panel.querySelector('#add-keyframe');
  const remove = panel.querySelector('#remove-keyframe');
  const play = panel.querySelector('#timeline-play');
  const pause = panel.querySelector('#timeline-pause');
  const stop = panel.querySelector('#timeline-stop');
  const loop = panel.querySelector('#timeline-loop');
  const speed = panel.querySelector('#timeline-speed');
  const scrub = panel.querySelector('#timeline-scrub');
  const markers = panel.querySelector('#timeline-markers');
  const cursor = panel.querySelector('#timeline-cursor');
  const ticks = panel.querySelector('#timeline-ticks');
  const readout = panel.querySelector('#timeline-readout');
  const message = panel.querySelector('#timeline-message');
  const save = document.querySelector('#save-motion');
  const load = document.querySelector('#load-motion');
  const file = document.querySelector('#motion-file');
  const sampleOpen = document.querySelector('#motion-sample-open');
  const samplePanel = document.querySelector('#motion-sample-panel');
  const sampleCode = document.querySelector('#motion-sample-code');
  const sampleStatus = document.querySelector('#motion-sample-status');
  const sampleCopy = document.querySelector('#motion-sample-copy');
  const sampleClose = document.querySelector('#motion-sample-close');
  const descriptionInput = document.querySelector('#motion-description');
  const sampleHandle = document.querySelector('#motion-sample-drag-handle');
  const loadedMotionPlay = document.querySelector('#loaded-motion-play');
  const removeLoadedMotion = document.querySelector('#remove-loaded-motion');
  const listeners = new AbortController();
  let timeline = null;
  let markerSignature = '';
  let disposed = false;
  let loadedAction = null;
  let sampleJSON = '';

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
    const { time, duration, keyframes, status } = state;
    const displayEnd = Math.max(1500, Math.ceil(duration / 500) * 500);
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
      for (let i = 0; i <= 3; i++) {
        const tick = document.createElement('span');
        tick.textContent = `${Math.round(displayEnd * i / 3)}ms`;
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
    const labels = { stopped: '已停止', paused: '已暂停', playing: '播放中', finished: '已结束' };
    readout.value = `${Math.round(time)} / ${duration}ms · ${labels[status]}`;
    play.disabled = keyframes.length < 2 || status === 'playing';
    pause.disabled = status !== 'playing';
    stop.disabled = keyframes.length === 0;
    save.disabled = keyframes.length === 0;
    loop.checked = state.loop;
    speed.value = String(state.speed);
    let at = null;
    try { at = validDraftTime(); } catch { /* 输入过程中允许暂时留空。 */ }
    const exists = keyframes.some((frame) => frame.time === at);
    add.textContent = exists ? '更新关键帧' : '添加关键帧';
    add.disabled = at === null;
    remove.disabled = !exists;
  }
  function action(fn) {
    if (!timeline) return;
    try { fn(); }
    catch (error) { message.textContent = error.message; }
  }
  function listen(element, event, fn) {
    element.addEventListener(event, fn, { signal: listeners.signal });
  }
  listen(draftTime, 'input', () => render());
  listen(descriptionInput, 'input', () => action(() => timeline.setDescription(descriptionInput.value)));
  listen(add, 'click', () => action(() => {
    const at = validDraftTime();
    timeline.addKeyframe(at, undefined, draftName.value);
    message.textContent = `已保存 ${at}ms 的完整姿态。下一帧可继续调整。`;
    draftTime.value = String(at + 500);
    draftName.value = '';
    render();
  }));
  listen(remove, 'click', () => action(() => {
    const at = validDraftTime();
    timeline.removeKeyframe(at);
    message.textContent = `已删除 ${at}ms 关键帧。`;
  }));
  listen(markers, 'click', (event) => action(() => {
    const button = event.target.closest('button[data-time]');
    if (!button) return;
    draftTime.value = button.dataset.time;
    draftName.value = timeline.getState().keyframes.find((frame) => frame.time === Number(button.dataset.time))?.name ?? '';
    timeline.seek(Number(button.dataset.time));
    message.textContent = '已预览此帧。调整姿态后点击“更新关键帧”保存修改。';
  }));
  listen(scrub, 'input', () => action(() => {
    timeline.seek(Number(scrub.value));
    draftTime.value = String(Math.round(timeline.getState().time));
    render();
  }));
  listen(play, 'click', () => action(() => {
    if (timeline.play()) message.textContent = '帧间线性插值播放；手动调整姿态会暂停。';
  }));
  listen(pause, 'click', () => action(() => timeline.pause()));
  listen(stop, 'click', () => action(() => {
    timeline.stop();
    message.textContent = '已回到起点姿态。';
  }));
  listen(loop, 'change', () => action(() => timeline.setLoop(loop.checked)));
  listen(speed, 'change', () => action(() => timeline.setSpeed(Number(speed.value))));
  listen(save, 'click', () => action(() => {
    const url = URL.createObjectURL(new Blob([timeline.exportJSON()], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'hexapod-motion.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    message.textContent = '已导出动作 JSON。刷新页面前请保存动作。';
  }));
  listen(load, 'click', () => { if (timeline) file.click(); });
  listen(loadedMotionPlay, 'click', () => action(() => {
    if (!loadedAction) return;
    timeline.importJSON(JSON.stringify(loadedAction));
    if (!timeline.play()) timeline.seek(0);
  }));
  listen(removeLoadedMotion, 'click', () => {
    if (loadedAction && timeline) {
      const currentAction = JSON.parse(timeline.exportJSON());
      const sameAction = JSON.stringify(currentAction) === JSON.stringify(loadedAction);
      if (sameAction) timeline.replaceAction({ keyframes: [], name: '未命名动作' });
    }
    loadedAction = null;
    loadedMotionPlay.textContent = '未载入动作';
    loadedMotionPlay.disabled = true;
    loadedMotionPlay.removeAttribute('title');
    removeLoadedMotion.disabled = true;
    message.textContent = '已移除载入动作。';
  });
  listen(sampleOpen, 'click', () => {
    if (!timeline) return;
    sampleStatus.textContent = '';
    samplePanel.hidden = false;
    refreshSample();
    samplePanel.focus({ preventScroll: true });
  });
  listen(sampleClose, 'click', () => { samplePanel.hidden = true; });
  listen(sampleCopy, 'click', async () => {
    const json = sampleCode.textContent;
    try {
      await navigator.clipboard.writeText(json);
      sampleStatus.textContent = '已复制JSON内容';
    } catch {
      const temporary = document.createElement('textarea');
      temporary.value = json;
      temporary.style.position = 'fixed';
      temporary.style.opacity = '0';
      document.body.append(temporary);
      temporary.select();
      const copied = document.execCommand('copy');
      temporary.remove();
      sampleStatus.textContent = copied ? '已复制JSON内容' : '复制失败，请选择代码后手动复制。';
    }
  });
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
    try {
      const json = await selected.text();
      if (disposed) return;
      const source = JSON.parse(json);
      if (!Array.isArray(source.keyframes) || source.keyframes.length === 0) {
        throw new Error('动作文件没有可播放的关键帧');
      }
      timeline.importJSON(json);
      const imported = JSON.parse(timeline.exportJSON());
      loadedAction = imported;
      descriptionInput.value = imported.description ?? '';
      loadedMotionPlay.textContent = imported.name;
      loadedMotionPlay.disabled = false;
      loadedMotionPlay.title = `播放已载入动作：${imported.name}`;
      removeLoadedMotion.disabled = false;
      draftTime.value = String(timeline.getState().duration + 500);
      render();
      message.textContent = `已载入 ${timeline.getState().keyframes.length} 个关键帧。`;
    } catch (error) {
      if (!disposed) message.textContent = `载入失败：${error.message}。原动作已保留。`;
    } finally { file.value = ''; }
  });
  // 后台标签页暂停，避免返回时因大时间增量跳过整段动作。
  listen(document, 'visibilitychange', () => { if (document.hidden) timeline?.pause(); });

  function fail(text) {
    panel.querySelectorAll('button, input, select').forEach((control) => { control.disabled = true; });
    [save, load, sampleOpen].forEach((control) => { control.disabled = true; });
    loadedMotionPlay.disabled = true;
    removeLoadedMotion.disabled = true;
    message.textContent = text;
  }
  fail('正在加载机器人…');
  return {
    connect(nextTimeline) {
      timeline = nextTimeline;
      panel.querySelectorAll('button, input, select').forEach((control) => { control.disabled = false; });
      load.disabled = false;
      sampleOpen.disabled = false;
      loadedMotionPlay.disabled = !loadedAction;
      removeLoadedMotion.disabled = !loadedAction;
      message.textContent = '先调整姿态，再添加关键帧。至少两帧可播放；保存动作可导出 JSON。';
      descriptionInput.value = timeline.getState().description;
      render();
    },
    render, refreshSample, fail,
    dispose() {
      disposed = true;
      listeners.abort();
      timeline?.pause();
      timeline = null;
    },
  };
}
