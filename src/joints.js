import { activeRobot } from './robotProfile.js';

export const { jointDefinitions, legAssemblies, bodyAttachments } = activeRobot;

// 当前绑定的是舵机外壳网格，不是可直接驱动的关节节点。
// 上关节 z 来自 CAD 局部竖直方向的推定；下关节 x 仅为待校准占位。
// 斜置关节需要对齐专用枢轴坐标系，不能直接旋转现有 Mesh。
// direction、offset、home 和限位均为初始配置，尚未经过实物校准。
export const jointCalibration = Object.freeze(Object.fromEntries(
  jointDefinitions.map(({ name }) => [name, Object.freeze({
    mappingConfirmed: false,
    axisConfirmed: false,
    servoCalibrated: false,
    pivotNode: null,
    hardwareChannel: null,
  })]),
));

// 只建立逻辑舵机与 Object3D 的引用关系，不改层级、不改变模型姿态。
// 完整索引可发现重复节点名，避免 getObjectByName 静默绑定到错误零件。
export function bindRobotJoints(model) {
  const nodesByName = new Map();
  model.traverse((node) => {
    const matches = nodesByName.get(node.name) ?? [];
    matches.push(node);
    nodesByName.set(node.name, matches);
  });

  const bindings = new Map();
  const usedNodes = new Set();
  for (const definition of jointDefinitions) {
    const { name, node, axis, direction, offset, min, max, home } = definition;
    if (bindings.has(name) || usedNodes.has(node)) {
      throw new Error(`关节定义重复：${name} → ${node}`);
    }
    if (!['x', 'y', 'z'].includes(axis) || ![1, -1].includes(direction)
      || ![offset, min, max, home].every(Number.isFinite)
      || min >= max || home < min || home > max) {
      throw new Error(`关节参数无效：${name}`);
    }
    const matches = nodesByName.get(node) ?? [];
    if (matches.length !== 1) {
      throw new Error(`关节 ${name} 需要唯一节点 ${node}，实际找到 ${matches.length} 个`);
    }
    const object = matches[0];
    bindings.set(name, {
      definition,
      object,
      calibration: jointCalibration[name],
      readyForMotion: false,
      // 保存导入时的局部变换，未来建立枢轴时可保留装配姿态。
      restPose: {
        position: object.position.clone(),
        quaternion: object.quaternion.clone(),
        scale: object.scale.clone(),
      },
    });
    usedNodes.add(node);
  }

  // 装配关系只作为数据绑定，不在轴心未知时重挂载或旋转网格。
  function requirePart(name) {
    const matches = nodesByName.get(name) ?? [];
    if (matches.length !== 1) {
      throw new Error(`装配关系需要唯一节点 ${name}，实际找到 ${matches.length} 个`);
    }
    return matches[0];
  }
  const body = requirePart(activeRobot.bodyNode);
  for (const leg of legAssemblies) {
    const upper = bindings.get(`${leg.name}U`);
    const lower = bindings.get(`${leg.name}D`);
    const upperLink = requirePart(leg.upperLink);
    const lowerLimb = requirePart(leg.lowerLimb);
    upper.assembly = {
      parentJoint: null,
      casingAttachedTo: body,
      shaftAttachedTo: upperLink,
      // 相对身体转动的整条腿，不包含固定在身体上的上舵机外壳。
      movingParts: [upperLink, lower.object, lowerLimb],
    };
    lower.assembly = {
      parentJoint: upper.definition.name,
      casingAttachedTo: lowerLimb,
      shaftAttachedTo: upperLink,
      // 下关节输出轴连接上肢，因此运动端为下肢及其舵机外壳。
      movingParts: [lower.object, lowerLimb],
    };
  }
  return bindings;
}
