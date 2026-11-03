import { MathUtils, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { activeRobot } from './robotProfile.js';
import { robotConfig, servoGroups } from './robotConfig.js';

export function limbJoint(object, root, legs = activeRobot.legAssemblies) {
  for (let node = object; node && node !== root; node = node.parent) {
    for (const leg of legs) {
      if (node.name === leg.upperLink) return `${leg.name}U`;
      if (node.name === leg.lowerLimb) return `${leg.name}D`;
    }
  }
  return null;
}

// Both renderers keep the joint origin on the ancestor of the moving limb.
export function jointDragFrame(object, name, config = robotConfig[name]) {
  for (let node = object; node; node = node.parent) {
    const physical = node.name === `PhysicsBody_${name}`;
    if (!physical && node.name !== config.node) continue;
    const axis = physical ? new Vector3(...config.pivotAxis)
      : new Vector3(config.axis === 'x' ? 1 : 0, config.axis === 'y' ? 1 : 0, config.axis === 'z' ? 1 : 0);
    return { origin: node.getWorldPosition(new Vector3()),
      axis: axis.applyQuaternion(node.getWorldQuaternion(new Quaternion())).normalize() };
  }
  return null;
}

export function projectDragPoint(frame, angle, camera, rect) {
  const point = frame.point.clone().sub(frame.origin)
    .applyAxisAngle(frame.axis, MathUtils.degToRad((angle - frame.startAngle) * frame.direction))
    .add(frame.origin).project(camera);
  return new Vector2((point.x + 1) * rect.width / 2, (1 - point.y) * rect.height / 2);
}

// Fit the grabbed point to its projected rotation arc. Prefer the current branch
// when an edge-on joint projects both sides of its arc onto the same pixels.
export function angleForPointer(frame, target, previous, camera, rect) {
  let best = previous, score = Infinity;
  const evaluate = angle => {
    const distance = projectDragPoint(frame, angle, camera, rect).distanceToSquared(target)
      + 0.01 * (angle - previous) ** 2;
    if (distance < score) { score = distance; best = angle; }
  };
  evaluate(previous);
  for (let angle = frame.min; angle <= frame.max; angle++) evaluate(angle);
  const coarse = best;
  for (let angle = Math.max(frame.min, coarse - 1); angle <= Math.min(frame.max, coarse + 1); angle += 0.1) evaluate(angle);
  return MathUtils.clamp(Math.round(best * 10) / 10, frame.min, frame.max);
}

export function createJointDrag({ canvas, camera, controls, modelRoot, onBeforeEdit, onPose, onEditEnd }) {
  const abort = new AbortController(), ray = new Raycaster();
  let controller = null, editable = false, drag = null, highlighted = null;
  const hint = document.createElement('div');
  hint.className = 'joint-drag-hint';
  hint.hidden = true;
  document.body.append(hint);
  const listen = (target, type, fn) => target.addEventListener(type, fn, { capture: true, signal: abort.signal });
  const visible = object => {
    for (let node = object; node; node = node.parent) if (!node.visible) return false;
    return true;
  };
  function highlight(object) {
    if (highlighted?.object === object) return;
    if (highlighted) {
      highlighted.object.material = highlighted.original;
      highlighted.copies.forEach(material => material.dispose());
      highlighted = null;
    }
    if (!object?.material) return;
    const original = object.material;
    const copies = (Array.isArray(original) ? original : [original]).map(material => {
      const copy = material.clone();
      if (copy.emissive) { copy.emissive.set('#2563eb'); copy.emissiveIntensity = 0.6; }
      else copy.color?.set('#60a5fa');
      return copy;
    });
    object.material = Array.isArray(original) ? copies : copies[0];
    highlighted = { object, original, copies };
  }
  function clearHover() { highlight(null); hint.hidden = true; canvas.classList.remove('joint-draggable', 'joint-dragging'); }
  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2), camera);
    const hit = ray.intersectObject(modelRoot, true).find(value => visible(value.object));
    const name = hit && limbJoint(hit.object, modelRoot);
    return name ? { ...hit, name } : null;
  }
  function showHint(event, name, angle) {
    const label = servoGroups.find(group => group.name === name.slice(0, 2))?.label ?? name;
    hint.textContent = `${label}${name.endsWith('U') ? '上关节' : '下关节'} · ${angle.toFixed(1)}°${drag ? '' : ' · 拖动调整'}`;
    hint.hidden = false;
    hint.style.left = `${Math.max(8, Math.min(event.clientX + 16, window.innerWidth - hint.offsetWidth - 8))}px`;
    hint.style.top = `${Math.max(8, Math.min(event.clientY + 16, window.innerHeight - hint.offsetHeight - 8))}px`;
  }
  function finish() {
    if (!drag) { clearHover(); return; }
    const previous = drag; drag = null;
    controls.enabled = previous.controlsEnabled;
    if (canvas.hasPointerCapture(previous.id)) canvas.releasePointerCapture(previous.id);
    clearHover();
    onEditEnd();
  }
  listen(canvas, 'pointerdown', event => {
    if (!editable || !controller || drag || event.button !== 0 || !event.isPrimary) return;
    const hit = pick(event);
    if (!hit) return;
    const frame = jointDragFrame(hit.object, hit.name);
    if (!frame) return;
    onBeforeEdit();
    const config = robotConfig[hit.name], angle = controller.getServoAngles()[hit.name];
    drag = { ...frame, point: hit.point.clone(), startAngle: angle, angle,
      direction: config.direction, min: config.min, max: config.max,
      name: hit.name, id: event.pointerId, controlsEnabled: controls.enabled,
      rect: canvas.getBoundingClientRect(), start: new Vector2(event.clientX, event.clientY) };
    drag.screenPoint = projectDragPoint(drag, angle, camera, drag.rect);
    controls.enabled = false;
    canvas.setPointerCapture(event.pointerId);
    highlight(hit.object);
    canvas.classList.add('joint-dragging');
    showHint(event, hit.name, angle);
    event.stopImmediatePropagation(); event.preventDefault();
  });
  listen(canvas, 'pointermove', event => {
    if (drag) {
      if (event.pointerId !== drag.id) return;
      event.stopImmediatePropagation(); event.preventDefault();
      const target = new Vector2(event.clientX, event.clientY).sub(drag.start).add(drag.screenPoint);
      const angle = angleForPointer(drag, target, drag.angle, camera, drag.rect);
      if (angle !== drag.angle) {
        drag.angle = controller.setServoAngle(drag.name, angle);
        onPose(controller.getServoAngles(), drag.name, drag.angle);
      }
      showHint(event, drag.name, drag.angle);
      return;
    }
    if (!editable || !controller || event.buttons) { clearHover(); return; }
    const hit = pick(event);
    highlight(hit?.object);
    canvas.classList.toggle('joint-draggable', Boolean(hit));
    if (hit) showHint(event, hit.name, controller.getServoAngles()[hit.name]);
    else hint.hidden = true;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, type, event => {
    if (drag?.id !== event.pointerId) return;
    event.stopImmediatePropagation(); finish();
  });
  listen(canvas, 'pointerleave', () => { if (!drag) clearHover(); });
  listen(window, 'blur', finish);
  listen(window, 'resize', finish);
  listen(document, 'visibilitychange', () => { if (document.hidden) finish(); });
  return {
    connect(value) { controller = value; },
    setEditable(value) { editable = value; if (!editable) finish(); },
    get isDragging() { return Boolean(drag); },
    finish,
    dispose() { finish(); abort.abort(); hint.remove(); },
  };
}
