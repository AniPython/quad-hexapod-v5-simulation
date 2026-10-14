import { activeRobot } from './robotProfile.js';
import { poses } from './poses.js';
import { previousModelAngleShift } from './modelCalibration.js';

// 对角三角分组：任意时刻最多只抬起一组三条腿。
export const tripodGroups = Object.freeze(activeRobot.gaitGroups ?? {
  A: Object.freeze(['LF', 'RM', 'LB']),
  B: Object.freeze(['RF', 'LM', 'RB']),
});

export const gaitOptions = Object.freeze([
  { id: 'forward', label: '前进', left: 1, right: 1, distancePerCycle: 0.03, turnPerCycle: 0 },
  { id: 'backward', label: '后退', left: -1, right: -1, distancePerCycle: -0.03, turnPerCycle: 0 },
  { id: 'turnLeft', label: '左转', left: -1, right: 1, distancePerCycle: 0, turnPerCycle: 20 },
  { id: 'turnRight', label: '右转', left: 1, right: -1, distancePerCycle: 0, turnPerCycle: -20 },
  { id: 'strafeLeft', label: '左平移', lateralPerCycle: -0.02, distancePerCycle: 0, turnPerCycle: 0 },
  { id: 'strafeRight', label: '右平移', lateralPerCycle: 0.02, distancePerCycle: 0, turnPerCycle: 0 },
].map(Object.freeze));

// 侧行时将摆腿弧线转向左右；中腿受 0～180° 行程限制，保留少量前后分量。
// direction 表示增大上关节角度时足部在世界 X 轴上的方向。
export const crabLegs = Object.freeze(activeRobot.crabLegs ?? {
  LF: { center: 138, direction: 1 }, LM: { center: 54, direction: -1 },
  LB: { center: 49, direction: -1 }, RF: { center: 139, direction: -1 },
  RM: { center: 54, direction: 1 }, RB: { center: 51, direction: 1 },
});

// 每周期 1800ms：抬腿 150ms、摆腿 600ms、落腿 150ms，再交换三角组。
// swing=-1 表示该组三足位于摆动起点，+1 为终点；落地后沿相反方向支撑划步。
const phases = [
  { time: 0, a: -1, b: 1, lift: null },
  { time: 150, a: -1, b: 1, lift: 'A' },
  { time: 750, a: 1, b: -1, lift: 'A' },
  { time: 900, a: 1, b: -1, lift: null },
  { time: 1050, a: 1, b: -1, lift: 'B' },
  { time: 1650, a: -1, b: 1, lift: 'B' },
  { time: 1800, a: -1, b: 1, lift: null },
];

export function createTripodGait(id) {
  const option = gaitOptions.find((gait) => gait.id === id);
  if (!option) throw new Error(`未知步态：${id}`);
  const keyframes = phases.map((phase) => {
    const servos = { ...poses.stand };
    for (const [group, legs] of Object.entries(tripodGroups)) {
      for (const leg of legs) {
        const left = leg.startsWith('L');
        const travel = left ? option.left : option.right;
        // 当前模型前方为 -Z：左右腿增大逻辑 U 角度都向前摆。
        const swingDirection = travel;
        servos[`${leg}U`] = poses.stand[`${leg}U`] + swingDirection * (group === 'A' ? phase.a : phase.b) * 16;
        if (option.lateralPerCycle) {
          const { center, direction } = crabLegs[leg];
          servos[`${leg}U`] = center - previousModelAngleShift[`${leg}U`] + direction * Math.sign(option.lateralPerCycle)
            * (group === 'A' ? phase.a : phase.b) * 12;
        }
        // 逻辑下关节统一增大角度抬腿，镜像由模型控制配置处理。
        if (phase.lift === group) servos[`${leg}D`] += 16;
      }
    }
    return { time: phase.time, servos };
  });
  return {
    keyframes,
    rootMotion: { distancePerCycle: option.distancePerCycle, turnPerCycle: option.turnPerCycle,
      ...(option.lateralPerCycle ? { lateralPerCycle: option.lateralPerCycle } : {}) },
  };
}
