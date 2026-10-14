import { quad } from './quad.js';

// 单独定义四足节奏，不能从六足数组中删掉中腿：LF/RB 与 RF/LB 对角交替。
// 这是可编辑的初始参数；物理运动由接触与电机求解，不预设机身位移。
export function createQuadOscillatorGaits(order) {
  return Object.fromEntries(['forward', 'backward', 'turnLeft', 'turnRight', 'strafeLeft', 'strafeRight'].map(id => {
    const lateral = id.startsWith('strafe');
    const fields = { period: [], amplitude: [], offset: [], phase: [] };
    for (const name of order) {
      const leg = name.slice(0, 2);
      const upper = name.endsWith('U');
      const a = quad.gaitGroups.A.includes(leg);
      const left = leg.startsWith('L');
      const direction = lateral ? quad.crabLegs[leg].direction * (id === 'strafeRight' ? 1 : -1)
        : id === 'backward' || (id === 'turnLeft' && left) || (id === 'turnRight' && !left) ? -1 : 1;
      fields.period.push(1800);
      fields.amplitude.push(upper ? 16 : 12);
      fields.offset.push(upper ? (lateral ? quad.crabLegs[leg].center - 90 : 0) : -60);
      fields.phase.push(upper ? (a ? 0 : 180) + (direction < 0 ? 180 : 0) : (a ? 90 : 270));
    }
    return [id, fields];
  }));
}
