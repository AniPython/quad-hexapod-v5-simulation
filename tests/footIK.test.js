import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { quad } from '../src/robots/quad.js';
import { hexapod } from '../src/robots/hexapod.js';
import { footPosition, solveFootPosition } from '../src/footIK.js';
for (const robot of [quad, hexapod]) {
  for (const { name: leg } of robot.legAssemblies) {
    test(`${robot.id} ${leg}: reachable foot targets and isolated leg edits`, () => {
      for (const [upper, lower] of [[65, 40], [110, 70], [90, 90], [130, 120]]) {
        const desired = { ...robot.stand, [`${leg}U`]: upper, [`${leg}D`]: lower };
        const target = footPosition(robot, leg, desired);
        const result = solveFootPosition(robot, leg, target, robot.stand);
        assert.ok(result.error < 0.1, `residual ${result.error}`);
        for (const name of Object.keys(robot.stand)) if (!name.startsWith(leg)) assert.equal(result.pose[name], robot.stand[name]);
      }
    });
  }
  test(`${robot.id}: unreachable target remains finite and inside limits`, () => {
    const result = solveFootPosition(robot, 'LF', new Vector3(5, 5, 5), robot.stand);
    assert.ok(result.error > 1000);
    for (const j of robot.jointDefinitions) assert.ok(Number.isFinite(result.pose[j.name]) && result.pose[j.name] >= j.min && result.pose[j.name] <= j.max);
    assert.throws(() => solveFootPosition(robot, 'LF', new Vector3(NaN, 0, 0), robot.stand));
  });
}
