import { frameMetadata, newFrameId } from './frameMetadata.js';
import { activeRobot, validateMotionRobot } from './robotProfile.js';
import { robotConfig } from './robotConfig.js';
import { angleSpace, legacyPoseToLogical } from './angleConvention.js';
import { modelCalibration, previousModelPoseToCurrent } from './modelCalibration.js';

// 时间单位为毫秒，角度单位为 degree。此模块不依赖 DOM 或 Three.js。
export function validateKeyframes(input, config = robotConfig) {
  if (!Array.isArray(input)) throw new Error('关键帧必须是数组');
  const names = Object.keys(config);
  const times = new Set();
  const ids = new Set();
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
      throw new Error(`每个关键帧必须包含完整的 ${names.length} 个舵机角度`);
    }
    for (const name of names) {
      const angle = servos[name];
      if (typeof angle !== 'number' || !Number.isFinite(angle)
        || angle < config[name].min || angle > config[name].max) {
        throw new Error(`${frame.time}ms 的 ${name} 角度无效`);
      }
    }
    if (frame.name !== undefined && typeof frame.name !== 'string') throw new Error('关键帧名称必须是文本');
    const metadata = frameMetadata(frame);
    if (metadata.editMode === 'body' && activeRobot.id !== 'quad') throw new Error('身体姿态帧仅适用于四足');
    if (ids.has(metadata.id)) throw new Error('关键帧 UUID 重复');
    ids.add(metadata.id);
    return { ...metadata, name: frame.name?.trim() ?? '', time: frame.time, servos: Object.fromEntries(names.map((name) => [name, servos[name]])) };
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

export function createTimeline(controller, { onChange = () => {}, onPose = () => {}, onRootMotion = () => {}, onBeforeApply = () => {} } = {}) {
  let keyframes = [];
  let actionId = newFrameId();
  let time = 0;
  let status = 'stopped';
  let loop = false;
  let speed = 1;
  let rootMotion = null;
  let actionName = '未命名动作';
  let description = '';
  let cycles = 0;
  const duration = () => keyframes.at(-1)?.time ?? 0;

  function getState() {
    return { id: actionId, time, duration: duration(), status, loop, speed, cycles, name: actionName, rootMotion: rootMotion ? { ...rootMotion } : null,
      description, keyframes: structuredClone(keyframes),
    };
  }
  function emit(reason) { onChange(getState(), reason); }
  function applyCurrentPose() {
    onBeforeApply();
    // 身体运动和关节采样使用同一个时间基准，暂停、倍速、拖动和重播保持一致。
    const progress = duration() > 0 ? cycles + time / duration() : 0;
    onRootMotion({
      distance: rootMotion ? rootMotion.distancePerCycle * progress : 0,
      turn: rootMotion ? rootMotion.turnPerCycle * progress : 0,
      ...(rootMotion && Object.hasOwn(rootMotion, 'lateralPerCycle')
        ? { lateral: rootMotion.lateralPerCycle * progress } : {}),
    });
    const servos = sampleKeyframes(keyframes, time);
    if (servos) onPose(controller.applyPose(servos));
  }
  function pause() {
    if (status !== 'playing') return;
    status = 'paused';
    emit('pause');
  }
  function addKeyframe(at, servos = controller.getServoAngles(), frameName = '', { preserveTime = false, metadata } = {}) {
    const existing = keyframes.find((item) => item.time === at);
    const frame = validateKeyframes([{ ...frameMetadata(metadata ?? existing), ...(frameName ? { name: frameName } : existing?.name ? { name: existing.name } : {}), time: at, servos }])[0];
    // 深拷贝快照；之后拖动滑块不会改变已经记录的关键帧。
    keyframes = [...keyframes.filter((item) => item.time !== at), frame].sort((a, b) => a.time - b.time);
    if (!preserveTime) time = at;
    cycles = 0;
    status = 'paused';
    applyCurrentPose();
    emit('frames');
  }
  function updateKeyframe(fromTime, toTime, servos = controller.getServoAngles(), frameName, { preserveTime = false, metadata } = {}) {
    const existing = keyframes.find((item) => item.time === fromTime);
    if (!existing) throw new Error(`找不到 ${fromTime}ms 的原关键帧`);
    if (toTime !== fromTime && keyframes.some((item) => item.time === toTime)) {
      throw new Error(`${toTime}ms 已存在关键帧，请选择其他目标时间`);
    }
    const frame = validateKeyframes([{
      ...frameMetadata(metadata ?? existing), id: existing.id,
      name: frameName ?? existing.name ?? '',
      time: toTime,
      servos,
    }])[0];
    keyframes = [...keyframes.filter((item) => item.time !== fromTime), frame].sort((a, b) => a.time - b.time);
    if (!preserveTime) time = toTime;
    cycles = 0;
    status = 'paused';
    applyCurrentPose();
    emit('frames');
  }
  function removeKeyframe(at) {
    keyframes = keyframes.filter((frame) => frame.time !== at);
    time = Math.min(time, duration());
    cycles = 0;
    status = keyframes.length ? 'paused' : 'stopped';
    applyCurrentPose();
    emit('frames');
  }
  function replaceAction({ id = newFrameId(), keyframes: frames, rootMotion: movement = null, name = actionName, description: actionDescription = '' }) {
    const validated = validateKeyframes(frames);
    if (typeof id !== 'string' || !id.trim()) throw new Error('动作 UUID 无效');
    if (typeof name !== 'string' || !name.trim()) throw new Error('动作名称必须是非空文本');
    if (typeof actionDescription !== 'string') throw new Error('动作说明必须是文本');
    if (movement !== null && (!movement || typeof movement !== 'object'
      || typeof movement.distancePerCycle !== 'number' || !Number.isFinite(movement.distancePerCycle)
      || typeof movement.turnPerCycle !== 'number' || !Number.isFinite(movement.turnPerCycle)
      || (Object.hasOwn(movement, 'lateralPerCycle')
        && (typeof movement.lateralPerCycle !== 'number' || !Number.isFinite(movement.lateralPerCycle))))) {
      throw new Error('身体运动参数必须是有限数字');
    }
    // 全部校验通过后才替换，载入坏文件不会丢失已有动作。
    keyframes = validated;
    actionId = id;
    actionName = name.trim();
    description = actionDescription;
    rootMotion = movement ? { distancePerCycle: movement.distancePerCycle, turnPerCycle: movement.turnPerCycle,
      ...(Object.hasOwn(movement, 'lateralPerCycle') ? { lateralPerCycle: movement.lateralPerCycle } : {}) } : null;
    time = 0;
    cycles = 0;
    status = 'stopped';
    applyCurrentPose();
    emit('frames');
  }
  function replaceKeyframes(frames) { replaceAction({ keyframes: frames }); }
  function seek(at, { allowBeyondEnd = false } = {}) {
    if (typeof at !== 'number' || !Number.isFinite(at)) throw new Error('预览时间必须是有限数字');
    time = Math.max(0, allowBeyondEnd ? at : Math.min(at, duration()));
    cycles = 0;
    status = keyframes.length ? 'paused' : 'stopped';
    applyCurrentPose();
    emit('seek');
  }
  // 编辑器可以预览尚未写入关键帧的姿态，不改变动作数据。
  function previewPose(servos) {
    const validated = validateKeyframes([{ time: 0, servos }])[0].servos;
    pause();
    onBeforeApply();
    onPose(controller.applyPose(validated));
  }
  function play() {
    if (keyframes.length < 2 || duration() === 0) return false;
    if (status === 'playing') return true;
    if (time >= duration()) { time = 0; cycles = 0; }
    status = 'playing';
    applyCurrentPose();
    emit('play');
    return true;
  }
  function stop() {
    status = 'stopped';
    time = 0;
    cycles = 0;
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
  function setDescription(value) {
    if (typeof value !== 'string') throw new Error('动作说明必须是文本');
    description = value;
    emit('metadata');
  }
  function setName(value) {
    if (typeof value !== 'string' || !value.trim()) throw new Error('动作名称不能为空');
    actionName = value.trim();
    emit('metadata');
  }
  function tick(deltaMs) {
    if (typeof deltaMs !== 'number' || !Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new Error('播放时间增量必须是非负毫秒数');
    }
    if (status !== 'playing' || deltaMs === 0) return;
    const next = time + deltaMs * speed;
    if (loop) {
      cycles += Math.floor(next / duration());
      time = next % duration();
    }
    else {
      time = Math.min(next, duration());
      if (time === duration()) status = 'finished';
    }
    applyCurrentPose();
    emit('tick');
  }
  function exportJSON() {
    return JSON.stringify({ id: actionId, type: 'keyframes', robot: activeRobot.id, name: actionName, description, keyframes: getState().keyframes,
      ...(rootMotion ? { rootMotion: { ...rootMotion } } : {}),
    }, null, 2);
  }
  function importJSON(json) {
    const data = JSON.parse(json);
    validateMotionRobot(data);
    if (data && Object.hasOwn(data, 'type') && data.type !== 'keyframes') {
      throw new Error('动作文件 type 必须是 "keyframes"');
    }
    if (!data || (data.version !== undefined && ![1, 2, 3].includes(data.version))
      || (data.version === undefined && (data.angleSpace !== undefined || data.modelCalibration !== undefined))
      || (data.version >= 2 && data.angleSpace !== angleSpace)
      || (data.version === 3 && data.modelCalibration !== modelCalibration)
      || (data.version === 1 && Object.hasOwn(data, 'angleSpace'))) throw new Error('动作文件版本或角度约定无效');
    // 先校验旧数据再迁移，避免字符串等非法角度被隐式转换为数字。
    const legacyVersion = data.version ?? 4;
    const frames = validateKeyframes(data.keyframes);
    const converted = legacyVersion >= 3 ? frames : frames.map(frame => ({ ...frame,
      servos: previousModelPoseToCurrent(legacyVersion === 1 ? legacyPoseToLogical(frame.servos) : frame.servos),
    }));
    // 新零位可能使旧动作超出 0～180°：明确拒绝，而不是限幅后悄悄改变动作。
    if (legacyVersion < 3) {
      try { validateKeyframes(converted); }
      catch (error) { throw new Error(`旧动作换算到新版趴下零位后超出范围，请调整角度：${error.message}`); }
    }
    replaceAction({ id: data.id, keyframes: converted,
    rootMotion: data.rootMotion ?? null,
    name: data.name ?? '未命名动作', description: data.description ?? '' });
  }
  return { getState, getCurrentPose: () => ({ ...controller.getServoAngles() }), previewPose, addKeyframe, updateKeyframe, removeKeyframe, replaceKeyframes, replaceAction, setName, setDescription, seek, play, pause, stop, setLoop, setSpeed, tick, exportJSON, importJSON };
}
