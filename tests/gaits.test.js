import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, Group, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createTripodGait, gaitOptions, tripodGroups } from '../src/gaits.js';
import { poses } from '../src/poses.js';
import { validateKeyframes, sampleKeyframes, createTimeline } from '../src/timeline.js';
import { bindRobotJoints, legAssemblies } from '../src/joints.js';
import { createRobotPivots, createServoController } from '../src/servoController.js';
import { createLocomotion } from '../src/locomotion.js';
import { oscillatorGaits } from '../src/oscillatorGaits.js';
import { sampleOscillators } from '../src/oscillator.js';

test('六个三角步态为完整且首尾闭合的 1800ms 动作', () => {
  assert.deepEqual(tripodGroups.A, ['LF', 'RM', 'LB']);
  assert.deepEqual(tripodGroups.B, ['RF', 'LM', 'RB']);
  for (const { id } of gaitOptions) {
    const { keyframes } = createTripodGait(id);
    assert.equal(validateKeyframes(keyframes).length, 7);
    assert.deepEqual(keyframes.map(({ time }) => time), [0, 150, 750, 900, 1050, 1650, 1800]);
    assert.deepEqual(keyframes[0].servos, keyframes.at(-1).servos);
    keyframes[0].servos.LFU = 1;
    assert.notEqual(createTripodGait(id).keyframes[0].servos.LFU, 1);
  }
  assert.throws(() => createTripodGait('unknown'), /未知/);
});

test('振荡器侧行：实际六条腿侧向摆动、左右反向且周期闭合', async () => {
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  const center = leg => new Box3().setFromObject(model.getObjectByName(leg.lowerLimb), true).getCenter(new Vector3());
  for (const id of ['strafeLeft', 'strafeRight']) {
    const parameters = oscillatorGaits[id];
    assert.deepEqual(sampleOscillators(parameters, 0), sampleOscillators(parameters, 1800));
    controller.applyPose(sampleOscillators(parameters, 1350));
    const before = legAssemblies.map(center);
    controller.applyPose(sampleOscillators(parameters, 450));
    legAssemblies.forEach((leg, i) => {
      const delta = center(leg).sub(before[i]);
      const swing = tripodGroups.A.includes(leg.name) ? 1 : -1;
      assert.ok(delta.x * swing * (id === 'strafeLeft' ? -1 : 1) > 0.002, `${id} ${leg.name}`);
      assert.ok(Math.abs(delta.x) > Math.abs(delta.z) * 2);
    });
  }
});

test('横移循环、暂停、停止和 JSON 往返保留侧移，身体朝向不变', () => {
  const root = new Group();
  const camera = new PerspectiveCamera();
  const controls = { target: new Vector3() };
  const timeline = createTimeline({ applyPose: pose => pose }, { onRootMotion: createLocomotion(root, camera, controls) });
  for (const [id, sign] of [['strafeLeft', -1], ['strafeRight', 1]]) {
    timeline.replaceAction(createTripodGait(id));
    const json = timeline.exportJSON();
    timeline.importJSON(json);
    assert.equal(timeline.getState().rootMotion.lateralPerCycle, sign * 0.02);
    timeline.setLoop(true); timeline.play(); timeline.tick(2700);
    assert.ok(Math.abs(root.position.x - sign * 0.03) < 1e-10);
    assert.equal(root.position.z, 0); assert.equal(root.rotation.y, 0);
    timeline.pause(); timeline.tick(1800);
    assert.ok(Math.abs(root.position.x - sign * 0.03) < 1e-10);
    timeline.stop(); assert.equal(root.position.length(), 0);
    assert.throws(() => timeline.replaceAction({ ...createTripodGait(id), rootMotion: { distancePerCycle: 0, turnPerCycle: 0, lateralPerCycle: 'bad' } }));
    assert.equal(timeline.exportJSON(), json);
  }
});

test('全周期最多抬起一个三角组，换组前先落腿', () => {
  for (const { id } of gaitOptions) {
    const { keyframes } = createTripodGait(id);
    for (let time = 0; time <= 1800; time += 25) {
      const pose = sampleKeyframes(keyframes, time);
      const lifted = legAssemblies.map(({ name }) => name).filter((leg) => pose[`${leg}D`] !== poses.stand[`${leg}D`]);
      const expected = time > 0 && time < 900 ? tripodGroups.A : time > 900 && time < 1800 ? tripodGroups.B : [];
      assert.deepEqual(lifted.sort(), [...expected].sort());
      for (const leg of lifted) {
        assert.ok(pose[`${leg}D`] > poses.stand[`${leg}D`]);
      }
    }
  }
});

test('前后动作摆幅反向，左右转的全部上关节摆幅反向', () => {
  const forward = createTripodGait('forward').keyframes;
  const backward = createTripodGait('backward').keyframes;
  const left = createTripodGait('turnLeft').keyframes;
  const right = createTripodGait('turnRight').keyframes;
  forward.forEach((frame, i) => {
    for (const name of Object.keys(frame.servos)) {
      if (name.endsWith('U')) {
        assert.ok(Math.abs(frame.servos[name] + backward[i].servos[name] - 2 * poses.stand[name]) < 1e-9);
        assert.ok(Math.abs(left[i].servos[name] + right[i].servos[name] - 2 * poses.stand[name]) < 1e-9);
      } else {
        assert.equal(frame.servos[name], backward[i].servos[name]);
        assert.equal(left[i].servos[name], right[i].servos[name]);
      }
    }
  });
});

test('真实模型足部摆动方向与前后和转向一致，支撑腿反向划步', async () => {
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  const centerOf = (name) => new Box3().setFromObject(model.getObjectByName(name), true).getCenter(new Vector3());
  for (const { id } of gaitOptions) {
    const { keyframes } = createTripodGait(id);
    controller.applyPose(sampleKeyframes(keyframes, 150));
    const before = legAssemblies.map((leg) => centerOf(leg.lowerLimb));
    const body = centerOf('身体');
    controller.applyPose(sampleKeyframes(keyframes, 750));
    legAssemblies.forEach((leg, i) => {
      const delta = centerOf(leg.lowerLimb).sub(before[i]);
      const swing = tripodGroups.A.includes(leg.name) ? 1 : -1;
      if (id === 'forward' || id === 'backward') {
        assert.ok(delta.z * swing * (id === 'forward' ? -1 : 1) > 0.002, `${id} ${leg.name} 前后方向错误`);
      } else if (id.startsWith('strafe')) {
        assert.ok(delta.x * swing * (id === 'strafeLeft' ? -1 : 1) > 0.002, `${id} ${leg.name} 横移方向错误`);
        assert.ok(Math.abs(delta.x) > Math.abs(delta.z) * 2, `${id} ${leg.name} 应以侧向摆动为主`);
      } else {
        const r = before[i].clone().sub(body);
        const tangent = new Vector3(r.z, 0, -r.x).normalize();
        assert.ok(delta.dot(tangent) * swing * (id === 'turnLeft' ? 1 : -1) > 0.002, `${id} ${leg.name} 转向错误`);
      }
    });
  }
});

test('循环步态位移连续，暂停冻结，停止和拖动同时定位身体与关节', () => {
  let root;
  let current = poses.stand;
  const timeline = createTimeline({ getServoAngles: () => current, applyPose: (angles) => (current = angles) }, {
    onRootMotion: (motion) => { root = motion; },
  });
  timeline.replaceAction(createTripodGait('forward'));
  timeline.setLoop(true);
  timeline.play();
  timeline.tick(1800);
  assert.equal(timeline.getState().time, 0);
  assert.equal(timeline.getState().cycles, 1);
  assert.equal(root.distance, 0.03);
  timeline.tick(900);
  assert.equal(root.distance, 0.045);
  timeline.pause();
  timeline.tick(2000);
  assert.equal(root.distance, 0.045);
  timeline.stop();
  assert.deepEqual(root, { distance: 0, turn: 0 });
  timeline.seek(900);
  assert.equal(root.distance, 0.015);
  timeline.replaceAction(createTripodGait('turnLeft'));
  timeline.play();
  timeline.setSpeed(2);
  timeline.tick(450);
  assert.deepEqual(root, { distance: 0, turn: 10 });
  const json = timeline.exportJSON();
  timeline.importJSON(json);
  assert.deepEqual(timeline.getState().rootMotion, { distancePerCycle: 0, turnPerCycle: 20 });
  assert.throws(() => timeline.replaceAction({ keyframes: [], rootMotion: { distancePerCycle: 'bad', turnPerCycle: 0 } }), /身体运动参数/);
  assert.equal(timeline.exportJSON(), json);
  timeline.replaceKeyframes([{ time: 0, servos: poses.stand }]);
  assert.equal(timeline.getState().rootMotion, null);
  assert.deepEqual(root, { distance: 0, turn: 0 });
});

test('运动学前后位移与左右转向正确，相机跟随保留观察偏移', () => {
  const root = new Group();
  const camera = new PerspectiveCamera();
  camera.position.set(1, 2, 3);
  const controls = { target: new Vector3(0, 0.1, 0) };
  const initialOffset = camera.position.clone().sub(controls.target);
  const update = createLocomotion(root, camera, controls);
  update({ distance: 0.06, turn: 0 });
  assert.equal(root.position.z, -0.06);
  update({ distance: -0.03, turn: 0 });
  assert.equal(root.position.z, 0.03);
  update({ distance: 0, turn: 20 });
  assert.ok(root.rotation.y > 0);
  update({ distance: 0, turn: -20 });
  assert.ok(root.rotation.y < 0);
  assert.ok(camera.position.clone().sub(controls.target).distanceTo(initialOffset) < 1e-10);
  update({ distance: 0, turn: 0 });
  assert.equal(root.position.length(), 0);
  assert.equal(root.rotation.y, 0);
});
