// 面向用户的统一逻辑角度：增大上关节向前摆，增大下关节向上抬。
// 当前模型旧版左侧全部关节方向相反；此转换只用于旧文件迁移。
export const angleSpace = 'logical';
export function legacyPoseToLogical(pose) {
  return Object.fromEntries(Object.entries(pose).map(([name, angle]) => [name, name.startsWith('L') ? 180 - angle : angle]));
}

export function legacyOscillatorsToLogical(parameters, order) {
  return {
    period: [...parameters.period],
    amplitude: [...parameters.amplitude],
    offset: parameters.offset.map((value, i) => order[i].startsWith('L') ? -value : value),
    // 反转完整波形，同时反转中心偏移，保持原动作在模型中的运动不变。
    phase: parameters.phase.map((value, i) => order[i].startsWith('L') ? ((value % 360) + 540) % 360 : value),
  };
}
