import { activeRobot, servoCount, validateMotionRobot } from './robotProfile.js';
import { robotConfig } from './robotConfig.js';
import { oscillatorGaits, oscillatorServoOrder } from './oscillatorGaits.js';
import { angleSpace, legacyOscillatorsToLogical } from './angleConvention.js';
import { modelCalibration, previousModelOscillatorsToCurrent } from './modelCalibration.js';

const fields = ['period', 'amplitude', 'offset', 'phase'];
// 没有名称的旧四数组文件沿用历史的先左后右排列；当前格式使用固定界面顺序。
const legacyServoOrder = ['LFU', 'LFD', 'LMU', 'LMD', 'LBU', 'LBD', 'RFU', 'RFD', 'RMU', 'RMD', 'RBU', 'RBD'];

function readOrderedParameters(data, defaultOrder) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return validateOscillatorParameters(data);
  const order = data.servoOrder === undefined ? defaultOrder : data.servoOrder;
  if (!Array.isArray(order) || order.length !== oscillatorServoOrder.length
    || new Set(order).size !== oscillatorServoOrder.length
    || order.some((name) => !oscillatorServoOrder.includes(name))) {
    throw new Error(`servoOrder 必须包含完整且不重复的 ${servoCount} 个舵机名称`);
  }
  const indices = oscillatorServoOrder.map((name) => order.indexOf(name));
  return validateOscillatorParameters(Object.fromEntries(fields.map((field) => [field,
    Array.isArray(data[field]) && data[field].length === oscillatorServoOrder.length
      ? indices.map((index) => data[field][index]) : data[field],
  ])));
}

export function validateOscillatorParameters(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('振荡器参数必须是包含四个数组的对象');
  const result = {};
  for (const field of fields) {
    if (!Array.isArray(input[field]) || input[field].length !== servoCount) {
      throw new Error(`${field} 必须是 ${servoCount} 位数组`);
    }
    result[field] = Array.from(input[field], (value, index) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`${field}[${index}]（${oscillatorServoOrder[index]}）必须是有限数字`);
      }
      return value;
    });
  }
  oscillatorServoOrder.forEach((name, i) => {
    if (result.period[i] <= 0) throw new Error(`period[${i}]（${name}）必须大于 0ms`);
    const center = 90 + result.offset[i];
    const amplitude = Math.abs(result.amplitude[i]);
    // 拒绝会越界的整组参数，避免削顶把正弦波悄悄改变为其他波形。
    if (center - amplitude < robotConfig[name].min || center + amplitude > robotConfig[name].max) {
      throw new Error(`${name} 的 90 + offset ± |amplitude| 必须在 ${robotConfig[name].min}～${robotConfig[name].max}° 内`);
    }
  });
  return result;
}

function evaluate(parameters, time) {
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) throw new Error('振荡器时间必须是非负有限毫秒数');
  return Object.fromEntries(oscillatorServoOrder.map((name, i) => {
    // 所有舵机共用绝对播放时间，各自取模，不能用某一个周期重置公共时钟。
    const cycle = (time % parameters.period[i]) / parameters.period[i];
    const phase = (parameters.phase[i] % 360) * Math.PI / 180;
    const angle = 90 + parameters.offset[i] + parameters.amplitude[i] * Math.sin(2 * Math.PI * cycle + phase);
    // 波形范围已校验，此处仅消除浮点舍入导致的极小越界。
    return [name, Math.max(robotConfig[name].min, Math.min(robotConfig[name].max, angle))];
  }));
}

export function sampleOscillators(parameters, time) {
  return evaluate(validateOscillatorParameters(parameters), time);
}

// 独立于 UI、关键帧和 Three.js 的振荡器播放器，不创建自己的计时器。
export function createOscillator(controller, {
  onBeforeApply = () => {}, onPose = () => {}, onChange = () => {},
} = {}) {
  let parameters = validateOscillatorParameters(oscillatorGaits.forward);
  let eyeLook = '';
  let preset = 'forward';
  let time = 0;
  let speed = 1;
  let loop = true;
  let name = '自定义步态动作';
  let description = '';
  let steps = 3;
  let status = 'stopped';
  function getState() {
    return { time, speed, loop, eyeLook, name, description, steps, status, preset, parameters: Object.fromEntries(fields.map((field) => [field, [...parameters[field]]])) };
  }
  function emit(reason) { onChange(getState(), reason); }
  function apply() {
    onBeforeApply();
    onPose(controller.applyPose(evaluate(parameters, time)));
  }
  function setParameters(input, presetId = null) {
    const validated = validateOscillatorParameters(input);
    // 校验成功后整体替换；不让错误参数改变正在播放的旧动作。
    parameters = validated;
    preset = presetId;
    if (presetId) eyeLook = ({ turnLeft: 'left', strafeLeft: 'left', turnRight: 'right', strafeRight: 'right' })[presetId] ?? '';
    time = 0;
    status = 'stopped';
    apply();
    emit('parameters');
  }
  function setEyeLook(value) {
    if (!['', 'left', 'right', 'center'].includes(value)) throw new Error('OLED 视线无效');
    eyeLook = value;
    emit('metadata');
  }
  function setMetadata(nextName, nextDescription) {
    if (typeof nextName !== 'string' || !nextName.trim() || nextName.length > 120) throw new Error('动作名称需为 1～120 个字符');
    if (typeof nextDescription !== 'string' || nextDescription.length > 500) throw new Error('动作说明最多 500 个字符');
    name = nextName.trim();
    description = nextDescription;
    emit('metadata');
  }
  function setSteps(value) {
    if (!Number.isSafeInteger(value) || value < 1 || !Number.isFinite(Math.max(...parameters.period) * value)) {
      throw new Error('步数必须是大于 0 的整数');
    }
    steps = value;
    emit('metadata');
  }
  function seek(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('预览时间必须是非负有限数字');
    time = value;
    if (status === 'playing') status = 'paused';
    apply();
    emit('seek');
  }
  function setLoop(value) { loop = Boolean(value); emit('settings'); }
  function play() {
    if (status === 'playing') return;
    if (!loop && time >= Math.max(...parameters.period) * steps) time = 0;
    status = 'playing';
    apply();
    emit('play');
  }
  function pause() {
    if (status !== 'playing') return;
    status = 'paused';
    emit('pause');
  }
  function stop() {
    status = 'stopped';
    time = 0;
    apply();
    emit('stop');
  }
  function setSpeed(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.25 || value > 4) {
      throw new Error('播放速度需在 0.25～4 倍之间');
    }
    speed = value;
    emit('settings');
  }
  function tick(deltaMs) {
    if (typeof deltaMs !== 'number' || !Number.isFinite(deltaMs) || deltaMs < 0) throw new Error('播放时间增量必须是非负有限毫秒数');
    if (status !== 'playing' || deltaMs === 0) return;
    const next = time + deltaMs * speed;
    if (!Number.isFinite(next)) throw new Error('振荡器播放时间超出有效范围');
    const duration = Math.max(...parameters.period) * steps;
    time = loop ? next : Math.min(next, duration);
    if (!loop && time >= duration) status = 'stopped';
    apply();
    emit('tick');
  }
  function exportJSON() { return JSON.stringify({ type: 'oscillator', robot: activeRobot.id, name, description, steps, ...(eyeLook ? { eyeLook } : {}), ...getState().parameters }, null, 2); }
  function importJSON(json) {
    const data = JSON.parse(json);
    validateMotionRobot(data);
    if (data && Object.hasOwn(data, 'type') && data.type !== 'oscillator') {
      throw new Error('步态文件 type 必须是 "oscillator"');
    }
    const tagged = ['version', 'angleSpace', 'modelCalibration'].some((field) => Object.hasOwn(data, field));
    const currentBare = !tagged && Object.hasOwn(data, 'name');
    const validated = readOrderedParameters(data, currentBare ? oscillatorServoOrder : legacyServoOrder);
    if (tagged && (![2, 3].includes(data.version) || data.angleSpace !== angleSpace
      || (data.version === 3 && data.modelCalibration !== modelCalibration))) {
      throw new Error('振荡器文件版本或角度约定无效');
    }
    if (!tagged && !currentBare && Object.hasOwn(data, 'description')) throw new Error('步态文件缺少动作名称');
    const legacy = !tagged && !currentBare;
    const logical = legacy ? legacyOscillatorsToLogical(validated, oscillatorServoOrder) : validated;
    const current = currentBare || data.version === 3 ? logical : previousModelOscillatorsToCurrent(logical, oscillatorServoOrder);
    if (!currentBare && data.version !== 3) {
      try { validateOscillatorParameters(current); }
      catch (error) { throw new Error(`旧振荡器换算到新版趴下零位后超出范围，请调整 offset：${error.message}`); }
    }
    if (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 120)) throw new Error('动作名称无效');
    if (data.description !== undefined && (typeof data.description !== 'string' || data.description.length > 500)) throw new Error('动作说明无效');
    const nextSteps = data.steps === undefined ? 3 : data.steps;
    if (!Number.isSafeInteger(nextSteps) || nextSteps < 1 || !Number.isFinite(Math.max(...current.period) * nextSteps)) {
      throw new Error('步数必须是大于 0 的整数');
    }
    const look = data.eyeLook ?? '';
    if (!['', 'left', 'right', 'center'].includes(look)) throw new Error('OLED 视线无效');
    eyeLook = look;
    setParameters(current);
    setMetadata(data.name ?? '自定义步态动作', data.description ?? '');
    setSteps(nextSteps);
  }
  return { getState, setEyeLook, setParameters, setMetadata, setSteps, seek, setLoop, play, pause, stop, setSpeed, tick, exportJSON, importJSON };
}
