export const zeroBodyPose = (z = 45) => ({ x: 0, y: 0, r: 0, z });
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
  if (!['servo', 'body'].includes(editMode)) throw new Error('关键帧编辑类型无效');
  const bodyPose = editMode === 'body' ? frame.bodyPose : zeroBodyPose();
  if (!bodyPose || !['x', 'y', 'r'].every(key => Number.isFinite(bodyPose[key])
    && Math.abs(bodyPose[key]) <= (key === 'r' ? 25 : 30))) throw new Error('身体姿态坐标无效');
  const z = bodyPose.z ?? 45;
  if (!Number.isFinite(z) || z < 0 || z > 90 || z % 5 !== 0) throw new Error('身体姿态坐标无效：基准高度 Z');
  if (frame.id !== undefined && (typeof frame.id !== 'string' || !frame.id.trim())) throw new Error('关键帧 UUID 无效');
  return { id: frame.id ?? newFrameId(), editMode,
    bodyPose: { x: bodyPose.x, y: bodyPose.y, r: bodyPose.r, z } };
}
