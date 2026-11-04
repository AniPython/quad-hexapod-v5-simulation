import { footToDisplay, displayToFoot } from './displayCoordinates.js';
import { createFootHandles } from './footHandles.js';
import { createPosePanelVisibility } from './posePanelVisibility.js';
import { Plane, Raycaster, Vector2, Vector3, Quaternion } from 'three';
import { activeRobot } from './robotProfile.js';
import { servoGroups } from './robotConfig.js';
import { footPosition, solveFootPosition } from './footIK.js';

export function createFootPosePanel({ camera, controls, canvas, modelRoot, onBeforeEdit, onPose, onEditEnd }) {
  const element = document.createElement('section');
  element.className = 'body-pose-panel foot-pose-panel is-expanded';
  element.hidden = true;
  element.innerHTML = `<button type="button" class="body-pose-toggle" aria-expanded="true" aria-controls="foot-pose-content" hidden>足尖坐标编程器</button>
    <div id="foot-pose-content">
    <div class="body-pose-titlebar"><span>足尖坐标编程器</span><button type="button" class="body-pose-minimize" aria-label="最小化足尖坐标编程器" title="最小化"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10"/></svg></button></div>
    <div class="body-pose-name"><label for="foot-pose-leg">选择腿</label><select id="foot-pose-leg" aria-label="足尖所属腿">${servoGroups.map(g => `<option value="${g.name}">${g.label} ${g.name}</option>`).join('')}</select></div>
    <div class="body-pose-sliders servo-grid">
    ${['x', 'y', 'z'].map(k => `<div class="servo-row"><div class="body-pose-name"><label for="foot-pose-${k}">${k.toUpperCase()}</label><div class="body-pose-value-controls"><input id="foot-pose-${k}" class="body-pose-number" type="number" step="0.1" data-axis="${k}" aria-label="足尖局部 ${k.toUpperCase()} 毫米"><span class="foot-pose-unit">mm</span></div></div><div class="servo-slider-track"><input type="range" min="-150" max="150" step="0.1" value="0" data-axis="${k}" aria-label="足尖局部 ${k.toUpperCase()} 毫米滑动条"><span class="servo-slider-thumb-label" aria-hidden="true"><span>0.0 mm</span></span></div></div>`).join('')}
    </div>
    <p>拖动足尖半透明圆球（或下肢），在屏幕平面移动足尖；旋转视角可改变拖动方向。坐标原点为该腿上关节轴心。</p>
    <p>机身局部坐标：X 向右 · Y 向前 · Z 向上</p>
    <p class="body-pose-status" role="status">每腿两个自由度，不可达目标会取近似位置。</p></div>`;
  document.querySelector('#app').append(element);
  const select = element.querySelector('select'), inputs = [...element.querySelectorAll('input[type=number]')], status = element.querySelector('.body-pose-status');
  const ranges = [...element.querySelectorAll('input[type=range]')];
  let sliderEdit = null;
  const saveState = document.createElement('p');
  saveState.className = 'pose-save-state';
  saveState.setAttribute('role', 'status');
  saveState.title = '写入关键帧不等于导出文件';
  element.querySelector('.body-pose-titlebar').after(saveState);
  const handles = createFootHandles(modelRoot);
  const content = element.querySelector('#foot-pose-content');
  const abort = new AbortController();
  const listen = (node, type, fn, options = {}) => node.addEventListener(type, fn, { ...options, signal: abort.signal });
  let controller = null, editable = false, drag = null, pose = null;
  const hip = () => new Vector3(...activeRobot.pivotGeometry[`${select.value}U`][0]);
  function updateHandles() { handles.update(Boolean(controller && editable && !element.hidden && !content.hidden)); }
  function clearHover() { handles.highlight(null); canvas.classList.remove('foot-draggable', 'foot-dragging'); }
  function refresh() {
    updateHandles();
    if (!pose) return;
    const p = footToDisplay(activeRobot, footPosition(activeRobot, select.value, pose).sub(hip())).multiplyScalar(1000);
    inputs.forEach(input => { if (document.activeElement !== input) input.value = p[input.dataset.axis].toFixed(1); input.disabled = !editable; });
    // A conservative bound for all foot positions: the two link lengths.
    const upper = new Vector3(...activeRobot.pivotGeometry[`${select.value}U`][0]);
    const lower = new Vector3(...activeRobot.pivotGeometry[`${select.value}D`][0]);
    const limit = Math.ceil((upper.distanceTo(lower) + lower.distanceTo(new Vector3(...activeRobot.footPadCenters[select.value]))) * 1000);
    ranges.forEach(range => {
      range.min = String(-limit); range.max = String(limit);
      const value = sliderEdit?.axis === range.dataset.axis ? sliderEdit.target[range.dataset.axis] * 1000 : p[range.dataset.axis];
      range.value = value.toFixed(1);
      range.disabled = !editable;
      const label = range.nextElementSibling;
      label.firstElementChild.textContent = `${Number(range.value).toFixed(1)} mm`;
      const fraction = (Number(range.value) + limit) / (2 * limit);
      label.style.left = `calc(${fraction * 100}% + var(--servo-thumb-width) * ${0.5 - fraction})`;
    });
    select.disabled = !editable;
  }
  function apply(target) {
    if (!editable || !controller) return;
    onBeforeEdit();
    const result = solveFootPosition(activeRobot, select.value, target, controller.getServoAngles());
    controller.applyPose(result.pose);
    pose = result.pose;
    onPose(result.pose);
    refresh();
    status.textContent = `${result.error > 1 ? '近似位置' : '已到达'} · 足尖误差 ${result.error.toFixed(2)} mm；数值框显示求解位置，拖动中的滑块显示目标。`;
  }
  const visibility = createPosePanelVisibility({
    element, signal: abort.signal,
    finishInteraction: () => { finishSlider(); endDrag(); },
  });
  listen(select, 'change', refresh);
  function finishSlider() {
    if (!sliderEdit) return;
    sliderEdit = null;
    onEditEnd();
    refresh();
  }
  ranges.forEach(range => {
    listen(range, 'input', () => {
      if (!editable || !controller || !Number.isFinite(range.valueAsNumber)) return;
      const axis = range.dataset.axis, value = range.valueAsNumber;
      if (sliderEdit?.axis !== axis) {
        finishSlider();
        onBeforeEdit();
        sliderEdit = { axis, target: footToDisplay(activeRobot, footPosition(activeRobot, select.value, controller.getServoAngles()).sub(hip())) };
      }
      sliderEdit.target[axis] = value / 1000;
      apply(displayToFoot(activeRobot, sliderEdit.target).add(hip()));
    });
    for (const type of ['change', 'pointerup', 'pointercancel', 'blur']) listen(range, type, finishSlider);
  });
  inputs.forEach(input => listen(input, 'change', () => {
    if (!inputs.every(i => i.value.trim() && Number.isFinite(i.valueAsNumber))) { refresh(); return; }
    const target = new Vector3();
    inputs.forEach(i => { target[i.dataset.axis] = i.valueAsNumber / 1000; });
    apply(displayToFoot(activeRobot, target).add(hip())); onEditEnd(); input.blur(); refresh();
  }));
  const ray = new Raycaster(), pointer = new Vector2();
  const visible = node => { for (; node; node = node.parent) if (!node.visible) return false; return true; };
  function setRay(e) {
    updateHandles();
    const rect = canvas.getBoundingClientRect();
    pointer.set((e.clientX - rect.left) / rect.width * 2 - 1, 1 - (e.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(pointer, camera);
  }
  function endDrag() {
    clearHover();
    if (!drag) return;
    const previous = drag; drag = null;
    controls.enabled = previous.controlsEnabled;
    if (canvas.hasPointerCapture(previous.id)) canvas.releasePointerCapture(previous.id);
    onEditEnd();
  }
  function pickFoot() {
    const sphere = handles.pick(ray);
    const hit = sphere ?? ray.intersectObject(modelRoot, true).find(h => visible(h.object));
    if (!hit) return null;
    const leg = activeRobot.legAssemblies.find(leg => {
      if (sphere) return leg.name === sphere.object.userData.footLeg;
      for (let node = hit.object; node && node !== modelRoot; node = node.parent) {
        if (node.name === leg.lowerLimb) return true;
      }
      return false;
    });
    return leg ? { hit, leg } : null;
  }
  listen(canvas, 'pointerdown', e => {
    if (content.hidden || !editable || !controller || e.button !== 0 || drag) return;
    setRay(e);
    const picked = pickFoot();
    if (!picked) return;
    const { hit, leg } = picked;
    select.value = leg.name;
    onBeforeEdit();
    pose = controller.getServoAngles(); refresh();
    // Physics visual body uses the calibrated root orientation; preview uses STEP_Root.
    let reference;
    modelRoot.traverse(n => { if (visible(n) && n.name === 'PhysicsBody_身体') reference = n; });
    if (!reference) modelRoot.traverse(n => { if (visible(n) && n.name === activeRobot.rootNode) reference = n; });
    if (!reference) return;
    drag = { id: e.pointerId, start: hit.point.clone(), foot: footPosition(activeRobot, leg.name, pose),
      inverseRotation: reference.getWorldQuaternion(new Quaternion()).invert(),
      plane: new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()), hit.point), controlsEnabled: controls.enabled };
    controls.enabled = false;
    handles.highlight(leg.name);
    canvas.classList.add('foot-dragging');
    canvas.setPointerCapture(e.pointerId);
    e.stopImmediatePropagation(); e.preventDefault();
  }, { capture: true });
  listen(canvas, 'pointermove', e => {
    if (!drag) {
      if (content.hidden || element.hidden || !editable || !controller || e.buttons) { clearHover(); return; }
      setRay(e);
      const picked = pickFoot();
      handles.highlight(picked?.leg.name ?? null);
      canvas.classList.toggle('foot-draggable', Boolean(picked));
      return;
    }
    if (drag.id !== e.pointerId) return;
    e.stopImmediatePropagation(); setRay(e);
    const point = ray.ray.intersectPlane(drag.plane, new Vector3());
    if (point) apply(point.sub(drag.start).applyQuaternion(drag.inverseRotation).add(drag.foot));
  }, { capture: true });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, type, e => {
    if (drag?.id === e.pointerId) { e.stopImmediatePropagation(); endDrag(); }
  }, { capture: true });
  listen(window, 'blur', endDrag);
  listen(canvas, 'pointerleave', () => { if (!drag) clearHover(); });
  return {
    updateHandles,
    setActive(value) { visibility.setActive(value); updateHandles(); },
    setSaveStatus(text) { saveState.textContent = text; },
    get isDragging() { return Boolean(drag); },
    connect(value) { controller = value; pose = value.getServoAngles(); refresh(); },
    syncFrame(frame) { if (frame) pose = frame.servos; refresh(); },
    setEditable(value) { editable = value; if (!value) { finishSlider(); endDrag(); } refresh(); },
    dispose() { finishSlider(); endDrag(); abort.abort(); handles.dispose(); element.remove(); },
  };
}
