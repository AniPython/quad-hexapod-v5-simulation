import { Vector3, Quaternion, MathUtils } from 'three';
import { activeRobot } from './robotProfile.js';

export const bodyServoOrder = activeRobot.legAssemblies.flatMap(({ name }) => [`${name}D`, `${name}U`]);
export function createBodyBasePose(z = 30) {
  if (!Number.isFinite(z) || z < 0 || z > 90 || z % 5 !== 0) throw new TypeError('基准高度 Z 必须为 0～90 度，步长 5 度');
  return Object.fromEntries(bodyServoOrder.map(name => [name, name.endsWith('D') ? z : 90]));
}
export const bodyBasePose = createBodyBasePose();
// Body geometry is stored in robot display coordinates (X right, Y forward, Z up).
// Quad CAD already gets its display-to-world rotation from rootQuaternion; the
// hexapod keeps display coordinates in its model, so convert them to Three.js
// world coordinates (X right, Y up, -Z forward) here.
const rotation = activeRobot.rootQuaternion
  ? new Quaternion().fromArray(activeRobot.rootQuaternion)
  : new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const center = activeRobot.id === 'quad'
  ? new Vector3(0.033, 0.04, 0.018600037)
  : new Vector3(...activeRobot.legAssemblies.reduce((sum, { name }) => {
    const [position] = activeRobot.pivotGeometry[`${name}U`];
    return sum.map((value, axis) => value + position[axis] / activeRobot.legAssemblies.length);
  }, [0, 0, 0]));
const up = new Vector3(0, 1, 0);

// Forward kinematics in metres, using the same calibrated axes and signs as the model.
export function bodyFootPosition(leg, pose) {
  const u = `${leg}U`, d = `${leg}D`;
  const [pu, au] = activeRobot.pivotGeometry[u], [pd, ad] = activeRobot.pivotGeometry[d];
  const angle = name => {
    const j = activeRobot.jointDefinitions.find(joint => joint.name === name);
    const direction = j.controlDirection ?? (name.endsWith('D') ? -1 : 1) * (name.startsWith('L') ? -1 : 1);
    return MathUtils.degToRad(direction * (pose[name] - j.home) + j.offset);
  };
  return new Vector3(...activeRobot.footPadCenters[leg]).sub(new Vector3(...pd))
    .applyAxisAngle(new Vector3(...ad).normalize(), angle(d)).add(new Vector3(...pd))
    .sub(new Vector3(...pu)).applyAxisAngle(new Vector3(...au).normalize(), angle(u))
    .add(new Vector3(...pu)).sub(center).applyQuaternion(rotation);
}

// X right, Y forward (scene -Z), R clockwise as seen from above.
// Two joints per leg cannot satisfy arbitrary 3D foot targets: report residuals.
export function solveBodyPose({ x = 0, y = 0, r = 0, z = 30, rx = 0, ry = 0 } = {}) {
  if (![x, y, r, rx, ry].every(Number.isFinite)) throw new TypeError('身体坐标必须是有限数值');
  const basePose = createBodyBasePose(z);
  const pose = { ...basePose };
  // Body axes: X = scene +X, Y = scene -Z, Z = scene +Y.
  // Fixed-axis RX, then RY, then clockwise RZ; transform feet by the inverse.
  const orientation = new Quaternion().setFromAxisAngle(up, -MathUtils.degToRad(r))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, -1), MathUtils.degToRad(ry)))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), MathUtils.degToRad(rx)));
  const inverseOrientation = orientation.invert();
  const targets = {};
  let maxError = 0;
  for (const { name: leg } of activeRobot.legAssemblies) {
    const target = bodyFootPosition(leg, basePose)
      .sub(new Vector3(x / 1000, 0, -y / 1000)).applyQuaternion(inverseOrientation);
    targets[leg] = target;
    const names = [`${leg}U`, `${leg}D`];
    for (let iteration = 0; iteration < 40; iteration++) {
      const p = bodyFootPosition(leg, pose), error = target.clone().sub(p);
      const jac = names.map(name => {
        const next = { ...pose, [name]: pose[name] + 0.05 };
        return bodyFootPosition(leg, next).sub(p).multiplyScalar(20);
      });
      const a = jac[0].lengthSq() + 1e-9, b = jac[0].dot(jac[1]), c = jac[1].lengthSq() + 1e-9;
      const e = jac[0].dot(error), f = jac[1].dot(error), det = a * c - b * b;
      const delta = [(c * e - b * f) / det, (a * f - b * e) / det];
      let improved = false;
      for (const scale of [1, 0.5, 0.25, 0.125]) {
        const next = { ...pose };
        names.forEach((name, i) => {
          const joint = activeRobot.jointDefinitions.find(item => item.name === name);
          next[name] = MathUtils.clamp(pose[name] + MathUtils.clamp(delta[i], -8, 8) * scale, joint.min, joint.max);
        });
        if (bodyFootPosition(leg, next).distanceToSquared(target) < error.lengthSq()) {
          Object.assign(pose, next); improved = true; break;
        }
      }
      if (!improved || error.length() < 1e-7) break;
    }
    maxError = Math.max(maxError, bodyFootPosition(leg, pose).distanceTo(target) * 1000);
  }
  return { pose, maxError, targets };
}
