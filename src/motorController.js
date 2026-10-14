import { MathUtils, Quaternion } from 'three';
import { physicalConfig } from './physicalConfig.js';

// ForceBased PD：刚度 Nm/rad，阻尼 Nm·s/rad。
// 仿真已限制电机输出力矩与参考角速度；电压、齿隙和死区仍待实物标定。
export const motorSettings = physicalConfig.sg90;
export function servoMotorRadians(config, angle) {
  return MathUtils.degToRad(config.direction * (angle - config.home) + config.offset);
}

// 与姿态编辑器原接口兼容，但只写电机目标，绝不直接修改网格或刚体姿态。
export function createMotorController(joints) {
  const targets = {};
  const references = {};
  let commandRevision = 0;
  function setServoAngle(name, angle) {
    const entry = joints.get(name);
    if (!entry) throw new Error(`舵机未启用：${name}`);
    if (typeof angle !== 'number' || !Number.isFinite(angle)) throw new Error('角度必须为有限 degree 数值');
    const { config, joint, parent, child } = entry;
    const value = MathUtils.clamp(angle, config.min, config.max);
    // 命令目标可瞬变，实际送给 Rapier 的参考角度按 SG90 空载速度逐步推进。
    if (!Object.hasOwn(references, name)) references[name] = servoMotorRadians(config, config.home);
    if (targets[name] !== value) { commandRevision++; parent.wakeUp(); child.wakeUp(); }
    targets[name] = value;
    return value;
  }
  function getServoAngles() { return { ...targets }; }
  function step(dtSeconds) {
    const maxDelta = MathUtils.degToRad(motorSettings.maxSpeedDegPerSecond * dtSeconds);
    for (const [name, { joint, config }] of joints) {
      const requested = servoMotorRadians(config, targets[name]);
      references[name] += MathUtils.clamp(requested - references[name], -maxDelta, maxDelta);
      joint.configureMotorPosition(references[name], motorSettings.stiffnessNmPerRad, motorSettings.dampingNmSecondPerRad);
    }
  }
  function resetReferences() {
    for (const [name, { joint, config }] of joints) {
      references[name] = servoMotorRadians(config, config.home);
      joint.configureMotorPosition(references[name], motorSettings.stiffnessNmPerRad, motorSettings.dampingNmSecondPerRad);
    }
  }
  function applyPose(pose) {
    if (!pose || typeof pose !== 'object' || Array.isArray(pose)
      || Object.keys(pose).length !== joints.size || Object.keys(pose).some(name => !joints.has(name))) {
      throw new Error(`姿态必须包含全部 ${joints.size} 个舵机目标`);
    }
    for (const [name, { config }] of joints) {
      if (typeof pose[name] !== 'number' || !Number.isFinite(pose[name]) || pose[name] < config.min || pose[name] > config.max) {
        throw new Error(`姿态角度无效：${name}`);
      }
    }
    for (const [name, value] of Object.entries(pose)) setServoAngle(name, value);
    return getServoAngles();
  }
  function getActualAngles() {
    return Object.fromEntries([...joints].map(([name, { parent, child, axis, config }]) => {
      // 全部刚体中位使用相同朝向，相对四元数绕本关节轴的扭转就是实际转角。
      const relative = new Quaternion().copy(parent.rotation()).normalize().invert()
        .multiply(new Quaternion().copy(child.rotation()).normalize());
      let radians = 2 * Math.atan2(relative.x * axis.x + relative.y * axis.y + relative.z * axis.z, relative.w);
      radians = Math.atan2(Math.sin(radians), Math.cos(radians));
      return [name, config.home + (MathUtils.radToDeg(radians) - config.offset) / config.direction];
    }));
  }
  function resetAllAngles() { return applyPose(Object.fromEntries([...joints.keys()].map(name => [name, 90]))); }
  for (const [name, { config }] of joints) setServoAngle(name, config.home);
  resetReferences();
  return { setServoAngle, applyPose, getServoAngles, getActualAngles, resetAllAngles, step, resetReferences,
    getCommandRevision: () => commandRevision,
    getMotorReferences: () => ({ ...references }) };
}
