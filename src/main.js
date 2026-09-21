import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import './style.css';

// 创建浅灰色场景。
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf0f2f5);

// 使用透视相机，从斜上方观察原点。
const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.1,
  1000,
);
camera.position.set(8, 6, 8);

// 开启抗锯齿，并限制像素比，兼顾清晰度和渲染开销。
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.querySelector('#app').appendChild(renderer.domElement);

// 默认支持左键旋转、滚轮缩放、右键平移；阻尼让操作更平滑。
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 1;
controls.maxDistance = 100;
controls.update();

// 网格位于 XZ 平面；红、绿、蓝坐标轴分别代表 X、Y、Z。
const grid = new THREE.GridHelper(20, 20, 0xa6adb7, 0xd1d6de);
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
scene.add(modelRoot);
let disposed = false;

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
  },
  undefined,
  (error) => {
    if (disposed) return;
    console.error('六足机器人模型加载失败，请确认 public/models/hexapod.glb 存在且为有效 GLB 文件。', error);
  },
);

// 窗口尺寸变化时，同步更新相机投影和渲染画布。
function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);

// 每帧更新控制器，以便阻尼持续生效。
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

// 开发热更新时释放资源，避免重复的监听器和渲染循环。
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposed = true;
    window.removeEventListener('resize', resize);
    renderer.setAnimationLoop(null);
    controls.dispose();
    grid.dispose();
    axes.dispose();
    disposeModel(modelRoot);
    renderer.dispose();
    renderer.domElement.remove();
  });
}
