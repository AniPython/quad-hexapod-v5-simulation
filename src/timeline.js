import { robotConfig } from './robotConfig.js';

// 时间单位为毫秒，角度单位为 degree。此模块不依赖 DOM 或 Three.js。
export function validateKeyframes(input, config = robotConfig) {
  if (!Array.isArray(input)) throw new Error('关键帧必须是数组');
  const names = Object.keys(config);
  const times = new Set();
  const frames = input.map((frame) => {
    if (!frame || !Number.isSafeInteger(frame.time) || frame.time < 0) {
      throw new Error('关键帧时间必须是非负整数毫秒');
    }
    if (times.has(frame.time)) throw new Error(`关键帧时间重复：${frame.time}ms`);
    times.add(frame.time);
    const servos = frame.servos;
    if (!servos || typeof servos !== 'object' || Array.isArray(servos)
      || Object.keys(servos).length !== names.length
      || Object.keys(servos).some((name) => !Object.hasOwn(config, name))) {
      throw new Error('每个关键帧必须包含完整的 12 个舵机角度');
    }
    for (const name of names) {
      const angle = servos[name];
      if (typeof angle !== 'number' || !Number.isFinite(angle)
        || angle < config[name].min || angle > config[name].max) {
        throw new Error(`${frame.time}ms 的 ${name} 角度无效`);
      }
    }
    return { time: frame.time, servos: Object.fromEntries(names.map((name) => [name, servos[name]])) };
  });
  return frames.sort((a, b) => a.time - b.time);
}

// frames 为已校验、按时间排序的数据；首帧之前保持首帧，末帧之后保持末帧。
export function sampleKeyframes(frames, time) {
  if (!frames.length) return null;
  if (time <= frames[0].time) return { ...frames[0].servos };
  const rightIndex = frames.findIndex((frame) => frame.time > time);
  if (rightIndex === -1) return { ...frames.at(-1).servos };
  const left = frames[rightIndex - 1];
  const right = frames[rightIndex];
  const t = (time - left.time) / (right.time - left.time);
  // 第一版仅线性插值：起始角度 + 角度差 × 时间比例。
  return Object.fromEntries(Object.keys(left.servos).map((name) => [
    name, left.servos[name] + (right.servos[name] - left.servos[name]) * t,
  ]));
}

export function createTimeline(controller, { onChange = () => {}, onPose = () => {} } = {}) {
  let keyframes = [];
  let time = 0;
  let status = 'stopped';
  let loop = false;
  let speed = 1;
  const duration = () => keyframes.at(-1)?.time ?? 0;

  function getState() {
    return { time, duration: duration(), status, loop, speed,
      keyframes: keyframes.map((frame) => ({ time: frame.time, servos: { ...frame.servos } })),
    };
  }
  function emit(reason) { onChange(getState(), reason); }
  function applyCurrentPose() {
    const servos = sampleKeyframes(keyframes, time);
    if (servos) onPose(controller.applyPose(servos));
  }
  function pause() {
    if (status !== 'playing') return;
    status = 'paused';
    emit('pause');
  }
  function addKeyframe(at, servos = controller.getServoAngles()) {
    const frame = validateKeyframes([{ time: at, servos }])[0];
    // 深拷贝快照；之后拖动滑块不会改变已经记录的关键帧。
    keyframes = [...keyframes.filter((item) => item.time !== at), frame].sort((a, b) => a.time - b.time);
    time = at;
    status = 'paused';
    applyCurrentPose();
    emit('frames');
  }
  function removeKeyframe(at) {
    keyframes = keyframes.filter((frame) => frame.time !== at);
    time = Math.min(time, duration());
    status = keyframes.length ? 'paused' : 'stopped';
    applyCurrentPose();
    emit('frames');
  }
  function replaceKeyframes(frames) {
    const validated = validateKeyframes(frames);
    // 全部校验通过后才替换，载入坏文件不会丢失已有动作。
    keyframes = validated;
    time = 0;
    status = 'stopped';
    applyCurrentPose();
    emit('frames');
  }
  function seek(at) {
    if (typeof at !== 'number' || !Number.isFinite(at)) throw new Error('预览时间必须是有限数字');
    time = Math.max(0, Math.min(at, duration()));
    status = keyframes.length ? 'paused' : 'stopped';
    applyCurrentPose();
    emit('seek');
  }
  function play() {
    if (keyframes.length < 2 || duration() === 0) return false;
    if (status === 'playing') return true;
    if (time >= duration()) time = 0;
    status = 'playing';
    applyCurrentPose();
    emit('play');
    return true;
  }
  function stop() {
    status = 'stopped';
    time = 0;
    applyCurrentPose();
    emit('stop');
  }
  function setLoop(value) {
    if (typeof value !== 'boolean') throw new Error('循环设置必须是布尔值');
    loop = value;
    emit('settings');
  }
  function setSpeed(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.25 || value > 4) {
      throw new Error('播放速度需在 0.25～4 倍之间');
    }
    speed = value;
    emit('settings');
  }
  function tick(deltaMs) {
    if (typeof deltaMs !== 'number' || !Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new Error('播放时间增量必须是非负毫秒数');
    }
    if (status !== 'playing' || deltaMs === 0) return;
    const next = time + deltaMs * speed;
    if (loop) time = next % duration();
    else {
      time = Math.min(next, duration());
      if (time === duration()) status = 'finished';
    }
    applyCurrentPose();
    emit('tick');
  }
  function exportJSON() {
    return JSON.stringify({ version: 1, keyframes: getState().keyframes }, null, 2);
  }
  function importJSON(json) {
    const data = JSON.parse(json);
    if (!data || data.version !== 1) throw new Error('动作文件版本无效，需要 version: 1');
    replaceKeyframes(data.keyframes);
  }
  return { getState, addKeyframe, removeKeyframe, replaceKeyframes, seek, play, pause, stop, setLoop, setSpeed, tick, exportJSON, importJSON };
}
