import { hexapod } from './robots/hexapod.js';
import { quad } from './robots/quad.js';

function freezeDeep(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeDeep);
    Object.freeze(value);
  }
  return value;
}

export const robotProfiles = freezeDeep({ hexapod, quad });
export function resolveRobotId(search = '') {
  const id = new URLSearchParams(search).get('robot');
  return Object.hasOwn(robotProfiles, id) ? id : 'quad';
}

// 型号是本次页面生命周期的固定依赖，切换时重新加载，防止混用两套关节状态。
// 无浏览器 location 的模块调用保留六足基准；页面无型号参数时默认四足。
export const activeRobot = robotProfiles[resolveRobotId(globalThis.location?.search ?? '?robot=hexapod')];
export const servoCount = activeRobot.jointDefinitions.length;

// 保留已有六足临时动作键；四足使用独立命名空间。
export function robotStorageKey(kind) {
  return `ani-robot-simulation.${kind}${activeRobot.id === 'hexapod' ? '' : '.quad'}.v1`;
}

export function validateMotionRobot(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('动作文件必须是对象');
  // 无型号标识的历史文件只属于六足，不推测四足的数组顺序或装配零位。
  const robot = data.robot === undefined ? 'hexapod' : data.robot;
  if (robot !== activeRobot.id) throw new Error(`动作型号不匹配：当前为${activeRobot.label}，文件型号为 ${robot}`);
  if (activeRobot.id === 'quad' && ['version', 'angleSpace', 'modelCalibration'].some(key => Object.hasOwn(data, key))) {
    throw new Error('四足动作不支持六足旧版角度格式');
  }
}

export function prepareRobotModel(model) {
  const root = model.getObjectByName(activeRobot.rootNode);
  if (!root) throw new Error(`模型缺少根节点：${activeRobot.rootNode}`);
  if (activeRobot.rootQuaternion) root.quaternion.fromArray(activeRobot.rootQuaternion);
  model.updateWorldMatrix(true, true);
  return model;
}
