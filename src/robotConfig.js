import { jointDefinitions } from './joints.js';

// 面板顺序：左前、右前、左中、右中、左后、右后。
export const servoGroups = Object.freeze([
  { name: 'LF', label: '左前' }, { name: 'RF', label: '右前' },
  { name: 'LM', label: '左中' }, { name: 'RM', label: '右中' },
  { name: 'LB', label: '左后' }, { name: 'RB', label: '右后' },
].map(Object.freeze));

// 坐标与轴向均在原始 STEP_Root 局部空间中，不是世界坐标。
// 以 SG9000 输出轴圆心为基准，对各舵机的对应三角形进行刚体配准得到。
// 已核对全部舵机顶点，配准最大误差约 1.1e-8（模型单位）。
// 这些模型几何数据不能替代实物的编号、方向、中位及限位校准。
const pivotGeometry = {
  LFU: [[-0.03339320235, 0.06682417169, 0.0066], [0, 0, 1]],
  LFD: [[-0.04850913106, 0.10229136010, -0.00719902812], [0.71866554812, 0.69535590164, 0]],
  LMU: [[-0.04644474566, 0.02052571357, 0.0066], [0, 0, 1]],
  LMD: [[-0.08244474501, 0.03432474292, -0.00719902819], [0, 1, 0]],
  LBU: [[-0.03339320045, -0.02577273915, 0.0066], [0, 0, 1]],
  LBD: [[-0.06860643039, -0.04147119539, -0.00719902860], [-0.70710673031, 0.70710683206, 0]],
  RFU: [[0.04720370466, 0.06682416974, 0.0066], [0, 0, 1]],
  RFD: [[0.06300410200, 0.10199178199, -0.00719902814], [-0.70505544216, 0.70915218641, 0]],
  RMU: [[0.06025525364, 0.02052571893, 0.0066], [0, 0, 1]],
  RMD: [[0.09617260280, 0.03453846752, -0.00719902755], [-0.00594350168, 0.99998233724, 0]],
  RBU: [[0.04720370656, -0.02577273546, 0.0066], [0, 0, 1]],
  RBD: [[0.08182872802, -0.04272919019, -0.00719902669], [0.73211406393, 0.68118205892, 0]],
};

// node 是受控枢轴，servoNode 是实体舵机网格；所有角度均为 degree。
export const robotConfig = Object.freeze(Object.fromEntries(jointDefinitions.map((joint) => {
  const [position, axis] = pivotGeometry[joint.name];
  return [joint.name, Object.freeze({
    ...joint,
    node: `${joint.name}_Pivot`,
    servoNode: joint.node,
    pivotParent: 'STEP_Root',
    parentJoint: joint.name.endsWith('D') ? `${joint.name.slice(0, 2)}U` : null,
    pivotPosition: Object.freeze(position),
    pivotAxis: Object.freeze(axis),
    // 轴向由外壳指向输出端，下关节外壳运动取反；再反转左侧，统一用户操作方向。
    direction: (joint.name.endsWith('D') ? -1 : 1) * (joint.name.startsWith('L') ? -1 : 1),
  })];
})));
