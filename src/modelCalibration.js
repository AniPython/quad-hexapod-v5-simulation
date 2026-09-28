// 此标识同时写入动作文件，避免同一组角度被误用到不同的模型装配零位。
export const modelCalibration = 'hexapod-crouched-90-v1';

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

// 脚垫中心在新版 STEP_Root 空间中的位置（米），随下肢刚体运动。
// 趴下装配的最低点可能在膝部，不能继续用“初始最低顶点”寻找脚端。
// export const footPadCenters = Object.freeze({
//   LF: [-0.10083393107, 0.12922246120, -0.00750915573],
//   LM: [-0.13822020088, 0.01735215879, -0.00713334586],
//   LB: [-0.09610538694, -0.09285533005, -0.00771537700],
//   RF: [0.11455729556, 0.12930995734, -0.00601696831],
//   RM: [0.15210017923, 0.01743735127, -0.00704336200],
//   RB: [0.10934839607, -0.09288860603, -0.00868429546],
// });

export const footPadCenters = Object.freeze({
  LF: [-0.10, 0.13, -0.007],
  LM: [-0.14, 0.017, -0.007],
  LB: [-0.1, -0.09, -0.007],
  RF: [0.1138105,  0.130, -0.007],
  RM: [0.1538105,  0.017, -0.007],
  RB: [0.1138105, -0.090, -0.007],
});
