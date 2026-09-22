import { MathUtils, Vector3 } from 'three';

// 运动学显示，不根据足底接触计算真实推进力。前方为 -Z，左转为 +Y 旋转。
export function createLocomotion(root, camera, controls) {
  return function updateLocomotion({ distance, turn, lateral = 0 }) {
    const previous = root.position.clone();
    const yaw = MathUtils.degToRad(turn);
    // 同时包含平移和转动的已保存动作按圆弧预览；四个默认动作均为直行或原地转向。
    const radius = Math.abs(yaw) > 1e-10 ? distance / yaw : 0;
    root.position.set(radius ? radius * (Math.cos(yaw) - 1) : 0, 0,
      radius ? -radius * Math.sin(yaw) : -distance);
    // lateral 正值向右、负值向左；组合转向时沿身体局部侧向积分。
    root.position.x += Math.abs(yaw) > 1e-10 ? lateral * Math.sin(yaw) / yaw : lateral;
    root.position.z += Math.abs(yaw) > 1e-10 ? lateral * (Math.cos(yaw) - 1) / yaw : 0;
    root.rotation.y = yaw;
    root.updateWorldMatrix(true, true);
    const delta = new Vector3().subVectors(root.position, previous);
    // 平移时相机跟随，保留用户自行旋转/缩放得到的相对观察位置。
    camera.position.add(delta);
    controls.target.add(delta);
  };
}
