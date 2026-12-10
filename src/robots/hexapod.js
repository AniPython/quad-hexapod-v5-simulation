// 六足模型独立配置；保留现有装配、关节顺序与标定数据。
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

export const legAssemblies = Object.freeze([
  { name: 'LF', upperLink: '上肢_A00', lowerLimb: '下肢00', mirrorFamily: 'A' },
  { name: 'LM', upperLink: '上肢_A01', lowerLimb: '下肢01', mirrorFamily: 'A' },
  { name: 'LB', upperLink: '上肢_A02', lowerLimb: '下肢02', mirrorFamily: 'A' },
  { name: 'RF', upperLink: '上肢_B00', lowerLimb: '下肢03', mirrorFamily: 'B' },
  { name: 'RM', upperLink: '上肢_B01', lowerLimb: '下肢04', mirrorFamily: 'B' },
  { name: 'RB', upperLink: '上肢_B02', lowerLimb: '下肢05', mirrorFamily: 'B' },
].map(Object.freeze));

export const bodyAttachments = Object.freeze(['LOGO', 'LOGO_1', 'LOGO_2', 'LOGO_3']);

const pivotGeometry = {
  LFU: [[-0.03339320235, 0.06682417169, 0.0066], [0, 0, 1]],
  LFD: [[-0.04909166007, 0.10203740121, -0.00719902934], [0.70710678119, 0.70710678119, 0]],
  LMU: [[-0.04644474566, 0.02052571357, 0.0066], [0, 0, 1]],
  LMD: [[-0.08244474802, 0.03432474297, -0.00719902931], [0, 1, 0]],
  LBU: [[-0.03339320045, -0.02577273915, 0.0066], [0, 0, 1]],
  LBD: [[-0.06860643005, -0.04147119510, -0.00719902932], [-0.70710678119, 0.70710678119, 0]],
  RFU: [[0.04720370466, 0.06682416974, 0.0066], [0, 0, 1]],
  RFD: [[0.06290216803, 0.10203740129, -0.00719902490], [-0.70710678119, 0.70710678119, 0]],
  RMU: [[0.06025525364, 0.02052571893, 0.0066], [0, 0, 1]],
  RMD: [[0.09625525597, 0.03432474298, -0.00719902491], [0, 1, 0]],
  RBU: [[0.04720370656, -0.02577273546, 0.0066], [0, 0, 1]],
  RBD: [[0.08241693803, -0.04147119508, -0.00719902490], [0.70710678119, 0.70710678119, 0]],
};

export const footPadCenters = Object.freeze({
  LF: [-0.10083393107, 0.12922246120, -0.00750915573],
  LM: [-0.13822020088, 0.01735215879, -0.00713334586],
  LB: [-0.09610538694, -0.09285533005, -0.00771537700],
  RF: [0.11455729556, 0.12930995734, -0.00601696831],
  RM: [0.15210017923, 0.01743735127, -0.00704336200],
  RB: [0.10934839607, -0.09288860603, -0.00868429546],
});

export const hexapod = {
  id: 'hexapod', label: '六足机器人', modelUrl: '/models/hexapod.glb',
  // 商品上架后，将 purchaseUrl 改为六足商品链接。
  purchaseUrl: 'https://www.baidu.com/',
  bodyNode: '身体', rootNode: 'STEP_Root', rootQuaternion: null,
  calibration: 'hexapod-crouched-90-v1',
  // 六条双关节腿同时驱动时，增加内部 PGS 迭代以减少电机与铰链约束间的过冲抖动。
  solver: { iterations: 48, internalPgsIterations: 8 },
  jointDefinitions, legAssemblies, bodyAttachments, pivotGeometry, footPadCenters,
  stand: Object.fromEntries(jointDefinitions.map(({ name }) => [name, name.endsWith('D') ? 30 : 90])),
};
