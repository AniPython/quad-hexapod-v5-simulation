// Preserve the grab point on wide range thumbs; track clicks remain native.
export function bindSliderDrag(slider, thumb) {
  let drag = null;
  const view = slider.ownerDocument.defaultView;
  function finish(event) {
    if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.id)) return;
    const { id, changed } = drag;
    drag = null;
    if (slider.hasPointerCapture(id)) slider.releasePointerCapture(id);
    if (changed) slider.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function down(event) {
    if (slider.disabled || event.button !== 0 || drag) return;
    const bounds = thumb.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    const travel = slider.getBoundingClientRect().width - bounds.width;
    if (travel <= 0) return;
    event.preventDefault();
    slider.focus({ preventScroll: true });
    drag = { id: event.pointerId, x: event.clientX, value: Number(slider.value),
      scale: (Number(slider.max) - Number(slider.min)) / travel, changed: false };
    slider.setPointerCapture(event.pointerId);
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (slider.disabled) { finish(event); return; }
    event.preventDefault();
    const value = Math.max(Number(slider.min), Math.min(Number(slider.max),
      drag.value + (event.clientX - drag.x) * drag.scale));
    const before = slider.value;
    slider.value = String(value);
    if (slider.value !== before) {
      drag.changed = true;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  slider.addEventListener('pointerdown', down);
  slider.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) slider.addEventListener(type, finish);
  view.addEventListener('blur', finish);
  return () => {
    finish({});
    slider.removeEventListener('pointerdown', down);
    slider.removeEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) slider.removeEventListener(type, finish);
    view.removeEventListener('blur', finish);
  };
}
