// 长度按米、质量按 kg、力矩按 N·m。SG90 数值以 4.8V 标称值为起点，具体实物仍需校准。
import { bodyAttachments } from './joints.js';

export const physicalConfig = Object.freeze({
  sg90: Object.freeze({
    maxSpeedDegPerSecond: 500, // 0.12s / 60°。
    maxTorqueNm: 1.8 * 9.80665 * 0.01, // 1.8 kg·cm。
    stiffnessNmPerRad: 10,
    dampingNmSecondPerRad: 0.1,
  }),
  mass: Object.freeze({
    chassisKg: 0.036, // 身体及四个 LOGO 附件的合计估值，不重复计入装饰件质量。
    upperServoKg: 0.009,
    upperLinkKg: 0.008,
    lowerServoKg: 0.009,
    lowerLimbKg: 0.010,
  }),
  // 可选配重通过质量和刚体局部坐标改变整机重心；默认 0 不改变当前验证结果。
  ballast: Object.freeze({ massKg: 0, localPositionMeters: Object.freeze([0, 0, 0]) }),
  damping: Object.freeze({ linear: 0.2, angular: 0.2 }),
  friction: Object.freeze({ ground: 1.0, chassis: 0.6, upper: 0.6, foot: 1.2 }),
});

export function massForPart(name, group) {
  if (name === '身体') return physicalConfig.mass.chassisKg;
  if (bodyAttachments.includes(name)) return 0;
  if (name.startsWith('SG90')) return group === '身体' ? physicalConfig.mass.upperServoKg : physicalConfig.mass.lowerServoKg;
  if (name.startsWith('上肢_')) return physicalConfig.mass.upperLinkKg;
  if (name.startsWith('下肢')) return physicalConfig.mass.lowerLimbKg;
  throw new Error(`未知质量配置：${name}`);
}
