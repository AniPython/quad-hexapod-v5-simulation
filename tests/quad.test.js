import test from 'node:test';
import { Worker } from 'node:worker_threads';

// 每个检查在独立模块环境选择四足，避免影响 --test-isolation=none 下的六足测试。
const setup = `
  const assert = (await import('node:assert/strict')).default;
  const { readFile } = await import('node:fs/promises');
  const { Box3, Group, Scene, Vector3 } = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  globalThis.location = { search: '?robot=quad' };
  const base = ${JSON.stringify(new URL('../', import.meta.url).href)};
  const load = name => import(new URL('src/' + name + '.js', base));
  const { activeRobot, prepareRobotModel, resolveRobotId, robotStorageKey } = await load('robotProfile');
  const { bindRobotJoints, legAssemblies } = await load('joints');
  const { robotConfig } = await load('robotConfig');
  const { createRobotPivots, createServoController } = await load('servoController');
  const { poses } = await load('poses');
  const { createPhysicalTripodGait } = await load('physicalTripod');
  const { createTimeline, validateKeyframes, sampleKeyframes } = await load('timeline');
  const { createOscillator, validateOscillatorParameters, sampleOscillators } = await load('oscillator');
  const { oscillatorGaits, oscillatorServoOrder } = await load('oscillatorGaits');
  const bytes = await readFile(new URL('public/models/quad.glb', base));
  const model = prepareRobotModel((await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene);
  const nearMatrix = (a, b) => a.elements.forEach((v, i) => assert.ok(Math.abs(v - b.elements[i]) < 1e-7));
  const foot = leg => new Vector3(...activeRobot.footPadCenters[leg.name]).applyMatrix4(model.getObjectByName(leg.lowerLimb).matrixWorld);
`;

function check(body) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(`(async () => { ${setup}\n${body}\n })().catch(error => { throw error; });`, { eval: true });
    worker.on('error', reject);
    worker.on('exit', code => code === 0 ? resolve() : reject(new Error(`四足检查退出码 ${code}`)));
  });
}

test('四足：CAD 前左上转换、八舵机绑定及原始装配保持正确', () => check(`
  assert.equal(activeRobot.id, 'quad');
  assert.equal(resolveRobotId('?robot=unknown'), 'quad');
  assert.equal(resolveRobotId('?robot=__proto__'), 'quad');
  assert.equal(robotStorageKey('temporary-gait'), 'ani-robot-simulation.temporary-gait.quad.v1');
  const root = model.getObjectByName('STEP_Root');
  for (const [axis, expected] of [[[1,0,0],[0,0,-1]], [[0,1,0],[-1,0,0]], [[0,0,1],[0,1,0]]]) {
    assert.ok(new Vector3(...axis).transformDirection(root.matrixWorld).distanceTo(new Vector3(...expected)) < 1e-10);
  }
  const bindings = bindRobotJoints(model);
  assert.equal(bindings.size, 8);
  const center = new Box3().setFromObject(model.getObjectByName('body'), true).getCenter(new Vector3());
  for (const leg of legAssemblies) {
    const p = new Box3().setFromObject(bindings.get(leg.name + 'U').object, true).getCenter(new Vector3());
    assert.ok(leg.name.startsWith('L') ? p.x < center.x : p.x > center.x);
    assert.ok(leg.name.endsWith('F') ? p.z < center.z : p.z > center.z);
  }
  const before = [];
  model.traverse(node => { if (node.isMesh) before.push([node, node.matrixWorld.clone()]); });
  createRobotPivots(model, bindings);
  const controller = createServoController(model);
  model.updateWorldMatrix(true, true);
  before.forEach(([node, matrix]) => nearMatrix(node.matrixWorld, matrix));
  for (const [name, binding] of bindings) {
    controller.resetAllAngles();
    controller.setServoAngle(name, 110);
    model.updateWorldMatrix(true, true);
    for (const [node, matrix] of before) {
      if (binding.assembly.movingParts.includes(node)) assert.ok(!node.matrixWorld.equals(matrix));
      else nearMatrix(node.matrixWorld, matrix);
    }
  }
  controller.resetAllAngles();
  model.updateWorldMatrix(true, true);
  before.forEach(([node, matrix]) => nearMatrix(node.matrixWorld, matrix));
`));

test('四足：所有轴心位于真实舵机输出端，站立区的控制方向一致', () => check(`
  const bindings = bindRobotJoints(model);
  for (const [name, config] of Object.entries(robotConfig)) {
    const vertices = bindings.get(name).object.geometry.getAttribute('position');
    const center = new Vector3(...config.pivotPosition), axis = new Vector3(...config.pivotAxis);
    let samples = 0;
    for (let i = 0; i < vertices.count; i++) {
      const delta = new Vector3().fromBufferAttribute(vertices, i).sub(center);
      if (Math.abs(delta.dot(axis)) < 2e-6 && Math.min(Math.abs(delta.length() - .0025), Math.abs(delta.length() - .00075)) < 2e-6) samples++;
    }
    assert.ok(samples >= 20, name + ' 输出轴圆心/方向不匹配，样本 ' + samples);
  }
  createRobotPivots(model, bindings);
  const controller = createServoController(model);
  for (const pose of Object.values(poses)) { assert.equal(Object.keys(pose).length, 8); controller.applyPose(pose); }
  for (const leg of legAssemblies) {
    for (const suffix of ['U', 'D']) {
      controller.applyPose(poses.stand);
      const name = leg.name + suffix;
      controller.setServoAngle(name, poses.stand[name] + 10);
      const more = foot(leg);
      controller.setServoAngle(name, poses.stand[name] - 10);
      const less = foot(leg);
      assert.ok(suffix === 'U' ? more.z < less.z - .001 : more.y > less.y + .001, name + ' 方向不正确');
    }
  }
`));

test('四足：关键帧/振荡器为八舵机，对角相位独立且文件不能跨型号误载', () => check(`
  createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  const timeline = createTimeline(controller), oscillator = createOscillator(controller);
  assert.deepEqual(oscillatorServoOrder, ['LFD','LFU','RFU','RFD','LBD','LBU','RBU','RBD']);
  for (const id of Object.keys(oscillatorGaits)) {
    const action = createPhysicalTripodGait(id);
    validateKeyframes(action.keyframes);
    assert.deepEqual(action.keyframes[0].servos, action.keyframes.at(-1).servos);
    timeline.replaceAction(action); timeline.play(); timeline.tick(400); timeline.pause();
    const keyJSON = timeline.exportJSON();
    assert.equal(JSON.parse(keyJSON).robot, 'quad');
    timeline.importJSON(keyJSON); assert.equal(timeline.exportJSON(), keyJSON);
    validateOscillatorParameters(oscillatorGaits[id]);
    oscillator.setParameters(oscillatorGaits[id]);
    const phases = Object.fromEntries(oscillatorServoOrder.map((name, i) => [name, oscillatorGaits[id].phase[i]]));
    assert.equal(phases.LFD, phases.RBD); assert.equal(phases.RFD, phases.LBD);
    assert.equal(Math.abs(phases.LFD - phases.LBD), 180);
    const oscJSON = oscillator.exportJSON();
    oscillator.importJSON(oscJSON); assert.equal(oscillator.exportJSON(), oscJSON);
    for (const [player, json] of [[timeline, keyJSON], [oscillator, oscJSON]]) {
      for (const robot of ['hexapod', 'unknown', null, undefined]) {
        assert.throws(() => player.importJSON(JSON.stringify({ ...JSON.parse(json), robot })), /型号/);
        assert.equal(player.exportJSON(), json);
      }
    }
    for (const time of [0, 250, 900, 1500, 1800]) {
      controller.applyPose(sampleOscillators(oscillatorGaits[id], time));
      controller.applyPose(sampleKeyframes(action.keyframes, time));
    }
  }
  assert.throws(() => validateOscillatorParameters({ ...oscillatorGaits.forward, period: Array(12).fill(1800) }), /8 位/);
`));

test('四足：真实物理建立九刚体、八关节、四脚垫，Logo 固定且模式切换保留目标', () => check(`
  const { initPhysics } = await load('physics');
  const { createSimulation } = await load('simulation');
  await initPhysics();
  const scene = new Scene(), root = new Group(); scene.add(root); root.add(model);
  createRobotPivots(model, bindRobotJoints(model));
  root.position.y -= new Box3().setFromObject(root, true).min.y;
  root.updateWorldMatrix(true, true);
  const simulation = createSimulation(model, scene), physics = simulation.physics;
  try {
    assert.equal(physics.bindings.length, 9);
    assert.equal(physics.world.impulseJoints.len(), 8);
    assert.equal(physics.feet.size, 4);
    assert.equal(physics.robotColliderCount, 22);
    assert.equal(physics.world.colliders.len(), 23);
    assert.throws(() => simulation.controller.applyPose({ LFU: 90 }), /8 个舵机/);
    const chassis = model.getObjectByName('body'), logo = model.getObjectByName('Logo');
    const relative = () => { model.updateWorldMatrix(true, true); return chassis.matrixWorld.clone().invert().multiply(logo.matrixWorld); };
    const before = relative();
    assert.equal(logo.parent, physics.bindings[0].visual);
    simulation.controller.applyPose(poses.stand);
    for (let i = 0; i < 240; i++) simulation.update(1000 / 120, () => {});
    nearMatrix(relative(), before);
    assert.ok(physics.getFootContacts().length >= 3);
    const up = new Vector3(0, 0, 1).applyQuaternion(physics.bindings[0].visual.getWorldQuaternion(new (await import('three')).Quaternion()));
    assert.ok(up.y > .9, '站立机身应保持直立');
    simulation.setEnabled(false);
    assert.deepEqual(simulation.controller.getServoAngles(), poses.stand);
    simulation.controller.applyPose(poses.liftLeftFront);
    assert.ok(simulation.getBodyPosition().toArray().every(Number.isFinite));
    simulation.setEnabled(true);
    assert.deepEqual(simulation.controller.getServoAngles(), poses.liftLeftFront);
    for (let i = 0; i < 60; i++) simulation.update(1000 / 120, () => {});
    nearMatrix(relative(), before);
  } finally { simulation.dispose(); }
`));

test('四足：六种关键帧步态在真实地面上连续三周期保持直立并向目标方向运动', () => check(`
  const { initPhysics, createRobotPhysics } = await load('physics');
  const { Quaternion } = await import('three');
  await initPhysics();
  for (const id of Object.keys(oscillatorGaits)) {
    const robot = model.clone(true), scene = new Scene(), root = new Group();
    scene.add(root); root.add(robot);
    createRobotPivots(robot, bindRobotJoints(robot));
    root.position.y -= new Box3().setFromObject(root, true).min.y;
    root.updateWorldMatrix(true, true);
    const physics = createRobotPhysics(robot, scene);
    try {
      physics.controller.applyPose(poses.stand);
      for (let i = 0; i < 240; i++) physics.update(1000 / 120);
      const start = { ...physics.bindings[0].body.translation() };
      const action = createPhysicalTripodGait(id);
      for (let i = 0; i < 648; i++) {
        physics.controller.applyPose(sampleKeyframes(action.keyframes, (i * 1000 / 120) % 1800));
        physics.update(1000 / 120);
      }
      const end = physics.bindings[0].body.translation();
      const q = new Quaternion().copy(physics.bindings[0].body.rotation());
      assert.ok(new Vector3(0, 0, 1).applyQuaternion(q).y > .9, id + ' 机身倾倒');
      assert.ok(physics.getFootContacts().length >= 2, id + ' 失去支撑');
      if (id === 'forward') assert.ok(end.z < start.z - .02);
      if (id === 'backward') assert.ok(end.z > start.z + .02);
      if (id === 'strafeLeft') assert.ok(end.x < start.x - .01);
      if (id === 'strafeRight') assert.ok(end.x > start.x + .01);
      const front = new Vector3(1, 0, 0).applyQuaternion(q);
      const yaw = Math.atan2(-front.x, -front.z);
      if (id === 'turnLeft') assert.ok(yaw > .2);
      if (id === 'turnRight') assert.ok(yaw < -.2);
    } finally { physics.dispose(); }
  }
`));

test('四足：六种振荡器步态连续播放时下关节无持续高频抖动且准确跟随目标', () => check(`
  const { initPhysics, createRobotPhysics } = await load('physics');
  await initPhysics();
  for (const id of Object.keys(oscillatorGaits)) {
    const robot = model.clone(true), scene = new Scene(), root = new Group();
    scene.add(root); root.add(robot);
    createRobotPivots(robot, bindRobotJoints(robot));
    root.position.y -= new Box3().setFromObject(root, true).min.y;
    root.updateWorldMatrix(true, true);
    const physics = createRobotPhysics(robot, scene);
    try {
      physics.controller.applyPose(poses.stand);
      for (let i = 0; i < 240; i++) physics.update(1000 / 120);
      const oscillator = createOscillator(physics.controller);
      oscillator.setParameters(oscillatorGaits[id]);
      oscillator.play();
      const names = ['LFD', 'LBD', 'RFD', 'RBD'];
      const samples = Object.fromEntries(names.map(name => [name, { ripples: [], errors: [] }]));
      let previous, previousDelta;
      // 四个完整周期，跳过首周期的姿态过渡；量度真实物理角度，不平滑显示数据。
      for (let i = 0; i < 864; i++) {
        physics.update(1000 / 120, ms => oscillator.tick(ms));
        const actual = physics.controller.getActualAngles(), target = physics.controller.getServoAngles();
        const delta = Object.fromEntries(names.map(name => [name, actual[name] - (previous?.[name] ?? actual[name])]));
        if (i >= 216) for (const name of names) {
          samples[name].ripples.push(Math.abs(delta[name] - previousDelta[name]));
          samples[name].errors.push(actual[name] - target[name]);
        }
        previous = actual; previousDelta = delta;
      }
      for (const name of names) {
        const { ripples, errors } = samples[name];
        ripples.sort((a, b) => a - b);
        const p95 = ripples[Math.floor(ripples.length * .95)];
        const rms = Math.sqrt(errors.reduce((sum, value) => sum + value * value, 0) / errors.length);
        // 允许真实落脚冲击的少数尖峰，但不能出现逐步交替过冲，也不能靠迟滞消除抖动。
        assert.ok(p95 < .4, id + ' ' + name + ' 高频角度跳动 p95=' + p95);
        assert.ok(rms < 2, id + ' ' + name + ' 目标跟随误差 RMS=' + rms);
      }
      assert.equal(physics.controller.getServoAngles().LFD, sampleOscillators(oscillatorGaits[id], oscillator.getState().time).LFD);
    } finally { physics.dispose(); }
  }
`));


test('身体 IK：基准、脚端几何、误差与限位', () => check(`
  const { bodyBasePose, bodyServoOrder, bodyFootPosition, solveBodyPose } = await load('bodyIK');
  assert.deepEqual(bodyServoOrder.map(name => bodyBasePose[name]), [30,90,90,30,30,90,90,30]);
  const zero = solveBodyPose();
  assert.deepEqual(zero.pose, bodyBasePose);
  assert.ok(zero.maxError < 1e-8);
  const markers = legAssemblies.map(leg => {
    const marker = new Group();
    marker.position.copy(model.getObjectByName(activeRobot.rootNode).localToWorld(new Vector3(...activeRobot.footPadCenters[leg.name])));
    model.add(marker);
    model.getObjectByName(leg.lowerLimb).attach(marker);
    return [leg.name, marker];
  });
  createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  const center = new Vector3(0.033, 0.04, 0.018600037).applyQuaternion(model.getObjectByName(activeRobot.rootNode).quaternion);
  for (const command of [{x:0,y:0,r:0}, {x:10,y:-5,r:8}, {x:-30,y:30,r:-25}]) {
    const result = solveBodyPose(command);
    controller.applyPose(result.pose);
    model.updateWorldMatrix(true, true);
    let error = 0;
    for (const [leg, marker] of markers) {
      const computed = bodyFootPosition(leg, result.pose);
      assert.ok(marker.getWorldPosition(new Vector3()).sub(center).distanceTo(computed) < 1e-7);
      const target = result.targets[leg];
      assert.ok(computed.distanceTo(target) <= bodyFootPosition(leg, bodyBasePose).distanceTo(target) + 1e-9);
      error = Math.max(error, computed.distanceTo(target) * 1000);
    }
    assert.ok(Math.abs(error - result.maxError) < 1e-8);
    assert.ok(Object.values(result.pose).every(angle => Number.isFinite(angle) && angle >= 0 && angle <= 180));
  }
  assert.throws(() => solveBodyPose({ x: NaN }));
`));


test('身体姿态帧：类型转换、UUID、复制移动、撤销、保存恢复与复位', () => check(`
  const { createMotionEditor } = await load('motionEditor');
  const { bodyBasePose, solveBodyPose } = await load('bodyIK');
  let current = { ...bodyBasePose };
  const timeline = createTimeline({ getServoAngles: () => ({ ...current }), applyPose: pose => (current = { ...pose }) });
  timeline.replaceAction({ name: '两种帧', keyframes: [{ time: 0, servos: current }] });
  const editor = createMotionEditor(timeline);
  editor.navigate(0);
  const actionId = timeline.getState().id, frameId = timeline.getState().keyframes[0].id;
  assert.equal(editor.getState().draft.editMode, 'servo');
  editor.setFrameMode('body');
  assert.equal(editor.getState().draft.editMode, 'body');
  assert.deepEqual(current, bodyBasePose);
  const xyz = { x: 9.5, y: -6.2, r: 4.1, z: 30, rx: 7, ry: -9 };
  editor.beforePoseEdit(); current = solveBodyPose(xyz).pose; editor.poseEdited(xyz); editor.endGesture();
  assert.equal(editor.getState().dirty, true);
  editor.apply();
  assert.deepEqual(timeline.getState().keyframes[0].bodyPose, xyz);
  assert.equal(timeline.getState().keyframes[0].id, frameId);
  editor.copy(); editor.navigate(500); editor.paste();
  const copied = timeline.getState().keyframes[1];
  assert.notEqual(copied.id, frameId);
  assert.equal(copied.editMode, 'body');
  assert.deepEqual(copied.bodyPose, xyz);
  editor.move(500, 700, false, { preservePlayhead: true });
  assert.equal(timeline.getState().keyframes[1].id, copied.id);
  assert.deepEqual(editor.getState().draft.bodyPose, xyz);
  editor.move(700, 1000, true, { preservePlayhead: true });
  assert.notEqual(timeline.getState().keyframes[2].id, copied.id);
  assert.equal(editor.getState().draft.editMode, 'body');
  editor.navigate(0);
  const bodyAngles = { ...current };
  assert.throws(() => editor.saveFramePose(bodyBasePose), /不能直接修改/);
  editor.setFrameMode('servo');
  assert.deepEqual(current, bodyAngles);
  assert.deepEqual(editor.getState().draft.bodyPose, { x: 0, y: 0, r: 0, z: 30, rx: 0, ry: 0 });
  editor.undo();
  assert.equal(editor.getState().draft.editMode, 'body');
  assert.deepEqual(editor.getState().draft.bodyPose, xyz);
  editor.redo(); editor.setFrameMode('body');
  assert.deepEqual(current, bodyBasePose);
  assert.deepEqual(editor.getState().draft.bodyPose, { x: 0, y: 0, r: 0, z: 30, rx: 0, ry: 0 });
  editor.navigate(700); editor.resetBodyFrame();
  assert.deepEqual(current, solveBodyPose({ z: 30 }).pose);
  assert.deepEqual(editor.getState().draft.bodyPose, { x: 0, y: 0, r: 0, z: 30, rx: 0, ry: 0 });
  editor.undo();
  assert.deepEqual(editor.getState().draft.bodyPose, xyz);
  const json = timeline.exportJSON();
  timeline.importJSON(json); editor.reset(); editor.navigate(700);
  assert.equal(timeline.getState().id, actionId);
  assert.equal(timeline.getState().keyframes[1].id, copied.id);
  assert.deepEqual(editor.getState().draft.bodyPose, xyz);
  assert.deepEqual(current, bodyAngles);
  const invalid = JSON.parse(json);
  invalid.keyframes[1].id = invalid.keyframes[0].id;
  assert.throws(() => timeline.importJSON(JSON.stringify(invalid)), /UUID 重复/);
  assert.equal(timeline.exportJSON(), json);
  invalid.keyframes[1].id = copied.id;
  invalid.keyframes[1].bodyPose.x = 51;
  assert.throws(() => timeline.importJSON(JSON.stringify(invalid)), /坐标无效/);
  assert.equal(timeline.exportJSON(), json);
`));

 test('动态基准高度：全范围、固定上肢、偏移目标和旧帧兼容', () => check(`
  const { createBodyBasePose, bodyFootPosition, solveBodyPose } = await load('bodyIK');
  const { frameMetadata } = await load('frameMetadata');
  assert.equal(frameMetadata({ editMode: 'body', bodyPose: { x: 0, y: 0, r: 0 } }).bodyPose.z, 45);
  for (const x of [-50, 50]) {
    assert.equal(frameMetadata({ editMode: 'body', bodyPose: { x, y: -x, r: 25, z: 30 } }).bodyPose.x, x);
  }
  for (let z = 0; z <= 90; z += 5) {
    const base = createBodyBasePose(z);
    assert.deepEqual(Object.values(base), [z,90,90,z,z,90,90,z]);
    assert.deepEqual(solveBodyPose({ z }).pose, base);
    const result = solveBodyPose({ z, x: 5 });
    for (const leg of ['LF', 'RF', 'LB', 'RB']) {
      const expected = bodyFootPosition(leg, base); expected.x -= 0.005;
      assert.ok(result.targets[leg].distanceTo(expected) < 1e-10);
    }
  }
  for (const z of [-5, 95, 42, NaN]) {
    assert.throws(() => solveBodyPose({ z }));
    assert.throws(() => frameMetadata({ editMode: 'body', bodyPose: { x: 0, y: 0, r: 0, z } }));
  }
`));

 test('身体旋转：逆变换顺序、动态高度和旧帧兼容', () => check(`
  const { createBodyBasePose, bodyFootPosition, solveBodyPose } = await load('bodyIK');
  const { frameMetadata } = await load('frameMetadata');
  const legacy = frameMetadata({ editMode: 'body', bodyPose: { x: 0, y: 0, r: 8, z: 30 } });
  assert.equal(legacy.bodyPose.rx, 0); assert.equal(legacy.bodyPose.ry, 0);
  for (const command of [{rx: 12, ry: 0, r: 0}, {rx: 0, ry: -15, r: 0}, {rx: 10, ry: -8, r: 13}]) {
    for (const z of [10, 30, 60, 90]) {
      const result = solveBodyPose({ ...command, z, x: 7, y: -4 });
      for (const leg of ['LF', 'RF', 'LB', 'RB']) {
        const expected = bodyFootPosition(leg, createBodyBasePose(z)).sub(new Vector3(.007, 0, .004))
          .applyAxisAngle(new Vector3(0,1,0), command.r * Math.PI / 180)
          .applyAxisAngle(new Vector3(0,0,-1), -command.ry * Math.PI / 180)
          .applyAxisAngle(new Vector3(1,0,0), -command.rx * Math.PI / 180);
        assert.ok(result.targets[leg].distanceTo(expected) < 1e-10);
      }
      assert.ok(Number.isFinite(result.maxError));
      assert.ok(Object.values(result.pose).every(a => a >= 0 && a <= 180));
    }
  }
  for (const key of ['rx', 'ry']) {
    assert.throws(() => solveBodyPose({ [key]: NaN }));
    for (const value of [NaN, 26, -26]) assert.throws(() => frameMetadata({editMode: 'body', bodyPose: {...legacy.bodyPose, [key]: value}}));
  }
`));
