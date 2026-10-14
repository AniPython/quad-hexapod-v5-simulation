import { activeRobot } from './robotProfile.js';
import { Vector3 } from 'three';
import { createRobotPhysics } from './physics.js';
import { createServoController } from './servoController.js';
import { alignModelWithGround } from './modelPlacement.js';

// 两种模式共享同一个控制入口，时间轴、振荡器和面板无需重新绑定或丢失数据。
export function createSimulation(model, scene) {
  // 在物理模块重挂载网格之前，保留完整的枢轴运动链；几何体和材质共享。
  const preview = model.clone(true);
  preview.name = 'KinematicPreview';
  preview.visible = false;
  model.parent.add(preview);
  const kinematic = createServoController(preview, undefined, {
    onPoseChange: () => alignModelWithGround(preview),
  });
  let physics;
  try { physics = createRobotPhysics(model, scene); }
  catch (error) { preview.removeFromParent(); throw error; }
  let enabled = true;
  const active = () => enabled ? physics.controller : kinematic;
  const controller = {
    setServoAngle: (...args) => active().setServoAngle(...args),
    applyPose: (...args) => active().applyPose(...args),
    resetAllAngles: () => active().resetAllAngles(),
    getServoAngles: () => active().getServoAngles(),
    getActualAngles: () => enabled ? physics.controller.getActualAngles() : kinematic.getServoAngles(),
  };
  return {
    physics, controller,
    get enabled() { return enabled; },
    setEnabled(value) {
      const next = Boolean(value);
      if (next === enabled) return;
      const pose = controller.getServoAngles();
      physics.setDebugVisible(false);
      // 切换时清除旧物理速度、回到初始位置，并保留用户的全部目标角度。
      if (next) { physics.reset(); physics.controller.applyPose(pose); }
      else { kinematic.applyPose(pose); }
      enabled = next;
      model.visible = enabled;
      preview.visible = !enabled;
    },
    update(deltaMs, beforeStep) {
      if (enabled) physics.update(deltaMs, beforeStep);
      else beforeStep(Math.min(deltaMs, 100));
    },
    reset() {
      if (enabled) physics.reset();
      else kinematic.resetAllAngles();
    },
    getBodyPosition() {
      return enabled ? new Vector3().copy(physics.bindings[0].body.translation())
        : preview.getObjectByName(activeRobot.bodyNode).getWorldPosition(new Vector3());
    },
    dispose() {
      physics.dispose();
      preview.removeFromParent(); // 共享网格资源由主场景统一释放。
    },
  };
}
