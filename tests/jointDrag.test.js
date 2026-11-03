import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { angleForPointer, createJointDrag, jointDragFrame, limbJoint, projectDragPoint } from '../src/jointDrag.js';
import { activeRobot, robotProfiles } from '../src/robotProfile.js';
import { robotConfig } from '../src/robotConfig.js';

const camera = new PerspectiveCamera(45, 1, 0.01, 100);
camera.position.set(0, 0, 5);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);
const rect = { width: 800, height: 800 };

test('四足和六足的上肢/下肢拾取分别映射对应关节，身体不响应', () => {
  for (const robot of Object.values(robotProfiles)) {
    const root = new Group();
    for (const leg of robot.legAssemblies) {
      for (const [part, suffix] of [[leg.upperLink, 'U'], [leg.lowerLimb, 'D']]) {
        const node = new Group(), child = new Group();
        node.name = part; node.add(child); root.add(node);
        assert.equal(limbJoint(child, root, robot.legAssemblies), leg.name + suffix);
      }
    }
    assert.equal(limbJoint(root, null, robot.legAssemblies), null);
  }
});

test('拖动沿投影旋转弧调整角度，兼容镜像方向及相机旋转', () => {
  for (const direction of [1, -1]) {
    for (const cameraX of [0, 2]) {
      camera.position.set(cameraX, 0, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
      const frame = { origin: new Vector3(), axis: new Vector3(0, 0, 1), point: new Vector3(1, 0, 0),
        startAngle: 90, direction, min: 0, max: 180 };
      for (const desired of [20, 60, 90, 120, 165]) {
        const pointer = projectDragPoint(frame, desired, camera, rect);
        assert.ok(Math.abs(angleForPointer(frame, pointer, 90, camera, rect) - desired) < 0.5);
      }
    }
  }
});

test('拖动不会超过关节限位，轴心退化和侧视歧义不会产生角度跳变', () => {
  camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const frame = { origin: new Vector3(), axis: new Vector3(0, 1, 0), point: new Vector3(1, 0, 0),
    startAngle: 90, direction: 1, min: 20, max: 150 };
  for (const target of [new Vector2(-10000, 20000), new Vector2(10000, -20000)]) {
    const angle = angleForPointer(frame, target, 90, camera, rect);
    assert.ok(angle >= 20 && angle <= 150);
  }
  const pointer = projectDragPoint(frame, 60, camera, rect);
  assert.ok(Math.abs(angleForPointer(frame, pointer, 60, camera, rect) - 60) < 0.2);
  frame.point.set(0, 0, 0);
  assert.equal(angleForPointer(frame, new Vector2(1000, 1000), 90, camera, rect), 90);
});

test('物理与预览使用各自真实枢轴，世界旋转后的轴方向一致', () => {
  const config = { node: 'LFU_Pivot', axis: 'z', pivotAxis: [0, 1, 0] };
  const physical = new Group(), preview = new Group();
  physical.name = 'PhysicsBody_LFU'; preview.name = config.node;
  physical.position.set(1, 2, 3); preview.position.copy(physical.position);
  preview.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(0, 1, 0));
  const root = new Group(); root.rotation.set(0.2, 0.6, -0.1); root.add(physical, preview);
  const meshA = new Group(), meshB = new Group(); physical.add(meshA); preview.add(meshB);
  root.updateMatrixWorld(true);
  const a = jointDragFrame(meshA, 'LFU', config), b = jointDragFrame(meshB, 'LFU', config);
  assert.ok(a.origin.distanceTo(b.origin) < 1e-10);
  assert.ok(a.axis.distanceTo(b.axis) < 1e-10);
});

test('实际拾取拖动只写对应关节，松手/失焦/禁用恢复视角并结束一次手势', () => {
  const oldDocument = globalThis.document, oldWindow = globalThis.window;
  const windowTarget = new EventTarget(), documentTarget = new EventTarget();
  const hint = { style: {}, offsetWidth: 150, offsetHeight: 30, remove() {} };
  documentTarget.createElement = () => hint;
  documentTarget.body = { append() {} };
  windowTarget.innerWidth = windowTarget.innerHeight = 800;
  globalThis.document = documentTarget; globalThis.window = windowTarget;
  const canvas = new EventTarget(), classes = new Set(), captures = new Set();
  canvas.classList = { add: (...names) => names.forEach(n => classes.add(n)),
    remove: (...names) => names.forEach(n => classes.delete(n)),
    toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) };
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, ...rect });
  canvas.setPointerCapture = id => captures.add(id);
  canvas.hasPointerCapture = id => captures.has(id);
  canvas.releasePointerCapture = id => captures.delete(id);
  const root = new Group(), pivot = new Group();
  pivot.name = robotConfig.LFU.node; root.add(pivot);
  const material = new MeshStandardMaterial(), geometry = new BoxGeometry(0.2, 0.2, 0.2);
  const mesh = new Mesh(geometry, material);
  mesh.name = activeRobot.legAssemblies.find(leg => leg.name === 'LF').upperLink;
  mesh.position.set(1, 0, 0); pivot.add(mesh); root.updateMatrixWorld(true);
  camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const screen = mesh.position.clone().project(camera);
  const start = { x: (screen.x + 1) * 400, y: (1 - screen.y) * 400 };
  let begin = 0, end = 0, edits = 0;
  const pose = { LFU: 90, LFD: 90 }, controls = { enabled: true };
  const controller = { getServoAngles: () => ({ ...pose }), setServoAngle: (name, value) => (pose[name] = value) };
  const editor = createJointDrag({ canvas, camera, controls, modelRoot: root,
    onBeforeEdit: () => begin++, onPose: () => edits++, onEditEnd: () => end++ });
  const pointer = (type, x = start.x, y = start.y) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { clientX: x, clientY: y, pointerId: 1, button: 0, buttons: type === 'pointermove' ? 1 : 0, isPrimary: true });
    canvas.dispatchEvent(event);
  };
  try {
    editor.connect(controller);
    pointer('pointerdown'); assert.equal(begin, 0);
    editor.setEditable(true);
    for (const exit of ['pointerup', 'blur', 'disabled', 'pointercancel']) {
      const previousEnd = end;
      pointer('pointerdown');
      assert.equal(editor.isDragging, true);
      assert.equal(controls.enabled, false);
      assert.notEqual(mesh.material, material);
      pointer('pointermove', start.x, start.y - 70);
      assert.equal(pose.LFD, 90);
      if (exit === 'blur') windowTarget.dispatchEvent(new Event('blur'));
      else if (exit === 'disabled') editor.setEditable(false);
      else pointer(exit);
      assert.equal(editor.isDragging, false);
      assert.equal(controls.enabled, true);
      assert.equal(captures.size, 0);
      assert.equal(mesh.material, material);
      assert.equal(end, previousEnd + 1);
      pointer('lostpointercapture'); assert.equal(end, previousEnd + 1);
      editor.setEditable(true);
    }
    assert.ok(edits > 0);
  } finally {
    editor.dispose(); geometry.dispose(); material.dispose();
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
  }
});
