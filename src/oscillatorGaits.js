import { previousModelOscillatorsToCurrent } from './modelCalibration.js';

// 四个数组与 UI 的三行四列顺序一致：每行依次为左下、左上、右上、右下。
export const oscillatorServoOrder = Object.freeze([
  'LFD', 'LFU', 'RFU', 'RFD',
  'LMD', 'LMU', 'RMU', 'RMD',
  'LBD', 'LBU', 'RBU', 'RBD',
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
    offset: [-45, 0, 0, -45, -45, 0, 0, -45, -45, 0, 0, -45],
    phase: [90, 0, 180, 270, 270, 180, 0, 90, 90, 0, 180, 270],
    // phase: [180, 90, 90, 180,0, 270, 270, 0, 180, 90, 90, 180],
  },
  backward: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [-45, 0, 0, -45, -45, 0, 0, -45, -45, 0, 0, -45],
    phase: [90, 180, 0, 270, 270, 0, 180, 90, 90, 180, 0, 270],
  },
  turnLeft: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [-45, 0, 0, -45, -45, 0, 0, -45, -45, 0, 0, -45],
    phase: [90, 180, 180, 270, 270, 0, 0, 90, 90, 180, 180, 270],
  },
  turnRight: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [-45, 0, 0, -45, -45, 0, 0, -45, -45, 0, 0, -45],
    phase: [90, 0, 0, 270, 270, 180, 180, 90, 90, 0, 0, 270],
  },
  // 侧行使用与关键帧模式相同的上关节中心；反向仅改变摆腿相位，保留抬腿节奏。
  strafeLeft: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [17.5, 12, 12, 17.5, 17.5, 12, 12, 17.5, 17.5, 12, 12, 17.5],
    offset: [42.5, 48, 49, 47.5, 42.5, -74, -74, 42.5, 37.5, -41, -39, 32.5],
    phase: [90, 180, 180, 270, 270, 180, 180, 90, 90, 0, 0, 270],
  },
  strafeRight: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [17.5, 12, 12, 17.5, 17.5, 12, 12, 17.5, 17.5, 12, 12, 17.5],
    offset: [42.5, 48, 49, 47.5, 42.5, -74, -74, 42.5, 37.5, -41, -39, 32.5],
    phase: [90, 0, 0, 270, 270, 0, 0, 90, 90, 180, 180, 270],
  },
}).map(([id, parameters]) => [id, Object.freeze(Object.fromEntries(
  // 内置动作保留原波形，中心偏移按新版趴下零位换算；对外四数组仍全部使用 degree/ms。
  Object.entries(previousModelOscillatorsToCurrent(parameters, oscillatorServoOrder)).map(([key, values]) => [key, Object.freeze(values)]),
))])));
