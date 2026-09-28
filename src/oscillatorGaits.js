import { previousModelOscillatorsToCurrent } from './modelCalibration.js';

// 四个数组必须始终使用此顺序，与 UI 中左右交错的分组显示顺序无关。
export const oscillatorServoOrder = Object.freeze([
  'LFU', 'LFD', 'LMU', 'LMD', 'LBU', 'LBD',
  'RFU', 'RFD', 'RMU', 'RMD', 'RBU', 'RBD',
]);

// period：毫秒；amplitude、offset、phase：度。
// 逻辑角度 = 90 + offset + amplitude * sin(2π * time / period + phase * π / 180)。
// offset 是相对 90° 的波形中心偏移，不是 robotConfig.offset 的模型零位补偿。
// A 组 LF/RM/LB 与 B 组 RF/LM/RB 相差半周期；上下关节相差四分之一周期。
// 这是纯正弦原地预览，不保证任意相位都有三足真实接地。
export const oscillatorGaits = Object.freeze(Object.fromEntries(Object.entries({
  forward: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [0, -45, 0, -45, 0, -45, 0, -45, 0, -45, 0, -45],
    phase: [0, 90, 180, 270, 0, 90, 180, 270, 0, 90, 180, 270],
  },
  backward: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [0, -45, 0, -45, 0, -45, 0, -45, 0, -45, 0, -45],
    phase: [180, 90, 0, 270, 180, 90, 0, 270, 180, 90, 0, 270],
  },
  turnLeft: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [0, -45, 0, -45, 0, -45, 0, -45, 0, -45, 0, -45],
    phase: [180, 90, 0, 270, 180, 90, 180, 270, 0, 90, 180, 270],
  },
  turnRight: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [0, -45, 0, -45, 0, -45, 0, -45, 0, -45, 0, -45],
    phase: [0, 90, 180, 270, 0, 90, 0, 270, 180, 90, 0, 270],
  },
  // 侧行使用与关键帧模式相同的上关节中心；反向仅改变摆腿相位，保留抬腿节奏。
  strafeLeft: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [12, 17.5, 12, 17.5, 12, 17.5, 12, 17.5, 12, 17.5, 12, 17.5],
    offset: [48, 42.5, -74, 42.5, -41, 37.5, 49, 47.5, -74, 42.5, -39, 32.5],
    phase: [180, 90, 180, 270, 0, 90, 180, 270, 180, 90, 0, 270],
  },
  strafeRight: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [12, 17.5, 12, 17.5, 12, 17.5, 12, 17.5, 12, 17.5, 12, 17.5],
    offset: [48, 42.5, -74, 42.5, -41, 37.5, 49, 47.5, -74, 42.5, -39, 32.5],
    phase: [0, 90, 0, 270, 180, 90, 0, 270, 0, 90, 180, 270],
  },
}).map(([id, parameters]) => [id, Object.freeze(Object.fromEntries(
  // 内置动作保留原波形，中心偏移按新版趴下零位换算；对外四数组仍全部使用 degree/ms。
  Object.entries(previousModelOscillatorsToCurrent(parameters, oscillatorServoOrder)).map(([key, values]) => [key, Object.freeze(values)]),
))])));
