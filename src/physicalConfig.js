import { activeRobot } from './robotProfile.js';
// 长度按米、质量按 kg、力矩按 N·m。SG90 数值以 4.8V 标称值为起点，具体实物仍需校准。
import { bodyAttachments } from './joints.js';

export const physicalConfig = Object.freeze({
  solver: Object.freeze(activeRobot.solver ?? { iterations: 48, internalPgsIterations: 1 }),
  sg90: Object.freeze({
    maxSpeedDegPerSecond: 500, // 0.12s / 60°。
    maxTorqueNm: 1.8 * 9.80665 * 0.01, // 1.8 kg·cm。
    stiffnessNmPerRad: 10, // 电机位置刚度，单位 N·m/rad，控制偏离目标角度时的纠正力度。
    dampingNmSecondPerRad: 0.1, // 电机旋转阻尼，单位 N·m·s/rad，用于抑制关节运动中的振荡。
  }),
  mass: Object.freeze({
    chassisKg: 0.070, // 身体及固定附件的合计估值；四足实测质量待校准，不重复计入装饰件质量。
    upperServoKg: 0.012, // 每个固定在身体上的上舵机质量，单位 kg，当前为 9g。
    upperLinkKg: 0.008, // 每个上肢连接件的质量，单位 kg，当前为 8g。
    lowerServoKg: 0.012, // 每个固定在下肢上的下舵机质量，单位 kg，当前为 9g。
    lowerLimbKg: 0.010, // 每个下肢零件的质量，不含舵机，单位 kg，当前为 10g。
  }),
  // 可选配重通过质量和刚体局部坐标改变整机重心；默认 0 不改变当前验证结果。
  ballast: Object.freeze({ massKg: 0, localPositionMeters: Object.freeze([0, 0, 0]) }),
  damping: Object.freeze({ linear: 0.2, angular: 0.2 }),
  friction: Object.freeze({ ground: 1.0, chassis: 0.6, upper: 0.6, foot: 1.2 }),
});

export function massForPart(name, group) {
  if (name === activeRobot.bodyNode) return physicalConfig.mass.chassisKg;
  if (bodyAttachments.includes(name)) return 0;
  if (name.startsWith('SG90')) return group === '身体' ? physicalConfig.mass.upperServoKg : physicalConfig.mass.lowerServoKg;
  if (activeRobot.legAssemblies.some(leg => leg.upperLink === name)) return physicalConfig.mass.upperLinkKg;
  if (activeRobot.legAssemblies.some(leg => leg.lowerLimb === name)) return physicalConfig.mass.lowerLimbKg;
  throw new Error(`未知质量配置：${name}`);
}
