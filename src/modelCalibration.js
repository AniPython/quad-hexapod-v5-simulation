import { activeRobot } from './robotProfile.js';

// 此标识同时写入动作文件，避免同一组角度被误用到不同的模型装配零位。
export const modelCalibration = activeRobot.calibration;

// 新版 90° 装配相对旧版 90° 装配的逻辑角度变化，来自网格刚体配准。
// 新角度 = 旧逻辑角度 - 此变化量；不改变左右统一的操作方向。
// export const previousModelAngleShift = Object.freeze({
//   LFU: -0.944407, LFD: 78.327269,
//   LMU: 0, LMD: 82.705846,
//   LBU: 0, LBD: 72.234171,
//   RFU: 0.165971, RFD: 93.448193,
//   RMU: -0.340543, RMD: 83.126507,
//   RBU: 2.063914, RBD: 68.911186,
// });

export const previousModelAngleShift = Object.freeze({
  LFU: 0, LFD: 0,
  LMU: 0, LMD: 0,
  LBU: 0, LBD: 0,
  RFU: 0, RFD: 0,
  RMU: 0, RMD: 0,
  RBU: 0, RBD: 0,
});

export function previousModelPoseToCurrent(pose) {
  return Object.fromEntries(Object.entries(pose).map(([name, angle]) => [name, angle - previousModelAngleShift[name]]));
}

export function previousModelOscillatorsToCurrent(parameters, order) {
  return { ...parameters, offset: parameters.offset.map((value, i) => value - previousModelAngleShift[order[i]]) };
}

export const footPadCenters = activeRobot.footPadCenters;
