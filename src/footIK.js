import { Vector3, MathUtils } from 'three';

// Coordinates in metres in the unrotated model root; UI uses hip-relative mm.
export function footPosition(robot, leg, pose) {
  const u = `${leg}U`, d = `${leg}D`;
  const [pu, au] = robot.pivotGeometry[u], [pd, ad] = robot.pivotGeometry[d];
  const angle = name => {
    const j = robot.jointDefinitions.find(j => j.name === name);
    const sign = j.controlDirection ?? (name.endsWith('D') ? -1 : 1) * (name.startsWith('L') ? -1 : 1);
    return MathUtils.degToRad(sign * (pose[name] - j.home) + j.offset);
  };
  return new Vector3(...robot.footPadCenters[leg]).sub(new Vector3(...pd))
    .applyAxisAngle(new Vector3(...ad).normalize(), angle(d)).add(new Vector3(...pd))
    .sub(new Vector3(...pu)).applyAxisAngle(new Vector3(...au).normalize(), angle(u)).add(new Vector3(...pu));
}

export function solveFootPosition(robot, leg, target, initialPose) {
  if (![target.x, target.y, target.z].every(Number.isFinite)) throw new Error('足尖坐标必须为有限数值');
  const pose = { ...initialPose }, names = [`${leg}U`, `${leg}D`];
  for (let iteration = 0; iteration < 80; iteration++) {
    const point = footPosition(robot, leg, pose), error = target.clone().sub(point);
    if (error.length() < 1e-7) break;
    const jac = names.map(name => footPosition(robot, leg, { ...pose, [name]: pose[name] + 0.05 }).sub(point).multiplyScalar(20));
    const a = jac[0].lengthSq() + 1e-9, b = jac[0].dot(jac[1]), c = jac[1].lengthSq() + 1e-9;
    const e = jac[0].dot(error), f = jac[1].dot(error), det = a * c - b * b;
    const delta = [(c * e - b * f) / det, (a * f - b * e) / det];
    let improved = false;
    for (const scale of [1, 0.5, 0.25, 0.125]) {
      const next = { ...pose };
      names.forEach((name, i) => {
        const joint = robot.jointDefinitions.find(j => j.name === name);
        next[name] = MathUtils.clamp(pose[name] + MathUtils.clamp(delta[i], -10, 10) * scale, joint.min, joint.max);
      });
      if (footPosition(robot, leg, next).distanceToSquared(target) < error.lengthSq()) {
        Object.assign(pose, next); improved = true; break;
      }
    }
    if (!improved) break;
  }
  return { pose, error: footPosition(robot, leg, pose).distanceTo(target) * 1000 };
}
