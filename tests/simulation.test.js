import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Scene, Group, Box3 } from 'three';
import { initPhysics } from '../src/physics.js';
import { createSimulation } from '../src/simulation.js';
import { createRobotPivots } from '../src/servoController.js';
import { bindRobotJoints, bodyAttachments } from '../src/joints.js';
import { poses } from '../src/poses.js';
import { createTimeline } from '../src/timeline.js';

test('切换物理与直接预览：保留目标及时间轴，关闭物理不积分，重新开启可驱动关节', async () => {
  await initPhysics();
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const scene = new Scene(), root = new Group(); scene.add(root); root.add(model);
  createRobotPivots(model, bindRobotJoints(model));
  root.position.y = -new Box3().setFromObject(root, true).min.y;
  const sim = createSimulation(model, scene);
  try {
    const controller = sim.controller;
    const timeline = createTimeline(controller);
    timeline.replaceKeyframes([{time: 0, servos: poses.stand}, {time: 1000, servos: poses.lieDown}]);
    const saved = timeline.exportJSON();
    for (let repeat = 0; repeat < 3; repeat++) {
      controller.applyPose(poses.stand);
      sim.physics.setDebugVisible(true);
      sim.setEnabled(false);
      assert.deepEqual(controller.getServoAngles(), poses.stand);
      assert.equal(sim.physics.debug.visible, false);
      assert.equal(model.visible, false);
      const body = sim.physics.bindings[0].body;
      const frozen = {...body.translation()};
      controller.setServoAngle('LFU', 120);
      assert.equal(controller.getActualAngles().LFU, 120);
      const preview = root.getObjectByName('KinematicPreview');
      assert.ok(preview.visible);
      assert.ok(Math.abs(new Box3().setFromObject(preview, true).min.y) < 1e-7);
      bodyAttachments.forEach(name => assert.ok(preview.getObjectByName(name)));
      timeline.play();
      sim.update(100, ms => timeline.tick(ms));
      assert.equal(timeline.getState().time, 100);
      assert.deepEqual({...body.translation()}, frozen);
      timeline.pause();
      const targets = controller.getServoAngles();
      sim.setEnabled(true);
      assert.deepEqual(controller.getServoAngles(), targets);
      assert.equal(model.visible, true);
      assert.equal(preview.visible, false);
      assert.equal(timeline.exportJSON(), saved);
      for (let i = 0; i < 60; i++) sim.update(1000/120, () => {});
      assert.notDeepEqual({...body.translation()}, frozen);
      sim.reset();
      assert.ok(Object.values(controller.getServoAngles()).every(angle => angle === 90));
      timeline.stop();
    }
  } finally { sim.dispose(); }
  assert.equal(root.getObjectByName('KinematicPreview'), undefined);
});
