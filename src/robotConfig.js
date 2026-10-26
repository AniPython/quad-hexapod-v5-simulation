import { activeRobot } from './robotProfile.js';
import { jointDefinitions } from './joints.js';

// 面板顺序：左前、右前、左中、右中、左后、右后。
export const servoGroups = Object.freeze([
  { name: 'LF', label: '左前' }, { name: 'RF', label: '右前' },
  { name: 'LM', label: '左中' }, { name: 'RM', label: '右中' },
  { name: 'LB', label: '左后' }, { name: 'RB', label: '右后' },
].filter(group => activeRobot.legAssemblies.some(leg => leg.name === group.name)).map(Object.freeze));

const { pivotGeometry } = activeRobot;

// node 是受控枢轴，servoNode 是实体舵机网格；所有角度均为 degree。
export const robotConfig = Object.freeze(Object.fromEntries(jointDefinitions.map((joint) => {
  const [position, axis] = pivotGeometry[joint.name];
  return [joint.name, Object.freeze({
    ...joint,
    node: `${joint.name}_Pivot`,
    servoNode: joint.node,
    pivotParent: activeRobot.rootNode,
    parentJoint: joint.name.endsWith('D') ? `${joint.name.slice(0, 2)}U` : null,
    pivotPosition: Object.freeze(position),
    pivotAxis: Object.freeze(axis),
    // 优先使用型号的装配方向；六足沿用下关节外壳运动取反及左侧镜像约定。
    direction: joint.controlDirection ?? (joint.name.endsWith('D') ? -1 : 1) * (joint.name.startsWith('L') ? -1 : 1),
  })];
})));

// 滑块与帧数组共用顺序：逐行从左到右。
export const servoPanelOrder = Object.freeze([
  'LFD', 'LFU', 'RFU', 'RFD', 'LMD', 'LMU', 'RMU', 'RMD', 'LBD', 'LBU', 'RBU', 'RBD',
].filter(name => Object.hasOwn(robotConfig, name)));
