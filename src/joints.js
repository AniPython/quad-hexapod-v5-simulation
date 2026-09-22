// 逻辑名称是舵机的稳定标识；数组顺序不是 GPIO、PWM 或控制板通道号。
// 暂按模型加载后的 -Z 为前、-X 为左，依据零件的几何位置推定映射。
// node 使用 GLTFLoader 实际生成的名称，例如 SG90.00 会变为 SG9000。
export const jointDefinitions = Object.freeze([
  { name: 'LFU', node: 'SG9000', axis: 'z', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'LFD', node: 'SG9001', axis: 'x', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'LMU', node: 'SG9002', axis: 'z', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'LMD', node: 'SG9003', axis: 'x', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'LBU', node: 'SG9004', axis: 'z', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'LBD', node: 'SG9005', axis: 'x', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'RFU', node: 'SG9006', axis: 'z', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'RFD', node: 'SG9007', axis: 'x', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'RMU', node: 'SG9008', axis: 'z', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'RMD', node: 'SG9009', axis: 'x', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'RBU', node: 'SG9010', axis: 'z', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
  { name: 'RBD', node: 'SG9011', axis: 'x', direction: 1, offset: 0, min: 0, max: 180, home: 90 },
].map(Object.freeze));

// 装配原理已由实物说明确认：上舵机外壳固定身体，下舵机外壳固定下肢，
// 上肢两端分别连接两个舵机的输出轴；A/B 是镜像连接件。
// 下面的具体零件编号仍沿用几何推定，不表示前后左右已经确认。
export const legAssemblies = Object.freeze([
  { name: 'LF', upperLink: '上肢_A00', lowerLimb: '下肢00', mirrorFamily: 'A' },
  { name: 'LM', upperLink: '上肢_A01', lowerLimb: '下肢01', mirrorFamily: 'A' },
  { name: 'LB', upperLink: '上肢_A02', lowerLimb: '下肢02', mirrorFamily: 'A' },
  { name: 'RF', upperLink: '上肢_B00', lowerLimb: '下肢03', mirrorFamily: 'B' },
  { name: 'RM', upperLink: '上肢_B01', lowerLimb: '下肢04', mirrorFamily: 'B' },
  { name: 'RB', upperLink: '上肢_B02', lowerLimb: '下肢05', mirrorFamily: 'B' },
].map(Object.freeze));

// 身体固定附件：物理模式下与身体共用刚体，不增加舵机或关节。
export const bodyAttachments = Object.freeze(['LOGO', 'LOGO_1', 'LOGO_2', 'LOGO_3']);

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
  const body = requirePart('身体');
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
