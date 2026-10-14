import { Group, MathUtils, Quaternion, Vector3 } from 'three';
import { robotConfig } from './robotConfig.js';

function uniqueNode(model, name) {
  const matches = [];
  model.traverse((node) => { if (node.name === name) matches.push(node); });
  if (matches.length !== 1) throw new Error(`控制节点 ${name} 必须唯一，找到 ${matches.length} 个`);
  return matches[0];
}

function axisVector(axis) {
  if (!['x', 'y', 'z'].includes(axis)) throw new Error(`关节轴无效：${axis}`);
  return new Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
}

// 先检查全部装配关系，再为各腿建立“上枢轴 → 下枢轴”运动链。
export function createRobotPivots(model, bindings) {
  const plans = new Map();
  for (const [name, config] of Object.entries(robotConfig)) {
    const binding = bindings.get(name);
    if (!binding || binding.object !== uniqueNode(model, config.servoNode)) {
      throw new Error(`${name} 舵机绑定不匹配`);
    }
    if (model.getObjectByName(config.node)) throw new Error(`${name} 枢轴已经存在`);
    const parent = uniqueNode(model, config.pivotParent);
    const parts = binding.assembly.movingParts;
    if (binding.assembly.parentJoint !== config.parentJoint
      || parts.length !== (config.parentJoint ? 2 : 3)
      || parts.some((part) => part.parent !== parent)) {
      throw new Error(`${name} 装配层级与当前模型不匹配`);
    }
    const pivot = new Group();
    pivot.name = config.node;
    pivot.position.fromArray(config.pivotPosition);
    // 对齐局部控制轴，使斜置下舵机也能使用统一的 x/y/z 接口。
    pivot.quaternion.setFromUnitVectors(axisVector(config.axis), new Vector3(...config.pivotAxis).normalize());
    plans.set(name, { config, parent, parts, pivot });
  }
  for (const { parent, pivot } of plans.values()) parent.add(pivot);
  model.updateWorldMatrix(true, true);
  for (const [name, { parts, pivot }] of plans) {
    const children = [...plans.values()].filter(({ config }) => config.parentJoint === name);
    // 上关节直接收纳上肢及下枢轴，避免对下肢重复应用上关节旋转。
    const childParts = new Set(children.flatMap((child) => child.parts));
    parts.filter((part) => !childParts.has(part)).forEach((part) => pivot.attach(part));
    children.forEach((child) => pivot.attach(child.pivot));
  }
  return new Map([...plans].map(([name, { pivot }]) => [name, pivot]));
}

// 独立于 UI 的角度控制层，输入与返回值均为逻辑关节角度（degree）。
// 安装镜像在 robotConfig.direction 中统一处理，UI 无需翻转左右侧。
export function createServoController(model, config = robotConfig, { onPoseChange = () => {} } = {}) {
  const states = new Map();
  let applyingPose = true;
  for (const [name, servo] of Object.entries(config)) {
    if (!['x', 'y', 'z'].includes(servo.axis) || ![1, -1].includes(servo.direction)
      || ![servo.offset, servo.min, servo.max, servo.home].every(Number.isFinite)
      || servo.min >= servo.max || servo.home < servo.min || servo.home > servo.max) {
      throw new Error(`舵机配置无效：${name}`);
    }
    const node = uniqueNode(model, servo.node);
    states.set(name, {
      node, servo,
      baseQuaternion: node.quaternion.clone(),
      axis: axisVector(servo.axis),
      angle: servo.home,
    });
  }

  function setServoAngle(name, angle) {
    const state = states.get(name);
    if (!state) throw new Error(`舵机未启用：${name}`);
    if (typeof angle !== 'number' || !Number.isFinite(angle)) {
      throw new TypeError('舵机角度必须是有限数字，单位为 degree');
    }
    const { node, servo, baseQuaternion, axis } = state;
    const degrees = MathUtils.clamp(angle, servo.min, servo.max);
    const relativeDegrees = servo.direction * (degrees - servo.home) + servo.offset;
    const rotation = new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(relativeDegrees));
    // 每次从初始姿态计算，避免反复拖动产生累计误差。
    node.quaternion.copy(baseQuaternion).multiply(rotation);
    node.updateWorldMatrix(true, true);
    state.angle = degrees;
    if (!applyingPose) onPoseChange();
    return degrees;
  }

  function getServoAngles() {
    return Object.fromEntries([...states].map(([name, state]) => [name, state.angle]));
  }

  // 先校验完整姿态再应用，防止配置出错时只改动半个机器人。
  function applyPose(angles) {
    if (!angles || typeof angles !== 'object' || Array.isArray(angles)
      || Object.keys(angles).length !== states.size
      || Object.keys(angles).some((name) => !states.has(name))) {
      throw new Error('姿态必须包含全部已启用舵机，不能缺少或增加关节');
    }
    for (const [name, { servo }] of states) {
      const angle = angles[name];
      if (typeof angle !== 'number' || !Number.isFinite(angle) || angle < servo.min || angle > servo.max) {
        throw new Error(`姿态角度无效：${name}，需要范围内的 degree 数值`);
      }
    }
    applyingPose = true;
    try {
      for (const name of states.keys()) setServoAngle(name, angles[name]);
    } finally {
      applyingPose = false;
    }
    onPoseChange();
    return getServoAngles();
  }

  // 重置也走同一个角度入口，模型与面板共享同一份结果。
  function resetAllAngles() {
    return applyPose(Object.fromEntries([...states.keys()].map((name) => [name, 90])));
  }

  for (const [name, { servo }] of states) setServoAngle(name, servo.home);
  applyingPose = false;
  return { setServoAngle, applyPose, resetAllAngles, getServoAngles };
}
