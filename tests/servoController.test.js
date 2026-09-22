import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Group, MathUtils, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindRobotJoints } from '../src/joints.js';
import { robotConfig } from '../src/robotConfig.js';
import { createRobotPivots, createServoController } from '../src/servoController.js';

async function loadModel() {
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
}

function matrixNear(actual, expected) {
  actual.elements.forEach((value, i) => assert.ok(Math.abs(value - expected.elements[i]) < 1e-8));
}

test('真实模型：90 度保留装配姿态，LFU 仅带动左前腿三件零件', async () => {
  const model = await loadModel();
  const bindings = bindRobotJoints(model);
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse((node) => { if (node.isMesh) meshes.push([node, node.matrixWorld.clone()]); });
  const pivot = createRobotPivots(model, bindings).get('LFU');
  const { setServoAngle } = createServoController(model);
  model.updateMatrixWorld(true);
  meshes.forEach(([mesh, matrix]) => matrixNear(mesh.matrixWorld, matrix));
  assert.deepEqual(pivot.children.map((node) => node.name), ['上肢_A00', 'LFD_Pivot']);

  setServoAngle('LFU', 180);
  assert.ok(Math.abs(pivot.rotation.z + Math.PI / 2) < 1e-10);
  model.updateMatrixWorld(true);
  for (const [mesh, matrix] of meshes) {
    if (bindings.get('LFU').assembly.movingParts.includes(mesh)) assert.ok(!mesh.matrixWorld.equals(matrix));
    else matrixNear(mesh.matrixWorld, matrix);
  }
  setServoAngle('LFU', 0);
  assert.ok(Math.abs(pivot.rotation.z - Math.PI / 2) < 1e-10);
  for (let i = 0; i < 100; i++) setServoAngle('LFU', 135);
  assert.ok(Math.abs(pivot.rotation.z + Math.PI / 4) < 1e-10);
  setServoAngle('LFU', 90);
  model.updateMatrixWorld(true);
  meshes.forEach(([mesh, matrix]) => matrixNear(mesh.matrixWorld, matrix));
});

test('控制函数遵循 node、axis、direction、offset，并保留节点初始旋转', () => {
  const model = new Group();
  const node = new Group();
  node.name = 'custom-pivot';
  node.rotation.set(0.2, 0.3, 0.4);
  const initial = node.quaternion.clone();
  model.add(node);
  const { setServoAngle } = createServoController(model, {
    LFU: { ...robotConfig.LFU, node: node.name, axis: 'y', direction: -1, offset: 12 },
  });
  setServoAngle('LFU', 120);
  const expected = initial.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(-18)));
  assert.ok(node.quaternion.angleTo(expected) < 1e-7);
});

test('角度限幅、非法输入和未启用舵机由控制层处理', () => {
  const model = new Group();
  const node = new Group();
  node.name = robotConfig.LFU.node;
  model.add(node);
  const { setServoAngle } = createServoController(model, { LFU: robotConfig.LFU });
  assert.equal(setServoAngle('LFU', -20), 0);
  assert.equal(setServoAngle('LFU', 200), 180);
  const before = node.quaternion.clone();
  for (const invalid of [NaN, Infinity, '90', undefined]) {
    assert.throws(() => setServoAngle('LFU', invalid), /degree/);
  }
  assert.throws(() => setServoAngle('UNKNOWN', 90), /未启用/);
  assert.ok(node.quaternion.equals(before));
  assert.throws(() => createServoController(new Group()), /必须唯一/);
});

test('LFU 枢轴匹配当前模型顶部轴截面的圆心，且不能重复创建', async () => {
  const model = await loadModel();
  const bindings = bindRobotJoints(model);
  const binding = bindings.get('LFU');
  const positions = binding.object.geometry.attributes.position;
  const [x, y, z] = robotConfig.LFU.pivotPosition;
  const radii = [];
  for (let i = 0; i < positions.count; i++) {
    if (Math.abs(positions.getZ(i) - z) < 1e-7) {
      radii.push(Math.hypot(positions.getX(i) - x, positions.getY(i) - y));
    }
  }
  assert.ok(radii.length > 20);
  // 顶面包含轴外缘与中心孔，两圈应同心，半径分别约为 2.5 和 0.75 mm。
  assert.ok(radii.some((radius) => Math.abs(radius - 0.0025) < 1e-6));
  assert.ok(radii.some((radius) => Math.abs(radius - 0.00075) < 1e-6));
  assert.ok(radii.every((radius) => Math.min(Math.abs(radius - 0.0025), Math.abs(radius - 0.00075)) < 1e-6));
  createRobotPivots(model, bindings);
  assert.throws(() => createRobotPivots(model, bindings), /已经存在/);
});

test('全部 12 个关节独立运动，影响范围符合实物装配，重置恢复所有网格', async () => {
  const model = await loadModel();
  const bindings = bindRobotJoints(model);
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse((node) => { if (node.isMesh) meshes.push([node, node.matrixWorld.clone()]); });
  const pivots = createRobotPivots(model, bindings);
  const controller = createServoController(model);
  assert.equal(pivots.size, 12);
  for (const [name, config] of Object.entries(robotConfig)) {
    assert.equal(pivots.get(name).parent.name, config.parentJoint ? robotConfig[config.parentJoint].node : 'STEP_Root');
    for (const angle of [0, 180]) {
      controller.setServoAngle(name, angle);
      model.updateMatrixWorld(true);
      for (const [mesh, initial] of meshes) {
        if (bindings.get(name).assembly.movingParts.includes(mesh)) {
          assert.ok(mesh.matrixWorld.elements.some((value, i) => Math.abs(value - initial.elements[i]) > 1e-5), `${name} 没有带动 ${mesh.name}`);
        } else matrixNear(mesh.matrixWorld, initial);
      }
    }
    const angles = controller.resetAllAngles();
    assert.equal(Object.keys(angles).length, 12);
    assert.ok(Object.values(angles).every((angle) => angle === 90));
    model.updateMatrixWorld(true);
    meshes.forEach(([mesh, matrix]) => matrixNear(mesh.matrixWorld, matrix));
  }
  // 同时编辑所有舵机后重置，验证无残余姿态和角度状态。
  Object.keys(robotConfig).forEach((name, i) => controller.setServoAngle(name, 15 + i * 13));
  controller.resetAllAngles();
  model.updateMatrixWorld(true);
  meshes.forEach(([mesh, matrix]) => matrixNear(mesh.matrixWorld, matrix));
});

test('上下关节组合编辑与设置顺序无关，下轴心随上关节移动且不会漂移', async () => {
  const model = await loadModel();
  const pivots = createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  for (const leg of ['LF', 'RF', 'LM', 'RM', 'LB', 'RB']) {
    const lower = pivots.get(`${leg}D`);
    const localPosition = lower.position.clone();
    const homePosition = lower.getWorldPosition(new Vector3());
    controller.setServoAngle(`${leg}U`, 135);
    const upperMoved = lower.getWorldPosition(new Vector3());
    assert.ok(homePosition.distanceTo(upperMoved) > 0.001);
    controller.setServoAngle(`${leg}D`, 45);
    assert.ok(upperMoved.distanceTo(lower.getWorldPosition(new Vector3())) < 1e-10);
    assert.ok(lower.position.distanceTo(localPosition) < 1e-10);
    const first = lower.matrixWorld.clone();
    controller.resetAllAngles();
    controller.setServoAngle(`${leg}D`, 45);
    controller.setServoAngle(`${leg}U`, 135);
    matrixNear(lower.matrixWorld, first);
    controller.resetAllAngles();
  }
});

test('12 个配置轴心与轴向匹配各舵机输出端的同心圆截面', async () => {
  const model = await loadModel();
  const reference = model.getObjectByName('SG9000').geometry.toNonIndexed().attributes.position;
  for (const config of Object.values(robotConfig)) {
    const positions = model.getObjectByName(config.servoNode).geometry.toNonIndexed().attributes.position;
    assert.equal(positions.count, reference.count);
    const center = new Vector3(...config.pivotPosition);
    const axis = new Vector3(...config.pivotAxis).normalize();
    let samples = 0;
    for (let i = 0; i < reference.count; i++) {
      if (Math.abs(reference.getZ(i) - 0.0066) > 1e-7) continue;
      const delta = new Vector3().fromBufferAttribute(positions, i).sub(center);
      assert.ok(Math.abs(delta.dot(axis)) < 1e-7, `${config.name} 轴向偏离输出端平面`);
      assert.ok(Math.min(Math.abs(delta.length() - 0.0025), Math.abs(delta.length() - 0.00075)) < 1e-7, `${config.name} 轴心偏离圆心`);
      samples++;
    }
    assert.ok(samples > 20);
  }
});
