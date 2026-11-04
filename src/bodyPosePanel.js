import { createMeshHighlight, isWorldVisible } from './meshHighlight.js';
import { activeRobot } from './robotProfile.js';
import { createPosePanelVisibility } from './posePanelVisibility.js';
import { Plane, Raycaster, Vector2, Vector3 } from 'three';
import { solveBodyPose } from './bodyIK.js';

export function createBodyPosePanel({ camera, controls, canvas, modelRoot, onBeforeEdit, onPose, onEditEnd }) {
  const element = document.createElement('section');
  element.className = 'body-pose-panel';
  element.innerHTML = `<button type="button" class="body-pose-toggle" aria-expanded="false" aria-controls="body-pose-content">身体姿态编辑器</button>
    <div id="body-pose-content" hidden>
    <div class="body-pose-titlebar"><span>身体姿态编辑器</span><button type="button" class="body-pose-minimize" aria-label="最小化身体姿态编辑器" title="最小化"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10"/></svg></button></div>
    <svg class="body-pose-xy" viewBox="0 0 200 200" tabindex="0" role="group" aria-label="X/Y 坐标控制区，拖动圆点或使用方向键调整，Home 归零">
      <path class="body-pose-xy-grid" d="M56 12V188M144 12V188M12 56H188M12 144H188"/>
      <path class="body-pose-xy-axes" d="M12 100H188M100 12V188M184 96L188 100L184 104M96 16L100 12L104 16"/>
      <text x="180" y="91">X</text><text x="109" y="23">Y</text>
      <circle class="body-pose-xy-dot" cx="100" cy="100" r="8"/>
    </svg>
    <div class="body-pose-sliders servo-grid">
    <div class="body-pose-height servo-row">
      <div class="body-pose-name"><label for="body-z" title="下肢基准角度，不是空间高度">基准腿角</label><div class="body-pose-value-controls"><button type="button" class="body-pose-reset" aria-label="基准腿角恢复到 30°">复位</button><input class="body-pose-number" type="number" min="0" max="90" step="5" value="30" aria-label="基准腿角，度"></div></div>
      <div class="servo-slider-track"><input id="body-z" type="range" min="0" max="90" step="5" value="30"><span id="body-z-value" class="servo-slider-thumb-label" aria-hidden="true"><span>30 °</span></span></div>
    </div>
    </div>
    <button type="button" class="body-pose-zero"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.64 6.36M3 4v7h7"/></svg><span>重置姿态偏移</span></button>
    <p class="body-pose-status" role="status">切换到时间轴“编辑”，选择身体姿态帧后，拖动机器人可调整 X/Y。</p></div>`;
  document.querySelector('#app').append(element);
  const saveState = document.createElement('p');
  saveState.className = 'pose-save-state';
  saveState.setAttribute('role', 'status');
  saveState.title = '写入关键帧不等于导出文件';
  element.querySelector('.body-pose-titlebar').after(saveState);
  const content = element.querySelector('#body-pose-content');
  const status = element.querySelector('.body-pose-status');
  const zero = element.querySelector('.body-pose-zero');
  const xyPad = element.querySelector('.body-pose-xy');
  const xyDot = element.querySelector('.body-pose-xy-dot');
  zero.title = '平移和旋转归零，保留基准腿角';
  const height = element.querySelector('#body-z');
  const heightValue = element.querySelector('#body-z-value');
  const heightNumber = element.querySelector('.body-pose-height .body-pose-number');
  const heightReset = element.querySelector('.body-pose-height .body-pose-reset');
  let padPointer = null;
  const rows = new Map(), values = { x: 0, y: 0, r: 0, z: 30, rx: 0, ry: 0 };
  let controller = null, editable = false, drag = null;
  const hover = createMeshHighlight('#2563eb');
  function clearHover() { hover.clear(); canvas.classList.remove('body-draggable', 'body-dragging'); }
  const abort = new AbortController();
  const listen = (node, type, handler, options = {}) => node.addEventListener(type, handler, { ...options, signal: abort.signal });
  for (const [key, limit, unit] of [['x', 50, 'mm'], ['y', 50, 'mm'], ['rx', 25, '°'], ['ry', 25, '°'], ['r', 25, '°']]) {
    const row = document.createElement('div');
    row.className = 'servo-row';
    row.innerHTML = `<div class="body-pose-name"><label for="body-${key}">${{ x: '左右 X', y: '前后 Y', rx: '绕 X 旋转', ry: '绕 Y 旋转', r: '转向 RZ' }[key]}</label><div class="body-pose-value-controls"><button type="button" class="body-pose-reset" aria-label="${key === 'r' ? 'RZ' : key.toUpperCase()} 复位到 0">复位</button><input class="body-pose-number" type="number" min="${-limit}" max="${limit}" step="1" value="0" aria-label="${key === 'r' ? 'RZ' : key.toUpperCase()} ${unit}"></div></div>
      <div class="servo-slider-track"><input id="body-${key}" type="range" min="${-limit}" max="${limit}" step="1" value="0"><span class="servo-slider-thumb-label" aria-hidden="true"><span>0 ${unit}</span></span></div>`;
    element.querySelector('.body-pose-sliders').append(row);
    const range = row.querySelector('[type=range]'), number = row.querySelector('[type=number]'), label = row.querySelector('.servo-slider-thumb-label');
    const reset = row.querySelector('.body-pose-reset');
    rows.set(key, { range, number, label, reset, limit, unit });
    listen(reset, 'click', () => {
      if (!controller || !editable) return;
      values[key] = 0;
      apply();
      onEditEnd();
    });
    for (const input of [range, number]) {
      listen(input, 'input', () => {
        if (!input.value.trim() || !Number.isFinite(input.valueAsNumber)) return;
        values[key] = Math.round(Math.max(-limit, Math.min(limit, input.valueAsNumber)));
        apply();
      });
      listen(input, input === number ? 'blur' : 'change', () => { number.value = String(values[key]); refresh(); onEditEnd(); });
    }
  }
  const sliderGroup = element.querySelector('.body-pose-sliders');
  for (const [key, title] of [['x', '平移 · mm'], ['rx', '旋转 · °']]) {
    const heading = document.createElement('h3');
    heading.className = 'pose-group-heading';
    heading.textContent = title;
    sliderGroup.insertBefore(heading, rows.get(key).range.closest('.servo-row'));
  }
  const heightHint = document.createElement('p');
  heightHint.className = 'pose-height-hint';
  heightHint.textContent = '0° 最高 · 90° 趴下';
  element.querySelector('.body-pose-height').append(heightHint);
  for (const button of element.querySelectorAll('.body-pose-reset')) {
    button.title = button.getAttribute('aria-label');
    button.textContent = '↺';
    button.parentElement.append(button);
  }
  for (const input of element.querySelectorAll('.body-pose-number')) {
    const unit = document.createElement('span');
    unit.className = 'pose-unit';
    unit.textContent = ['body-z', 'body-r', 'body-rx', 'body-ry'].includes(input.closest('.servo-row').querySelector('[type=range]').id) ? '°' : 'mm';
    input.after(unit);
  }
  function setHeight(value) {
    values.z = Math.round(Math.max(0, Math.min(90, value)) / 5) * 5;
    apply();
  }
  for (const input of [height, heightNumber]) {
    listen(input, 'input', () => {
      if (!controller || !editable || !input.value.trim() || !Number.isFinite(input.valueAsNumber)) return;
      setHeight(input.valueAsNumber);
    });
  }
  for (const input of [height, heightNumber]) {
    listen(input, input === heightNumber ? 'blur' : 'change', () => { heightNumber.value = String(values.z); refresh(); onEditEnd(); });
  }
  listen(heightReset, 'click', () => {
    if (controller && editable) { setHeight(30); onEditEnd(); }
  });
  function refresh() {
    height.value = String(values.z);
    if (document.activeElement !== heightNumber) heightNumber.value = height.value;
    heightValue.firstElementChild.textContent = `${values.z} °`;
    const heightFraction = values.z / 90;
    heightValue.style.left = `calc(${heightFraction * 100}% + var(--servo-thumb-width) * ${0.5 - heightFraction})`;
    height.disabled = heightNumber.disabled = heightReset.disabled = !controller || !editable;
    for (const [key, { range, number, label, reset, limit, unit }] of rows) {
      range.value = String(Math.round(values[key]));
      if (document.activeElement !== number) number.value = range.value;
      label.firstElementChild.textContent = `${Math.round(values[key])} ${unit}`;
      const t = (values[key] + limit) / (2 * limit);
      label.style.left = `calc(${t * 100}% + var(--servo-thumb-width) * ${0.5 - t})`;
      range.disabled = number.disabled = reset.disabled = !controller || !editable;
    }
    zero.disabled = !controller || !editable;
    xyDot.setAttribute('cx', String(100 + values.x / 50 * 88));
    xyDot.setAttribute('cy', String(100 - values.y / 50 * 88));
    xyPad.setAttribute('aria-disabled', String(!controller || !editable));
    xyPad.tabIndex = controller && editable ? 0 : -1;
    xyPad.setAttribute('aria-label', `X/Y 坐标控制区，X ${Math.round(values.x)} mm，Y ${Math.round(values.y)} mm。拖动或用方向键调整，Home 归零`);
  }
  function apply() {
    if (!controller || !editable) return;
    const requested = { ...values };
    onBeforeEdit();
    Object.assign(values, requested);
    const result = solveBodyPose(values);
    controller.applyPose(result.pose);
    onPose(result.pose, { ...values });
    status.hidden = false;
    status.textContent = `${result.maxError > 1 ? '近似姿态' : '目标姿态'} · 最大脚端误差 ${result.maxError.toFixed(2)} mm。保存仍为舵机角度。`;
    refresh();
  }
  function endDrag() {
    clearHover();
    if (!drag) return;
    const previous = drag; drag = null;
    controls.enabled = previous.controlsEnabled;
    if (canvas.hasPointerCapture(previous.id)) canvas.releasePointerCapture(previous.id);
    onEditEnd();
  }
  function updatePad(event) {
    const rect = xyPad.getBoundingClientRect();
    values.x = Math.round(Math.max(-50, Math.min(50, ((event.clientX - rect.left) / rect.width * 200 - 100) / 88 * 50)));
    values.y = Math.round(Math.max(-50, Math.min(50, (100 - (event.clientY - rect.top) / rect.height * 200) / 88 * 50)));
    apply();
  }
  function endPadDrag() {
    if (padPointer === null) return;
    const id = padPointer;
    padPointer = null;
    if (xyPad.hasPointerCapture(id)) xyPad.releasePointerCapture(id);
    xyPad.classList.remove('is-dragging');
    onEditEnd();
  }
  listen(xyPad, 'pointerdown', event => {
    if (!controller || !editable || event.button !== 0 || padPointer !== null) return;
    event.preventDefault();
    xyPad.focus({ preventScroll: true });
    padPointer = event.pointerId;
    xyPad.setPointerCapture(padPointer);
    xyPad.classList.add('is-dragging');
    updatePad(event);
  });
  listen(xyPad, 'pointermove', event => {
    if (event.pointerId === padPointer) updatePad(event);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(xyPad, type, event => {
    if (event.pointerId === padPointer) endPadDrag();
  });
  listen(xyPad, 'keydown', event => {
    if (!controller || !editable || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(event.key)) return;
    event.preventDefault();
    const step = 1;
    if (event.key === 'Home') { values.x = 0; values.y = 0; }
    else {
      const axis = ['ArrowLeft', 'ArrowRight'].includes(event.key) ? 'x' : 'y';
      const direction = ['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 1;
      values[axis] = Math.round(Math.max(-50, Math.min(50, values[axis] + direction * step)));
    }
    apply(); onEditEnd();
  });
  listen(zero, 'click', () => { Object.assign(values, { x: 0, y: 0, r: 0, z: values.z, rx: 0, ry: 0 }); apply(); onEditEnd(); });
  const visibility = createPosePanelVisibility({
    element, signal: abort.signal,
    finishInteraction: () => { endDrag(); endPadDrag(); },
  });
  const ray = new Raycaster(), pointer = new Vector2();
  function setRay(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(pointer, camera);
  }
  function pickBody() {
    const hit = ray.intersectObject(modelRoot, true).find(value => isWorldVisible(value.object));
    for (let node = hit?.object; node && node !== modelRoot; node = node.parent) {
      if (node.name === activeRobot.bodyNode) return hit;
    }
    return null;
  }
  listen(canvas, 'pointerdown', event => {
    if (content.hidden || !controller || !editable || event.button !== 0) return;
    setRay(event);
    const hit = pickBody();
    if (!hit) return;
    hover.set(hit.object);
    canvas.classList.add('body-dragging');
    const plane = new Plane(new Vector3(0, 1, 0), -hit.point.y);
    drag = { id: event.pointerId, plane, start: hit.point.clone(), values: { ...values }, controlsEnabled: controls.enabled };
    controls.enabled = false;
    canvas.setPointerCapture(event.pointerId);
    event.stopImmediatePropagation(); event.preventDefault();
  }, { capture: true });
  listen(canvas, 'pointermove', event => {
    if (!drag) {
      if (content.hidden || element.hidden || !editable || !controller || event.buttons) { clearHover(); return; }
      setRay(event);
      const hit = pickBody();
      hover.set(hit?.object);
      canvas.classList.toggle('body-draggable', Boolean(hit));
      return;
    }
    if (event.pointerId !== drag.id) return;
    event.stopImmediatePropagation();
    setRay(event);
    const point = ray.ray.intersectPlane(drag.plane, new Vector3());
    if (!point) return;
    values.x = Math.round(Math.max(-50, Math.min(50, drag.values.x + (point.x - drag.start.x) * 1000)));
    values.y = Math.round(Math.max(-50, Math.min(50, drag.values.y - (point.z - drag.start.z) * 1000)));
    apply();
  }, { capture: true });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, type, event => {
    if (!drag || event.pointerId !== drag.id) return;
    event.stopImmediatePropagation(); endDrag();
  }, { capture: true });
  listen(canvas, 'pointerleave', () => { if (!drag) clearHover(); });
  listen(window, 'blur', endDrag);
  refresh();
  return {
    setActive: visibility.setActive,
    setSaveStatus(text) { saveState.textContent = text; },
    get isDragging() { return Boolean(drag); },
    syncFrame(frame) {
      const body = frame?.editMode === 'body';
      Object.assign(values, { x: 0, y: 0, r: 0, z: 30, rx: 0, ry: 0 }, body ? frame.bodyPose : {});
      for (const key of ['x', 'y', 'r', 'rx', 'ry']) values[key] = Math.round(values[key]);
      status.textContent = body ? '' : '当前不是身体姿态帧；切换为身体姿态帧后可编辑。';
      status.hidden = body;
      refresh();
    },
    connect(value) { controller = value; refresh(); },
    setEditable(value) { editable = value; if (!editable) { endDrag(); endPadDrag(); } refresh(); },
    dispose() { endDrag(); endPadDrag(); abort.abort(); element.remove(); },
  };
}
