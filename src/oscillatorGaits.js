import { activeRobot } from './robotProfile.js';
import { createQuadOscillatorGaits } from './robots/quadGaits.js';
import { previousModelOscillatorsToCurrent } from './modelCalibration.js';

// 四个数组与 UI 的三行四列顺序一致：每行依次为左下、左上、右上、右下。
export const oscillatorServoOrder = Object.freeze([
  'LFD', 'LFU', 'RFU', 'RFD',
  'LMD', 'LMU', 'RMU', 'RMD',
  'LBD', 'LBU', 'RBU', 'RBD',
].filter(name => activeRobot.jointDefinitions.some(joint => joint.name === name)));

// period：毫秒；amplitude、offset、phase：度。
// 逻辑角度 = 90 + offset + amplitude * sin(2π * time / period + phase * π / 180)。
// offset 是相对 90° 的波形中心偏移，不是 robotConfig.offset 的模型零位补偿。
// A 组 LF/RM/LB 与 B 组 RF/LM/RB 相差半周期；上下关节相差四分之一周期。
// 这是纯正弦原地预览，不保证任意相位都有三足真实接地。
export const oscillatorGaits = Object.freeze(Object.fromEntries(Object.entries(activeRobot.id === 'quad' ? createQuadOscillatorGaits(oscillatorServoOrder) : {
  forward: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [-60, 0, 0, -60, -60, 0, 0, -60, -60, 0, 0, -60],
    phase: [90, 0, 180, 270, 270, 180, 0, 90, 90, 0, 180, 270],
  },
  backward: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [-60, 0, 0, -60, -60, 0, 0, -60, -60, 0, 0, -60],
    phase: [90, 180, 0, 270, 270, 0, 180, 90, 90, 180, 0, 270],
  },
  turnLeft: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [-60, 0, 0, -60, -60, 0, 0, -60, -60, 0, 0, -60],
    phase: [90, 180, 180, 270, 270, 0, 0, 90, 90, 180, 180, 270],
  },
  turnRight: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16],
    offset: [-60, 0, 0, -60, -60, 0, 0, -60, -60, 0, 0, -60],
    phase: [90, 0, 0, 270, 270, 180, 180, 90, 90, 0, 0, 270],
  },
  // 侧行使用与关键帧模式相同的上关节中心；反向仅改变摆腿相位，保留抬腿节奏。
  strafeLeft: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [12, 20, 20, 12, 12, 16, 16, 12, 12, 20, 20, 12],
    offset: [-60, 45, 45, -60, -60, -36, -36, -60, -60, -45, -45, -60],
    phase: [180, 270, 270, 0, 0, 270, 270, 180, 0, 270, 270, 180],
  },
  strafeRight: {
    period: [1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800],
    amplitude: [12, 20, 20, 12, 12, 16, 16, 12, 12, 20, 20, 12],
    offset: [-60, 45, 45, -60, -60, -36, -36, -60, -60, -45, -45, -60],
    phase: [180, 90, 90, 0, 0, 90, 90, 180, 0, 90, 90, 180],
  },
}).map(([id, parameters]) => [id, Object.freeze(Object.fromEntries(
  // 内置动作保留原波形，中心偏移按新版趴下零位换算；对外四数组仍全部使用 degree/ms。
  Object.entries(previousModelOscillatorsToCurrent(parameters, oscillatorServoOrder)).map(([key, values]) => [key, Object.freeze(values)]),
))])));
