// quad.glb 原始坐标（米）：+X 前、+Y 左、+Z 上。
// GLTFLoader 为重复名称添加 _1、_2… 后缀。位置来自实际网格，而非六足编号。
const legAssemblies = [
  { name: 'LF', upperLink: 'Leg_A', lowerLimb: '下肢_1', mirrorFamily: 'A' },
  { name: 'LB', upperLink: 'Leg_B_1', lowerLimb: '下肢', mirrorFamily: 'B' },
  { name: 'RF', upperLink: 'Leg_B', lowerLimb: '下肢_2', mirrorFamily: 'B' },
  { name: 'RB', upperLink: 'Leg_A_1', lowerLimb: '下肢_3', mirrorFamily: 'A' },
];

const jointDefinitions = [
  ['LFU', 'SG90', -1], ['LFD', 'SG90_6', 1],
  ['LBU', 'SG90_1', -1], ['LBD', 'SG90_4', -1],
  ['RFU', 'SG90_3', 1], ['RFD', 'SG90_5', -1],
  ['RBU', 'SG90_2', 1], ['RBD', 'SG90_7', 1],
].map(([name, node, controlDirection]) => ({
  name, node, controlDirection, axis: name.endsWith('U') ? 'z' : 'x',
  direction: 1, offset: 0, min: 0, max: 180, home: 90,
}));

// 用通用上肢的对应顶点刚体配准获取两端轴心，最大顶点残差 < 8e-9 m。
// B 连接件在本装配中两端与六足参考件相反，已按实际上下舵机位置交换。
const pivotGeometry = {
  LFU: [[0.055, 0.074, 0.018600037], [0, 0, 1]],
  LFD: [[0.090213230, 0.089698458, 0.004801008], [Math.SQRT1_2, -Math.SQRT1_2, 0]],
  LBU: [[0.011, 0.074, 0.018600037], [0, 0, 1]],
  LBD: [[-0.024213231, 0.089698460, 0.004801010], [-Math.SQRT1_2, -Math.SQRT1_2, 0]],
  RFU: [[0.055, 0.006, 0.018600037], [0, 0, 1]],
  RFD: [[0.090213231, -0.009698460, 0.004801010], [Math.SQRT1_2, Math.SQRT1_2, 0]],
  RBU: [[0.011, 0.006, 0.018600037], [0, 0, 1]],
  RBD: [[-0.024213230, -0.009698458, 0.004801008], [-Math.SQRT1_2, Math.SQRT1_2, 0]],
};

// 各下肢最远足端截面的中心，均位于原始 STEP_Root 空间。
const footPadCenters = {
  LF: [0.116999283, 0.140667617, 0.005124220],
  LB: [-0.050999284, 0.140667617, 0.005124220],
  RF: [0.116999283, -0.060667614, 0.005124220],
  RB: [-0.050999284, -0.060667614, 0.005124220],
};

export const quad = {
  id: 'quad', label: '四足机器人', modelUrl: '/models/quad.glb',
  // 商品上架后，将 purchaseUrl 改为四足商品链接。
  purchaseUrl: 'https://www.qq.com/',
  bodyNode: 'body', rootNode: 'STEP_Root',
  // 原始 +X/+Y/+Z → 场景 -Z/-X/+Y；只转换根节点，局部标定数据保持原坐标。
  rootQuaternion: [-0.5, 0.5, 0.5, 0.5],
  calibration: 'quad-crouched-90-v1',
  // 四足两级腿链需要更多内部约束迭代，避免 LFD 在连续电机驱动时交替过冲。
  solver: { iterations: 48, internalPgsIterations: 8 },
  jointDefinitions, legAssemblies, bodyAttachments: ['Logo'], pivotGeometry, footPadCenters,
  stand: { LFU: 90, LFD: 30, LBU: 90, LBD: 30, RFU: 90, RFD: 30, RBU: 90, RBD: 30 },
  // 四足采用对角配对；前后同侧腿相差半周期。
  gaitGroups: { A: ['LF', 'RB'], B: ['RF', 'LB'] },
  crabLegs: {
    LF: { center: 135, direction: 1 }, LB: { center: 45, direction: -1 },
    RF: { center: 135, direction: -1 }, RB: { center: 45, direction: 1 },
  },
};
