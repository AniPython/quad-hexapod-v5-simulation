import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Vector3 } from 'three';
import { bindRobotJoints, jointDefinitions } from '../src/joints.js';

// 使用项目真实 GLB 验证节点名称与绑定，模型替换后可及时发现失配。
async function loadModel() {
  const bytes = await readFile(new URL('../public/models/hexapod.glb', import.meta.url));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return (await new GLTFLoader().parseAsync(buffer, '')).scene;
}

test('真实模型能唯一绑定全部 12 个关节，且绑定不改变装配层级和姿态', async () => {
  const model = await loadModel();
  const before = [];
  model.traverse((object) => before.push({
    object, parent: object.parent,
    position: object.position.clone(), quaternion: object.quaternion.clone(), scale: object.scale.clone(),
  }));
  const bindings = bindRobotJoints(model);
  assert.deepEqual([...bindings.keys()], ['LFU', 'LFD', 'LMU', 'LMD', 'LBU', 'LBD', 'RFU', 'RFD', 'RMU', 'RMD', 'RBU', 'RBD']);
  assert.equal(new Set([...bindings.values()].map(({ object }) => object)).size, 12);
  for (const { object, parent, position, quaternion, scale } of before) {
    assert.equal(object.parent, parent);
    assert.ok(object.position.equals(position));
    assert.ok(object.quaternion.equals(quaternion));
    assert.ok(object.scale.equals(scale));
  }
  for (const { definition, object, restPose, calibration, readyForMotion } of bindings.values()) {
    assert.equal(object.name, definition.node);
    assert.ok(restPose.quaternion.equals(object.quaternion));
    assert.notEqual(restPose.quaternion, object.quaternion);
    assert.equal(readyForMotion, false);
    assert.equal(calibration.mappingConfirmed, false);
    assert.equal(calibration.pivotNode, null);
  }
  assert.equal(jointDefinitions.length, 12);
});

test('暂定前左约定与真实模型零件的几何分布一致', async () => {
  const model = await loadModel();
  model.updateMatrixWorld(true);
  const centerOf = (node) => new Box3().setFromObject(node, true).getCenter(new Vector3());
  const bodyCenter = centerOf(model.getObjectByName('身体'));
  const bindings = bindRobotJoints(model);
  for (const side of ['L', 'R']) {
    for (const part of ['U', 'D']) {
      const centers = ['F', 'M', 'B'].map((leg) => centerOf(bindings.get(`${side}${leg}${part}`).object));
      assert.ok(centers[0].z < centers[1].z && centers[1].z < centers[2].z);
      assert.ok(centers.every((center) => side === 'L' ? center.x < bodyCenter.x : center.x > bodyCenter.x));
    }
    for (const leg of ['F', 'M', 'B']) {
      const upper = centerOf(bindings.get(`${side}${leg}U`).object);
      const lower = centerOf(bindings.get(`${side}${leg}D`).object);
      // 新装配处于趴下姿态，下舵机外壳中心不一定低于身体上的舵机。
      assert.ok(upper.distanceTo(lower) > 0.02);
      assert.ok(Math.hypot(upper.x - bodyCenter.x, upper.z - bodyCenter.z)
        < Math.hypot(lower.x - bodyCenter.x, lower.z - bodyCenter.z));
    }
  }
});

test('模型节点缺失时报告关节名称，不静默忽略', async () => {
  const model = await loadModel();
  model.getObjectByName('SG9000').removeFromParent();
  assert.throws(() => bindRobotJoints(model), /LFU.*SG9000.*0/);
});

test('上肢连接两根输出轴，下舵机外壳与下肢属于同一运动端', async () => {
  const model = await loadModel();
  const bindings = bindRobotJoints(model);
  const body = model.getObjectByName('身体');
  const links = new Set();
  const limbs = new Set();
  for (const leg of ['LF', 'LM', 'LB', 'RF', 'RM', 'RB']) {
    const upper = bindings.get(`${leg}U`);
    const lower = bindings.get(`${leg}D`);
    assert.equal(upper.assembly.casingAttachedTo, body);
    assert.equal(upper.assembly.shaftAttachedTo, lower.assembly.shaftAttachedTo);
    assert.equal(lower.assembly.parentJoint, upper.definition.name);
    assert.deepEqual(lower.assembly.movingParts, [lower.object, lower.assembly.casingAttachedTo]);
    assert.deepEqual(upper.assembly.movingParts, [upper.assembly.shaftAttachedTo, ...lower.assembly.movingParts]);
    assert.ok(!upper.assembly.movingParts.includes(upper.object));
    links.add(upper.assembly.shaftAttachedTo);
    limbs.add(lower.assembly.casingAttachedTo);
  }
  assert.equal(links.size, 6);
  assert.equal(limbs.size, 6);
  assert.equal([...links].filter((node) => node.name.startsWith('上肢_A')).length, 3);
  assert.equal([...links].filter((node) => node.name.startsWith('上肢_B')).length, 3);
});

test('连接件缺失时拒绝不完整的装配绑定', async () => {
  const model = await loadModel();
  model.getObjectByName('上肢_A00').removeFromParent();
  assert.throws(() => bindRobotJoints(model), /装配.*上肢_A00.*0/);
});

test('模型节点重名时拒绝模糊绑定', async () => {
  const model = await loadModel();
  model.add(model.getObjectByName('SG9000').clone());
  assert.throws(() => bindRobotJoints(model), /LFU.*SG9000.*2/);
});
