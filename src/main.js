import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindRobotJoints } from './joints.js';
import { robotConfig } from './robotConfig.js';
import { createRobotPivots, createServoController } from './servoController.js';
import { createServoPanel } from './servoPanel.js';
import { alignModelWithGround } from './modelPlacement.js';
import { createTimeline } from './timeline.js';
import { createTimelinePanel } from './timelinePanel.js';
import { createGaitPanel } from './gaitPanel.js';
import { createLocomotion } from './locomotion.js';
import { createOscillator } from './oscillator.js';
import { createOscillatorPanel } from './oscillatorPanel.js';
import './style.css';

const viewport = document.querySelector('#app');
let timeline = null;
let oscillator = null;
let physics = null;
const collisionButton = document.querySelector('#toggle-colliders');
const physicsStatus = document.querySelector('#physics-status');
function toggleColliders() {
  if (!physics) return;
  const visible = !physics.debug.visible;
  physics.setDebugVisible(visible);
  collisionButton.setAttribute('aria-pressed', String(visible));
  collisionButton.textContent = visible ? '隐藏碰撞体' : '显示碰撞体';
}
collisionButton.addEventListener('click', toggleColliders);
const timelinePanel = createTimelinePanel();
const oscillatorPanel = createOscillatorPanel();
function pausePlayers() { timeline?.pause(); oscillator?.pause(); }
const gaitPanel = createGaitPanel({
  onOscillatorPreset: (id) => oscillatorPanel.startPreset(id),
  onModeChange: pausePlayers,
});
const servoPanel = createServoPanel({ onBeforeEdit: pausePlayers });

// 创建浅灰色场景。
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf0f2f5);

// 使用透视相机，从斜上方观察原点。
const camera = new THREE.PerspectiveCamera(
  50,
  viewport.clientWidth / viewport.clientHeight,
  0.1,
  1000,
);
camera.position.set(8, 6, 8);

// 开启抗锯齿，并限制像素比，兼顾清晰度和渲染开销。
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(viewport.clientWidth, viewport.clientHeight);
viewport.appendChild(renderer.domElement);

// 默认支持左键旋转、滚轮缩放、右键平移；阻尼让操作更平滑。
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 1;
controls.maxDistance = 100;
controls.update();

// 网格位于 XZ 平面；红、绿、蓝坐标轴分别代表 X、Y、Z。
const grid = new THREE.GridHelper(2, 20, 0xa6adb7, 0xd1d6de);
const axes = new THREE.AxesHelper(3);
scene.add(grid, axes);

// 为模型提供环境光和方向光。
const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
const directionalLight = new THREE.DirectionalLight(0xffffff, 1.5);
directionalLight.position.set(5, 10, 7);
scene.add(ambientLight, directionalLight);

// 使用外层分组调整位置，保留 GLB 内所有节点的原始变换和比例。
const modelRoot = new THREE.Group();
modelRoot.name = 'HexapodModelRoot';
// 单独的外层分组负责步态位移/转向，内部仍按既有方式居中和贴地。
const locomotionRoot = new THREE.Group();
locomotionRoot.name = 'LocomotionRoot';
scene.add(locomotionRoot);
locomotionRoot.add(modelRoot);
const updateLocomotion = createLocomotion(locomotionRoot, camera, controls);
let disposed = false;
let robotJoints = new Map();

// 释放模型资源，也用于处理热更新后才完成的加载请求。
function disposeModel(model) {
  const resources = new Set();
  model.traverse((node) => {
    if (node.geometry) resources.add(node.geometry);
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    materials.filter(Boolean).forEach((material) => {
      resources.add(material);
      Object.values(material).forEach((value) => {
        if (value?.isTexture) resources.add(value);
      });
    });
  });
  resources.forEach((resource) => resource.dispose());
}

// Vite 将 public/models/hexapod.glb 映射到此 URL。
const loader = new GLTFLoader();
loader.load(
  '/models/hexapod.glb',
  (gltf) => {
    const model = gltf.scene;
    if (disposed) {
      disposeModel(model);
      return;
    }
    modelRoot.add(model);

    // 输出每个节点的原始名称、类型和父节点名称，便于核对模型层级。
    const nodes = [];
    model.traverse((node) => {
      nodes.push({
        name: node.name,
        type: node.type,
        parentName: node.parent?.name ?? null,
      });
    });
    console.group('六足机器人 Scene Graph（空字符串表示节点未命名）');
    console.table(nodes);
    console.groupEnd();

    // 建立 12 个逻辑舵机与模型零件的绑定，失败时仍保留模型显示。
    try {
      robotJoints = bindRobotJoints(model);
      console.group('SG90 ↔ 模型节点映射（几何推定，尚未校准）');
      console.table([...robotJoints.values()].map(({ definition, object, assembly, readyForMotion }) => ({
        ...definition,
        parentName: object.parent?.name ?? null,
        casingAttachedTo: assembly.casingAttachedTo.name,
        shaftAttachedTo: assembly.shaftAttachedTo.name,
        movingParts: assembly.movingParts.map((part) => part.name).join(', '),
        readyForMotion,
      })));
      console.log('关节绑定与初始姿态：', robotJoints);
      console.warn('装配方式已记录：上舵机固定身体，下舵机固定下肢，上肢连接两根输出轴。具体节点编号、轴心、轴向、方向和零位仍待确认；运动时需绕输出轴枢轴旋转对应装配体。');
      console.groupEnd();
      createRobotPivots(model, robotJoints);
      const servoController = createServoController(model, robotConfig, {
        onPoseChange: () => alignModelWithGround(modelRoot),
      });
      servoPanel.connect(servoController);
      timeline = createTimeline(servoController, {
        onBeforeApply: () => { oscillator?.pause(); gaitPanel.setMode('keyframes'); },
        onPose: (angles) => servoPanel.syncAngles(angles),
        onRootMotion: updateLocomotion,
        onChange: (state) => { timelinePanel.render(state); gaitPanel.render(state); },
      });
      timelinePanel.connect(timeline);
      oscillator = createOscillator(servoController, {
        onBeforeApply: () => {
          timeline.pause();
          gaitPanel.setMode('oscillator');
          // 四个数组只定义舵机角度，不推算身体位移；振荡器以原点姿态预览。
          updateLocomotion({ distance: 0, turn: 0 });
        },
        onPose: (angles) => servoPanel.syncAngles(angles, '振荡器姿态预览'),
        onChange: (state, reason) => {
          oscillatorPanel.render(state, reason);
          gaitPanel.renderOscillator(state);
        },
      });
      oscillatorPanel.connect(oscillator);
      gaitPanel.renderOscillator(oscillator.getState());
      gaitPanel.connect(timeline, servoController, (angles) => servoPanel.syncAngles(angles));
      console.log('12 舵机控制配置（枢轴由网格估算，尚未实物校准）：', robotConfig);
    } catch (error) {
      servoPanel.fail('关节初始化失败，请查看控制台。');
      timelinePanel.fail('关节初始化失败，时间轴暂不可用。');
      gaitPanel.fail();
      oscillatorPanel.fail();
      console.error('机器人关节绑定失败：', error);
    }

    // 精确计算世界空间包围盒，只平移模型，不进行尺寸归一化。
    const bounds = new THREE.Box3().setFromObject(modelRoot, true);
    if (bounds.isEmpty()) {
      console.warn('模型没有可用于计算包围盒的几何体，保留默认相机视角。');
      return;
    }
    const center = bounds.getCenter(new THREE.Vector3());
    modelRoot.position.set(-center.x, -bounds.min.y, -center.z);
    bounds.setFromObject(modelRoot, true);
    bounds.getCenter(center);
    const size = bounds.getSize(new THREE.Vector3());
    console.log('模型世界坐标包围盒：', bounds.clone(), '模型尺寸：', size);

    // 用包围球和较小的水平/垂直视角计算距离，保证整个模型进入画面。
    const radius = Math.max(size.length() / 2, 0.001);
    const verticalFov = THREE.MathUtils.degToRad(camera.fov);
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect);
    const distance = (radius / Math.sin(Math.min(verticalFov, horizontalFov) / 2)) * 1.2;
    const direction = new THREE.Vector3(8, 6, 8).normalize();
    camera.position.copy(center).addScaledVector(direction, distance);
    camera.near = radius / 100;
    camera.far = Math.max(1000, distance + radius * 100);
    camera.updateProjectionMatrix();
    controls.target.copy(center);
    controls.minDistance = radius * 0.1;
    controls.maxDistance = Math.max(distance * 10, radius * 20);
    controls.update();
    // WASM 异步加载，失败不影响原有姿态编辑器；热更新后不创建过期物理世界。
    void (async () => {
      try {
        const { initPhysics, createRobotPhysics } = await import('./physics.js');
        await initPhysics();
        if (disposed) return;
        physics = createRobotPhysics(model, scene);
        collisionButton.disabled = false;
        physicsStatus.textContent = `${physics.bindings.length} 个刚体 · ${physics.robotColliderCount} 个机器人碰撞体 + 地面；随姿态同步，未启用重力驱动。`;
      } catch (error) {
        if (disposed) return;
        physicsStatus.textContent = '物理模型加载失败，姿态编辑仍可使用。';
        console.error('Rapier 初始化失败：', error);
      }
    })();
  },
  undefined,
  (error) => {
    if (disposed) return;
    servoPanel.fail('模型加载失败，暂时无法编辑姿态。');
    timelinePanel.fail('模型加载失败，时间轴暂不可用。');
    gaitPanel.fail();
    oscillatorPanel.fail();
    physicsStatus.textContent = '模型加载失败，无法建立碰撞体。';
    console.error('六足机器人模型加载失败，请确认 public/models/hexapod.glb 存在且为有效 GLB 文件。', error);
  },
);

// 窗口尺寸变化时，同步更新相机投影和渲染画布。
function resize() {
  camera.aspect = viewport.clientWidth / viewport.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(viewport.clientWidth, viewport.clientHeight);
}
window.addEventListener('resize', resize);

// 每帧更新控制器，以便阻尼持续生效。
let previousTime = null;
renderer.setAnimationLoop((now) => {
  const deltaMs = previousTime === null ? 0 : now - previousTime;
  previousTime = now;
  timeline?.tick(deltaMs);
  oscillator?.tick(deltaMs);
  physics?.update(deltaMs);
  controls.update();
  renderer.render(scene, camera);
});

// 开发热更新时释放资源，避免重复的监听器和渲染循环。
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposed = true;
    collisionButton.removeEventListener('click', toggleColliders);
    physics?.dispose();
    physics = null;
    timelinePanel.dispose();
    oscillatorPanel.dispose();
    gaitPanel.dispose();
    timeline = null;
    oscillator = null;
    servoPanel.dispose();
    window.removeEventListener('resize', resize);
    renderer.setAnimationLoop(null);
    controls.dispose();
    grid.dispose();
    axes.dispose();
    disposeModel(modelRoot);
    robotJoints.clear();
    renderer.dispose();
    renderer.domElement.remove();
  });
}
