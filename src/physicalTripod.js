import { createTripodGait } from './gaits.js';

// 在 12 个有重力、摩擦和电机限制的关节上试跑后得到的直行左右补偿。
// 保留原七帧、抬腿次序和全部舵机角度单位，身体位移不再由 rootMotion 强制执行。
export const physicalTripodCompensation = Object.freeze({ forwardRightSwing: 1.9, backwardRightSwing: 0.6 });

export function createPhysicalTripodGait(id) {
  const action = createTripodGait(id);
  const factor = id === 'forward' ? physicalTripodCompensation.forwardRightSwing
    : id === 'backward' ? physicalTripodCompensation.backwardRightSwing : 1;
  for (const frame of action.keyframes) {
    for (const leg of ['RF', 'RM', 'RB']) {
      frame.servos[`${leg}U`] = 90 + (frame.servos[`${leg}U`] - 90) * factor;
    }
  }
  return action;
}
