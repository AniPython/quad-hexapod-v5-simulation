import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createMeshHighlight } from '../src/meshHighlight.js';
import { createFootHandles, renderedFootPosition } from '../src/footHandles.js';
import { activeRobot, robotProfiles } from '../src/robotProfile.js';
import { robotConfig } from '../src/robotConfig.js';
import { bindRobotJoints } from '../src/joints.js';
import { createRobotPivots, createServoController } from '../src/servoController.js';
import { footPosition } from '../src/footIK.js';

test('共享悬停高亮只修改副本，移开恢复原材质并释放副本', () => {
  const material = new MeshStandardMaterial();
  const a = new Mesh(undefined, material), b = new Mesh(undefined, material);
  const hover = createMeshHighlight('#9333ea');
  hover.set(a);
  const clone = a.material;
  let disposed = 0;
  clone.addEventListener('dispose', () => disposed++);
  assert.notEqual(clone, material);
  assert.equal(b.material, material);
  assert.equal(clone.emissive.getHexString(), '9333ea');
  hover.set(a); assert.equal(a.material, clone);
  hover.set(b); assert.equal(a.material, material); assert.equal(disposed, 1);
  hover.clear(); assert.equal(b.material, material);
  material.dispose();
});

test('各型号足尖位置在预览枢轴和物理刚体坐标下保持一致', () => {
  for (const robot of Object.values(robotProfiles)) {
    for (const leg of robot.legAssemblies) {
      const [position, axis] = robot.pivotGeometry[`${leg.name}D`];
      const config = { axis: 'x', pivotAxis: axis };
      const physical = new Group(), preview = new Group(), root = new Group();
      root.position.set(0.1, 0.2, 0.3); root.rotation.set(0.3, -0.4, 0.2);
      root.add(physical, preview);
      physical.position.fromArray(position); preview.position.copy(physical.position);
      const rotation = new Quaternion().setFromAxisAngle(new Vector3(...axis).normalize(), 0.7);
      physical.quaternion.copy(rotation);
      preview.quaternion.copy(rotation).multiply(new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), new Vector3(...axis).normalize()));
      root.updateMatrixWorld(true);
      assert.ok(renderedFootPosition(physical, robot, leg.name, config, true)
        .distanceTo(renderedFootPosition(preview, robot, leg.name, config, false)) < 1e-10);
    }
  }
});

test('足尖球随真实模型关节姿态变化，模式退出隐藏并可完整释放', async () => {
  const bytes = await readFile(new URL(`../public/models/${activeRobot.id}.glb`, import.meta.url));
  const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  createRobotPivots(model, bindRobotJoints(model));
  const controller = createServoController(model);
  const handles = createFootHandles(model);
  const group = model.getObjectByName('FootEditHandles');
  assert.equal(group.visible, false);
  for (const angles of [activeRobot.stand, Object.fromEntries(Object.keys(robotConfig).map(name => [name, name.endsWith('D') ? 65 : 110]))]) {
    controller.applyPose(angles); handles.update(true);
    for (const mesh of group.children) {
      const expected = model.getObjectByName(activeRobot.rootNode).localToWorld(footPosition(activeRobot, mesh.userData.footLeg, angles));
      assert.ok(mesh.getWorldPosition(new Vector3()).distanceTo(expected) < 1e-8);
      assert.equal(mesh.material.transparent, true);
    }
  }
  handles.highlight('LF');
  assert.equal(group.children.find(mesh => mesh.userData.footLeg === 'LF').material.opacity, 0.7);
  handles.update(false); assert.equal(group.visible, false);
  assert.ok(group.children.every(mesh => mesh.material.opacity === 0.3));
  handles.dispose(); assert.equal(model.getObjectByName('FootEditHandles'), undefined);
});
