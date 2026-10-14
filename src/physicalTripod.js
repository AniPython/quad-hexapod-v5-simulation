import { activeRobot } from './robotProfile.js';
import { createTripodGait } from './gaits.js';
import { poses } from './poses.js';

// 在 12 个有重力、摩擦和电机限制的关节上试跑后得到的直行左右补偿。
// 保留原七帧、抬腿次序和全部舵机角度单位，身体位移不再由 rootMotion 强制执行。
export const physicalTripodCompensation = Object.freeze({ forwardRightSwing: 1.2, backwardRightSwing: 0.9 });

export function createPhysicalTripodGait(id) {
  const action = createTripodGait(id);
  const factor = activeRobot.id === 'quad' ? 1 : id === 'forward' ? physicalTripodCompensation.forwardRightSwing
    : id === 'backward' ? physicalTripodCompensation.backwardRightSwing : 1;
  for (const frame of action.keyframes) {
    for (const { name: leg } of activeRobot.legAssemblies.filter(leg => leg.name.startsWith('R'))) {
      const center = poses.stand[`${leg}U`];
      frame.servos[`${leg}U`] = center + (frame.servos[`${leg}U`] - center) * factor;
    }
  }
  return action;
}
