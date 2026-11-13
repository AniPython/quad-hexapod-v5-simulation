import { createViewportToolbar } from './viewportToolbar.js';
import { createAxisLabels } from './axisLabels.js';
import { activeRobot, prepareRobotModel, servoCount } from './robotProfile.js';
import { initializeRobotSelection } from './robotSelection.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindRobotJoints } from './joints.js';
import { robotConfig } from './robotConfig.js';
import { createRobotPivots } from './servoController.js';
import { createServoPanel } from './servoPanel.js';
import { createTimeline } from './timeline.js';
import { createTimelinePanel } from './timelinePanel.js';
import { createGaitPanel } from './gaitPanel.js';
import { createOscillator } from './oscillator.js';
import { createCustomGaitPanel } from './customGaitPanel.js';
import { createFootPosePanel } from './footPosePanel.js';
import { createJointDrag } from './jointDrag.js';
import { createBodyPosePanel } from './bodyPosePanel.js';
import './style.css';

const viewport = document.querySelector('#app');
const initialCameraPosition = new THREE.Vector3(0.3, 0.6, 0.3);
let timeline = null;
let oscillator = null;
let physics = null;
let simulation = null;
const physicsSwitch = document.querySelector('#physics-enabled');
function switchPhysics() {
  if (!simulation) return;
  pausePlayers();
  jointDrag?.finish();
  simulation.setEnabled(physicsSwitch.checked);
  collisionButton.disabled = !simulation.enabled;
  collisionButton.setAttribute('aria-pressed', 'false');
  collisionButton.textContent = '显示碰撞体';
  servoPanel.syncAngles(simulation.controller.getServoAngles(), '已切换模式，保留目标角度');
}
physicsSwitch.addEventListener('change', switchPhysics);
const collisionButton = document.querySelector('#toggle-colliders');
const physicsStatus = document.querySelector('#physics-status');
const physicsCenterHeight = document.querySelector('#physics-center-height');
const physicsFootContacts = document.querySelector('#physics-foot-contacts');
function toggleColliders() {
  if (!physics || !simulation.enabled) return;
  const visible = !physics.debug.visible;
  physics.setDebugVisible(visible);
  collisionButton.setAttribute('aria-pressed', String(visible));
  collisionButton.textContent = visible ? '隐藏碰撞体' : '显示碰撞体';
}
collisionButton.addEventListener('click', toggleColliders);
let servoPanel = null;
let bodyPosePanel = null;
let footPosePanel = null;
let jointDrag = null;
let jointDragEditable = false;
let poseEditable = false;
let currentFrameMode = 'servo';
function syncPosePanelVisibility() {
  const visible = !document.querySelector('#timeline-panel').hidden;
  bodyPosePanel?.setActive(visible && currentFrameMode === 'body');
  footPosePanel?.setActive(visible && currentFrameMode === 'foot');
  jointDrag?.setEditable(visible && jointDragEditable && currentFrameMode === 'servo');
}
const timelinePanel = createTimelinePanel({
  onEditModeChange: (editable) => {
    poseEditable = editable;
    jointDragEditable = editable;
    syncPosePanelVisibility();
    servoPanel?.setEditable(editable && currentFrameMode === 'servo');
    bodyPosePanel?.setEditable(editable && currentFrameMode === 'body');
    footPosePanel?.setEditable(editable && currentFrameMode === 'foot');
  },
  onFrameEditState: ({ editable, frame, saveStatus }) => {
    currentFrameMode = frame?.editMode ?? 'servo';
    jointDragEditable = editable;
    servoPanel?.setEditable(editable && currentFrameMode === 'servo');
    bodyPosePanel?.setSaveStatus(saveStatus);
    footPosePanel?.setSaveStatus(saveStatus);
    bodyPosePanel?.syncFrame(frame);
    footPosePanel?.syncFrame(frame);
    bodyPosePanel?.setEditable(editable && currentFrameMode === 'body');
    footPosePanel?.setEditable(editable && currentFrameMode === 'foot');
    syncPosePanelVisibility();
  },
  onTemporaryActionActivate: () => {
    servoPanel?.clearPoseSelection();
    gaitPanel.clearSelection();
  },
});
const customGaitPanel = createCustomGaitPanel({
  onTemporaryGaitActivate: () => gaitPanel.activateCustomOscillator(),
});
function pausePlayers() { timeline?.pause(); oscillator?.pause(); }
const gaitPanel = createGaitPanel({
  onOscillatorPreset: (id) => customGaitPanel.startPreset(id),
  onModeChange: () => {
    pausePlayers();
    timelinePanel.deactivateTemporaryAction();
  },
});
servoPanel = createServoPanel({
  onBeforeEdit: () => { pausePlayers(); timelinePanel.beforePoseEdit(); },
  onPoseEdit: () => timelinePanel.poseEdited(),
  onPoseEditEnd: () => timelinePanel.endPoseEdit(),
  onResetAll: resetSceneToOrigin,
  onPoseSelected: (angles, id, label) => {
    if (!timeline) return;
    timelinePanel.deactivateTemporaryAction();
    gaitPanel.resetToDefaultMode();
    timeline.replaceAction({ keyframes: [{ time: 0, servos: angles }], name: label });
    timeline.seek(0);
    timelinePanel.render(timeline.getState());
    document.querySelector('#gait-status').textContent = `单帧姿态「${label}」已写入时间轴。`;
  },
});

const actionModeButtons = [...document.querySelectorAll('[data-action-mode]')];
const keyframeActionPanel = document.querySelector('.pose-section');
const oscillatorActionPanel = document.querySelector('.gait-section');
const servoStatus = document.querySelector('#servo-status');
let activeActionMode = 'keyframes';
function setActionMode(mode, pause = true) {
  if (pause) pausePlayers();
  activeActionMode = mode;
  const keyframesActive = mode === 'keyframes';
  gaitPanel.setMode(keyframesActive ? 'keyframes' : 'oscillator');
  keyframeActionPanel.hidden = !keyframesActive;
  servoStatus.hidden = !keyframesActive;
  oscillatorActionPanel.hidden = keyframesActive;
  document.querySelector('#timeline-panel').hidden = !keyframesActive;
  document.querySelector('#custom-gait-panel').hidden = keyframesActive;
  syncPosePanelVisibility();
  actionModeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.actionMode === mode)));
}
actionModeButtons.forEach((button) => button.addEventListener('click', () => setActionMode(button.dataset.actionMode)));
setActionMode('keyframes', false);

function onPlaybackShortcut(event) {
  if (event.code !== 'Space' || event.defaultPrevented || event.isComposing
    || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (document.querySelector('dialog[open], [role="dialog"]:not([hidden]), [role="menu"]:not([hidden])')) return;
  const target = event.target;
  const prefix = activeActionMode === 'keyframes' ? 'timeline' : 'gait-timeline';
  const isTimelineScrub = target === document.getElementById(`${prefix}-scrub`);
  if (target.isContentEditable || (!isTimelineScrub && target.closest('input, textarea, select, a, [role="textbox"]'))) return;
  const play = document.querySelector(`#${prefix}-play`);
  const pause = document.querySelector(`#${prefix}-pause`);
  // Action selection keeps focus on its button; Space controls the loaded action.
  const focusedButton = target.closest('button, [role="button"], [role="checkbox"]');
  const actionSelector = focusedButton?.matches(activeActionMode === 'keyframes'
    ? '[data-gait], [data-pose], #temporary-motion, .keyframe-marker'
    : '[data-oscillator-gait], #temporary-gait');
  if (focusedButton && focusedButton !== play && focusedButton !== pause && !actionSelector) return;
  event.preventDefault();
  if (event.repeat) return;
  const action = pause.disabled ? play : pause;
  if (!action.disabled) action.click();
}
document.addEventListener('keydown', onPlaybackShortcut);
for (const id of ['timeline-play', 'timeline-pause', 'gait-timeline-play', 'gait-timeline-pause']) {
  const button = document.getElementById(id);
  button.title = `${button.textContent.trim()}（空格键）`;
  button.setAttribute('aria-keyshortcuts', 'Space');
}

const robotSelection = initializeRobotSelection({
  capture: () => {
    if (!timeline || !oscillator || !simulation) return null;
    pausePlayers();
    return {
      timeline: timeline.exportJSON(), timelineState: timeline.getState(),
      oscillator: oscillator.exportJSON(), oscillatorState: oscillator.getState(),
      timelineDraft: timelinePanel.captureDraft(), oscillatorDraft: customGaitPanel.captureDraft(),
      pose: simulation.controller.getServoAngles(), physics: simulation.enabled, mode: activeActionMode,
    };
  },
});

function resetSceneToOrigin() {
  timelinePanel.deactivateTemporaryAction();
  pausePlayers();
  gaitPanel.resetToDefaultMode();
  timeline?.replaceAction({ keyframes: [{
    time: 0,
    servos: Object.fromEntries(Object.keys(robotConfig).map((name) => [name, 90])),
  }], name: '趴下' });
  simulation?.reset();
  if (simulation) {
    const angles = simulation.controller.resetAllAngles();
    servoPanel.syncAngles(angles, '已回到初始状态 · 世界原点 · 全部舵机 90°');
  }
  previousBodyPosition = null;
  controls.target.set(0, 0, 0);
  camera.position.copy(initialCameraPosition);
  controls.update();
  if (timeline) timelinePanel.render(timeline.getState());
  // 复位时间轴会切换内部播放模式，随后恢复用户当前查看的动作页面。
  setActionMode(activeActionMode, false);
}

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
camera.position.copy(initialCameraPosition);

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

// 底层地面为 XZ；显示坐标旋转为 X 右、Y 前、Z 上，保持右手系。
const grid = new THREE.GridHelper(4, 40, 0xa6adb7, 0xd1d6de);
const axes = new THREE.AxesHelper(3);
axes.rotation.x = -Math.PI / 2;
scene.add(grid, axes);
const axisLabels = createAxisLabels(viewport, axes, camera);

// 为模型提供环境光和方向光。
const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
const directionalLight = new THREE.DirectionalLight(0xffffff, 1.5);
directionalLight.position.set(5, 10, 7);
scene.add(ambientLight, directionalLight);

// 使用外层分组调整位置，保留 GLB 内所有节点的原始变换和比例。
const modelRoot = new THREE.Group();
modelRoot.name = `${activeRobot.id}ModelRoot`;
// 外层只负责初始化居中；运行期间身体位移、转向和高度全部由物理求解。
const locomotionRoot = new THREE.Group();
locomotionRoot.name = 'LocomotionRoot';
scene.add(locomotionRoot);
locomotionRoot.add(modelRoot);
const viewportToolbar = createViewportToolbar({
  viewport, modelRoot, scene, camera, controls, grid, axes,
  getSimulation: () => simulation, collisionButton,
});
if (activeRobot.id === 'quad') {
  bodyPosePanel = createBodyPosePanel({
    camera, controls, canvas: renderer.domElement, modelRoot,
    onBeforeEdit: () => { pausePlayers(); timelinePanel.beforePoseEdit(); },
    onPose: (angles, bodyPose) => {
      servoPanel.syncAngles(angles, '身体姿态编辑 · 舵机目标角度');
      timelinePanel.poseEdited(bodyPose);
    },
    onEditEnd: () => timelinePanel.endPoseEdit(),
  });
  bodyPosePanel.setEditable(poseEditable && currentFrameMode === 'body');
}
footPosePanel = createFootPosePanel({
  camera, controls, canvas: renderer.domElement, modelRoot,
  onBeforeEdit: () => { pausePlayers(); timelinePanel.beforePoseEdit(); },
  onPose: angles => {
    servoPanel.syncAngles(angles, '足尖坐标编辑 · 舵机目标角度');
    timelinePanel.poseEdited();
  },
  onEditEnd: () => timelinePanel.endPoseEdit(),
});
jointDrag = createJointDrag({
  canvas: renderer.domElement, camera, controls, modelRoot,
  onBeforeEdit: () => { pausePlayers(); timelinePanel.beforePoseEdit(); },
  onPose: (angles, name, angle) => {
    servoPanel.syncAngles(angles, `拖动关节 · ${name}：${angle.toFixed(1)}°`);
    timelinePanel.poseEdited();
  },
  onEditEnd: () => timelinePanel.endPoseEdit(),
});
syncPosePanelVisibility();
let jointsReady = false;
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

// 从当前型号配置加载 public/models 下的 GLB。
const loader = new GLTFLoader();
loader.load(
  activeRobot.modelUrl,
  (gltf) => {
    const model = prepareRobotModel(gltf.scene);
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
    console.group(`${activeRobot.label} Scene Graph（空字符串表示节点未命名）`);
    console.table(nodes);
    console.groupEnd();

    // 建立当前型号全部逻辑舵机与零件的绑定，失败时仍保留模型显示。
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
      jointsReady = true;
      console.log(`${servoCount} 舵机控制配置（枢轴由网格估算，尚未实物校准）：`, robotConfig);
    } catch (error) {
      servoPanel.fail('关节初始化失败，请查看控制台。');
      timelinePanel.fail('关节初始化失败，时间轴暂不可用。');
      gaitPanel.fail();
      customGaitPanel.fail();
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

    // 启动视角与“初始状态”按钮完全一致，均以世界原点为观察中心。
    const radius = Math.max(size.length() / 2, 0.001);
    const distance = initialCameraPosition.length();
    camera.position.copy(initialCameraPosition);
    camera.near = radius / 100;
    camera.far = Math.max(1000, distance + radius * 100);
    camera.updateProjectionMatrix();
    controls.target.set(0, 0, 0);
    controls.minDistance = radius * 0.1;
    controls.maxDistance = Math.max(distance * 10, radius * 20);
    controls.update();
    // 等待 WASM 和物理关节就绪后才启用控件，避免输入绕过物理电机。
    void (async () => {
      try {
        const { initPhysics } = await import('./physics.js');
        const { createSimulation } = await import('./simulation.js');
        await initPhysics();
        if (disposed) return;
        if (!jointsReady) throw new Error('模型关节绑定未就绪');
        simulation = createSimulation(model, scene);
        physics = simulation.physics;
        const servoController = simulation.controller;
        servoPanel.connect(servoController);
        timeline = createTimeline(servoController, {
          onBeforeApply: () => { oscillator?.pause(); gaitPanel.setMode('keyframes'); },
          onPose: (angles) => servoPanel.syncAngles(angles),
          // 身体位移由接触力求解；旧 JSON 的 rootMotion 仅保留，不再强制移动模型。
          onChange: (state, reason) => {
            timelinePanel.render(state, reason);
            if (reason !== 'tick') timelinePanel.refreshSample();
            gaitPanel.render(state);
          },
        });
        timelinePanel.connect(timeline);
        bodyPosePanel?.connect(servoController);
        footPosePanel.connect(servoController);
        jointDrag.connect(servoController);
        oscillator = createOscillator(servoController, {
          onBeforeApply: () => {
            timeline.pause();
            gaitPanel.setMode('oscillator');

          },
          onPose: (angles) => servoPanel.syncAngles(angles, '振荡器电机目标'),
          onChange: (state, reason) => {
            customGaitPanel.render(state, reason);
            gaitPanel.renderOscillator(state);
          },
        });
        customGaitPanel.connect(oscillator);
        gaitPanel.renderOscillator(oscillator.getState());
        gaitPanel.connect(timeline, servoController, (angles) => servoPanel.syncAngles(angles));

        collisionButton.disabled = false;
        physicsSwitch.disabled = false;
        robotSelection.restore(saved => {
          timeline.importJSON(saved.timeline);
          timeline.setLoop(saved.timelineState.loop);
          timeline.setSpeed(saved.timelineState.speed);
          timeline.seek(saved.timelineState.time);
          oscillator.importJSON(saved.oscillator);
          // importJSON 校验数据后恢复预设身份；否则内置按钮无法正确高亮。
          oscillator.setParameters(oscillator.getState().parameters, saved.oscillatorState.preset);
          oscillator.setLoop(saved.oscillatorState.loop);
          oscillator.setSpeed(saved.oscillatorState.speed);
          oscillator.seek(saved.oscillatorState.time);
          physicsSwitch.checked = saved.physics;
          switchPhysics();
          setActionMode(saved.mode, false);
          timelinePanel.restoreDraft(saved.timelineDraft);
          customGaitPanel.restoreDraft(saved.oscillatorDraft);
          simulation.controller.applyPose(saved.pose);
          servoPanel.syncAngles(saved.pose, '已恢复此型号的编辑内容，播放保持暂停');
        });
      } catch (error) {
        if (disposed) return;
        physicsStatus.textContent = '物理关节初始化失败，请刷新重试。';
        jointDrag?.dispose();
    simulation?.dispose();
        simulation = null;
        physics = null;
        servoPanel.fail('物理关节未就绪，暂不可控制。');
        timelinePanel.fail('物理关节未就绪，暂不可播放。');
        customGaitPanel.fail();
        gaitPanel.fail();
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
    customGaitPanel.fail();
    physicsStatus.textContent = '模型加载失败，无法建立碰撞体。';
    console.error(`${activeRobot.label}模型加载失败，请确认 ${activeRobot.modelUrl} 存在且为有效 GLB 文件。`, error);
  },
);

// 面板随内容增高或窗口变化时，同步更新相机投影和渲染画布。
function resize() {
  camera.aspect = viewport.clientWidth / viewport.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(viewport.clientWidth, viewport.clientHeight);
}
window.addEventListener('resize', resize);
const viewportResizeObserver = new ResizeObserver(resize);
viewportResizeObserver.observe(viewport);

// 每帧更新控制器，以便阻尼持续生效。
let previousTime = null;
let previousBodyPosition = null;
let lastPhysicsUpdate = 0;
renderer.setAnimationLoop((now) => {
  const deltaMs = previousTime === null ? 0 : now - previousTime;
  previousTime = now;
  simulation?.update(deltaMs, stepMs => {
    timeline?.tick(stepMs);
    oscillator?.tick(stepMs);
  });
  if (physics) {
    const p = simulation.getBodyPosition();
    if (previousBodyPosition && !bodyPosePanel?.isDragging && !footPosePanel?.isDragging && !jointDrag?.isDragging) {
      const delta = new THREE.Vector3(p.x - previousBodyPosition.x, 0, p.z - previousBodyPosition.z);
      camera.position.add(delta); controls.target.add(delta);
    }
    previousBodyPosition = { ...p };
    if (now - lastPhysicsUpdate > 500) {
      const center = physics.getCenterOfMass();
      physicsCenterHeight.textContent = (center.y * 1000).toFixed(0);
      physicsFootContacts.textContent = String(physics.getFootContacts().length);
      lastPhysicsUpdate = now;
    }
  }
  controls.update();
  footPosePanel?.updateHandles();
  viewportToolbar.update();
  axisLabels.update();
  renderer.render(scene, camera);
});

// 开发热更新时释放资源，避免重复的监听器和渲染循环。
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposed = true;
    robotSelection.dispose();
    document.removeEventListener('keydown', onPlaybackShortcut);
    viewportToolbar.dispose();
    axisLabels.dispose();
    collisionButton.removeEventListener('click', toggleColliders);
    physicsSwitch.removeEventListener('change', switchPhysics);
    jointDrag?.dispose();
    simulation?.dispose();
    simulation = null;
    physics = null;
    timelinePanel.dispose();
    customGaitPanel.dispose();
    gaitPanel.dispose();
    timeline = null;
    oscillator = null;
    servoPanel.dispose();
    bodyPosePanel?.dispose();
    footPosePanel?.dispose();
    window.removeEventListener('resize', resize);
    viewportResizeObserver.disconnect();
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
