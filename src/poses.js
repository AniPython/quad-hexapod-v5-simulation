import { activeRobot } from './robotProfile.js';
import { previousModelPoseToCurrent } from './modelCalibration.js';

// 六个完整姿态，所有数值均为当前模型的逻辑关节角度（degree）。
// 左右方向统一：增大上关节向前摆，增大下关节向上抬。
// 保存原站立几何形态，通过标定转换到新版零位；全部 90° 就是导入的趴下姿态。
const stand = previousModelPoseToCurrent(activeRobot.stand);
export const poses = Object.freeze(Object.fromEntries(Object.entries({
  stand,
  lieDown: Object.fromEntries(Object.keys(stand).map(name => [name, 90])),
  liftLeftFront: { ...stand, LFD: stand.LFD + 60, ...(activeRobot.id === 'quad' && { RFU: 135 }) },
  liftRightFront: { ...stand, RFD: stand.RFD + 60, ...(activeRobot.id === 'quad' && { LFU: 135 }) },
  lowerBody: Object.fromEntries(Object.entries(stand).map(([name, angle]) => [name, angle + (name.endsWith('D') ? 25 : 0)])),
  // 新零位改变了可达范围，升高保留 5° 余量，不使用已越界的旧版角度。
  raiseBody: Object.fromEntries(Object.entries(stand).map(([name, angle]) => [name, name.endsWith('D') ? Math.max(5, angle - 25) : angle])),
}).map(([id, pose]) => [id, Object.freeze(pose)])));

export const poseOptions = Object.freeze([
  { id: 'lieDown', label: '趴下' },
  { id: 'stand', label: '站立' },
  { id: 'liftLeftFront', label: '抬左前腿' },
  { id: 'liftRightFront', label: '抬右前腿' },
  { id: 'lowerBody', label: '身体降低' },
  { id: 'raiseBody', label: '身体升高' },
].map(Object.freeze));
