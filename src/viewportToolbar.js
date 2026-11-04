import { Box3, Group, MathUtils, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { activeRobot } from './robotProfile.js';
import { isWorldVisible } from './meshHighlight.js';

export function visibleModelBounds(root) {
  const bounds = new Box3();
  root.updateWorldMatrix(true, true);
  root.traverse(node => {
    if (!node.isMesh || !isWorldVisible(node) || node.userData.footLeg) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    bounds.union(node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld));
  });
  return bounds;
}

export function fitDistance(radius, fov, aspect) {
  const vertical = MathUtils.degToRad(fov) / 2;
  const horizontal = Math.atan(Math.tan(vertical) * aspect);
  return radius / Math.sin(Math.min(vertical, horizontal)) * 1.2;
}

export function createViewportToolbar({ viewport, modelRoot, scene, camera, controls, grid, axes, getSimulation, collisionButton }) {
  const abort = new AbortController();
  const element = document.createElement('div');
  element.className = 'viewport-toolbar';
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', '三维视图快捷操作');
  element.innerHTML = `<label class="viewport-view-menu" title="标准视角">视角
    <select aria-label="切换标准视角"><option value="" selected>选择视角</option><option value="iso">等轴视图</option><option value="top">俯视（XY）</option><option value="front">前视图</option><option value="right">右视图</option></select></label>
    <button type="button" data-action="fit" title="将当前机器人完整放入视图">适配视图</button>
    <button type="button" data-action="contacts" aria-pressed="false" title="显示实际脚底接触点（绿色），需开启物理">接触点</button>
    <button type="button" data-action="grid" aria-pressed="true" title="显示或隐藏 XY 地面网格">网格</button>
    <button type="button" data-action="axes" aria-pressed="true" title="显示或隐藏坐标轴：X 红、Y 绿，Z 蓝色向上；XY 为地面">坐标轴</button>
    <button type="button" data-action="collision" aria-pressed="false" title="显示或隐藏碰撞体线框，需开启物理">碰撞体</button>`;
  viewport.append(element);
  const button = action => element.querySelector(`[data-action="${action}"]`);
  const select = element.querySelector('select');
  const contacts = new Group(); contacts.name = 'GroundContactMarkers'; scene.add(contacts);
  const geometry = new SphereGeometry(0.005, 16, 12);
  const material = new MeshBasicMaterial({ color: '#16a34a', depthTest: false, depthWrite: false });
  let showContacts = false;
  function frame(view) {
    const bounds = visibleModelBounds(modelRoot);
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new Vector3());
    const radius = Math.max(bounds.getSize(new Vector3()).length() / 2, 0.001);
    let direction = camera.position.clone().sub(controls.target).normalize();
    if (view) {
      // Standard views follow the current body's heading and robot axis convention.
      let reference = null;
      modelRoot.traverse(node => {
        if (isWorldVisible(node) && (node.name === 'PhysicsBody_身体' || node.name === activeRobot.rootNode)) reference = node;
      });
      const rotation = reference?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
      const front = new Vector3(...(activeRobot.id === 'quad' ? [1, 0, 0] : [0, 1, 0])).applyQuaternion(rotation);
      front.y = 0; front.normalize();
      if (front.lengthSq() < 0.01) front.set(0, 0, 1);
      const right = front.clone().cross(new Vector3(0, 1, 0)).normalize();
      direction = view === 'top' ? new Vector3(0, 1, 0.0001)
        : view === 'front' ? front : view === 'right' ? right : front.add(right).add(new Vector3(0, 1, 0)).normalize();
    }
    if (!direction.lengthSq()) direction.set(1, 1, 1).normalize();
    const damping = controls.enableDamping;
    controls.enableDamping = false; controls.update();
    controls.target.copy(center);
    const distance = fitDistance(radius, camera.fov, camera.aspect);
    controls.maxDistance = Math.max(controls.maxDistance, distance * 2);
    camera.position.copy(center).addScaledVector(direction, distance);
    camera.updateProjectionMatrix(); controls.update(); controls.enableDamping = damping;
  }
  select.addEventListener('change', () => { frame(select.value); select.value = ''; }, { signal: abort.signal });
  element.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.action;
    if (action === 'fit') frame();
    if (action === 'contacts') showContacts = !showContacts;
    if (action === 'grid') grid.visible = !grid.visible;
    if (action === 'axes') axes.visible = !axes.visible;
    if (action === 'collision') collisionButton.click();
    update();
  }, { signal: abort.signal });
  function update() {
    const simulation = getSimulation();
    const physical = Boolean(simulation?.enabled);
    select.disabled = button('fit').disabled = !simulation;
    button('contacts').disabled = button('collision').disabled = !physical;
    button('contacts').setAttribute('aria-pressed', String(showContacts && physical));
    button('collision').setAttribute('aria-pressed', String(physical && collisionButton.getAttribute('aria-pressed') === 'true'));
    button('grid').setAttribute('aria-pressed', String(grid.visible));
    button('axes').setAttribute('aria-pressed', String(axes.visible));
    const points = physical && showContacts ? simulation.physics.getGroundContactPoints() : [];
    while (contacts.children.length < points.length) {
      const marker = new Mesh(geometry, material); marker.renderOrder = 30; contacts.add(marker);
    }
    contacts.children.forEach((marker, i) => {
      marker.visible = i < points.length;
      if (marker.visible) marker.position.set(points[i].x, points[i].y, points[i].z);
    });
  }
  update();
  return { update, dispose() { abort.abort(); element.remove(); contacts.removeFromParent(); geometry.dispose(); material.dispose(); } };
}
