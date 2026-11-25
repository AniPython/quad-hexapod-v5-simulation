import { frameColor } from './frameColors.js';
export const zeroBodyPose = (z = 30) => ({ x: 0, y: 0, r: 0, z, rx: 0, ry: 0 });
export function newFrameId() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  // LAN HTTP previews may lack randomUUID, while getRandomValues remains available.
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function frameMetadata(frame = {}) {
  const editMode = frame.editMode ?? 'servo';
  const markerColor = frame.markerColor ?? 'blue';
  if (!frameColor(markerColor)) throw new Error('关键帧标记颜色无效');
  if (!['servo', 'body', 'foot'].includes(editMode)) throw new Error('关键帧编辑类型无效');
  const bodyPose = editMode === 'body' ? frame.bodyPose : zeroBodyPose();
  if (!bodyPose || !['x', 'y', 'r'].every(key => Number.isFinite(bodyPose[key])
    && Math.abs(bodyPose[key]) <= (key === 'r' ? 25 : 50))) throw new Error('身体姿态坐标无效');
  // Legacy body frames without Z were authored against the original 45° baseline.
  const z = bodyPose.z ?? 45;
  if (!Number.isFinite(z) || z < 0 || z > 90 || z % 5 !== 0) throw new Error('身体姿态坐标无效：基准高度 Z');
  const rx = bodyPose.rx ?? 0, ry = bodyPose.ry ?? 0;
  if (![rx, ry].every(value => Number.isFinite(value) && Math.abs(value) <= 25)) throw new Error('身体姿态坐标无效：RX/RY');
  if (frame.id !== undefined && (typeof frame.id !== 'string' || !frame.id.trim())) throw new Error('关键帧 UUID 无效');
  const face = frame.face;
  if (face != null && (typeof face !== 'object' || Array.isArray(face)
    || (face.mood !== undefined && !['normal', 'happy', 'angry', 'tired'].includes(face.mood))
    || (face.look !== undefined && !['center', 'left', 'right'].includes(face.look))
    || (face.blink !== undefined && typeof face.blink !== 'boolean'))) throw new Error('OLED 表情无效');
  return { ...(face && Object.keys(face).length ? { face: { ...face } } : {}), id: frame.id ?? newFrameId(), editMode, markerColor,
    bodyPose: { x: bodyPose.x, y: bodyPose.y, r: bodyPose.r, z, rx, ry } };
}
