import { Vector3, Quaternion, MathUtils } from 'three';
import { quad } from './robots/quad.js';

export const bodyServoOrder = ['LFD', 'LFU', 'RFU', 'RFD', 'LBD', 'LBU', 'RBU', 'RBD'];
export function createBodyBasePose(z = 30) {
  if (!Number.isFinite(z) || z < 0 || z > 90 || z % 5 !== 0) throw new TypeError('基准高度 Z 必须为 0～90 度，步长 5 度');
  return Object.fromEntries(bodyServoOrder.map(name => [name, name.endsWith('D') ? z : 90]));
}
export const bodyBasePose = createBodyBasePose();
const rotation = new Quaternion().fromArray(quad.rootQuaternion);
const center = new Vector3(0.033, 0.04, 0.018600037);
const up = new Vector3(0, 1, 0);

// Forward kinematics in metres, using the same calibrated axes and signs as the model.
export function bodyFootPosition(leg, pose) {
  const u = `${leg}U`, d = `${leg}D`;
  const [pu, au] = quad.pivotGeometry[u], [pd, ad] = quad.pivotGeometry[d];
  const angle = name => {
    const j = quad.jointDefinitions.find(joint => joint.name === name);
    return MathUtils.degToRad(j.controlDirection * (pose[name] - j.home) + j.offset);
  };
  return new Vector3(...quad.footPadCenters[leg]).sub(new Vector3(...pd))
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
  for (const { name: leg } of quad.legAssemblies) {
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
        names.forEach((name, i) => { next[name] = MathUtils.clamp(pose[name] + MathUtils.clamp(delta[i], -8, 8) * scale, 0, 180); });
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
