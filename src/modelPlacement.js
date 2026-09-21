import { Box3 } from 'three';

// 静态预览定位：让模型最低点贴近 Y=0，便于观察身体相对地面的高度。
// modelRoot 是场景下未旋转、未缩放的外层分组；不模拟接触、重力或稳定性。
export function alignModelWithGround(modelRoot) {
  modelRoot.updateWorldMatrix(true, true);
  const bounds = new Box3().setFromObject(modelRoot, true);
  if (bounds.isEmpty()) return;
  modelRoot.position.y -= bounds.min.y;
  modelRoot.updateWorldMatrix(true, true);
}
