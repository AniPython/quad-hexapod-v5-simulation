import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { displayToWorld, worldToDisplay, footToDisplay, displayToFoot } from '../src/displayCoordinates.js';
import { robotProfiles } from '../src/robotProfile.js';
import { footPosition, solveFootPosition } from '../src/footIK.js';

test('Z 显示轴指向 Three.js 高度方向，XY 保持右手地面坐标', () => {
  const x = displayToWorld(new Vector3(1, 0, 0));
  const y = displayToWorld(new Vector3(0, 1, 0));
  const z = displayToWorld(new Vector3(0, 0, 1));
  assert.deepEqual(z.toArray(), [0, 1, -0]);
  assert.ok(x.clone().cross(y).distanceTo(z) < 1e-10);
  assert.ok(worldToDisplay(displayToWorld(new Vector3(2, 3, 4))).distanceTo(new Vector3(2, 3, 4)) < 1e-10);
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  assert.ok(new Vector3(0, 0, 1).applyQuaternion(rotation).distanceTo(z) < 1e-10);
});

test('四足和六足足尖显示坐标往返不改变目标，仍能求解原位置', () => {
  for (const robot of Object.values(robotProfiles)) {
    for (const leg of robot.legAssemblies) {
      const hip = new Vector3(...robot.pivotGeometry[`${leg.name}U`][0]);
      const target = footPosition(robot, leg.name, robot.stand);
      const display = footToDisplay(robot, target.clone().sub(hip));
      const restored = displayToFoot(robot, display).add(hip);
      assert.ok(restored.distanceTo(target) < 1e-10);
      assert.ok(solveFootPosition(robot, leg.name, restored, robot.stand).error < 0.01);
    }
  }
  assert.deepEqual(footToDisplay(robotProfiles.quad, new Vector3(2, 3, 4)).toArray(), [-3, 2, 4]);
});
