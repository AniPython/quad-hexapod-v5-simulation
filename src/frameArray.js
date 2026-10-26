import { robotConfig, servoPanelOrder } from './robotConfig.js';

export function formatFrameArray(servos) {
  return `[${servoPanelOrder.map(name => servos[name]).join(', ')}]`;
}

export function parseFrameArray(text) {
  let values;
  try { values = JSON.parse(text); }
  catch { throw new Error('请输入有效的 JSON 数组，例如 [90, 90, …]；使用英文逗号分隔。'); }
  if (!Array.isArray(values) || values.length !== servoPanelOrder.length) {
    throw new Error(`当前型号需要恰好 ${servoPanelOrder.length} 项角度的数组。`);
  }
  return Object.fromEntries(servoPanelOrder.map((name, index) => {
    const value = values[index];
    const label = `索引 ${index}（${name}）`;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`${label}必须是有限数字。`);
    }
    const { min, max } = robotConfig[name];
    if (value < min || value > max) throw new Error(`${label}角度必须在 ${min}～${max}° 之间。`);
    return [name, value];
  }));
}
