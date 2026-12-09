import test from 'node:test';
import assert from 'node:assert/strict';
import { bindSliderDrag } from '../src/sliderDrag.js';

function setup() {
  const view = new EventTarget(), slider = new EventTarget();
  Object.assign(slider, { ownerDocument: { defaultView: view }, value: '90', min: '0', max: '180',
    focus() {}, getBoundingClientRect: () => ({ width: 306 }),
    setPointerCapture() {}, hasPointerCapture: () => false });
  const dispose = bindSliderDrag(slider, { getBoundingClientRect: () => ({ left: 100, right: 206, top: 0, bottom: 34, width: 106 }) });
  let inputs = 0, changes = 0;
  slider.addEventListener('input', () => inputs++);
  slider.addEventListener('change', () => changes++);
  function pointer(type, x) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { pointerId: 1, button: 0, clientX: x, clientY: 17 });
    slider.dispatchEvent(event);
    return event;
  }
  return { slider, view, pointer, dispose, counts: () => [inputs, changes] };
}

test('抓住宽滑块任意位置不会跳值，等距离拖动产生相同变化', () => {
  for (const x of [101, 153, 205]) {
    const { slider, pointer, counts, dispose } = setup();
    assert.equal(pointer('pointerdown', x).defaultPrevented, true);
    pointer('pointermove', x);
    assert.equal(slider.value, '90');
    assert.deepEqual(counts(), [0, 0]);
    pointer('pointermove', x + 20);
    assert.equal(slider.value, '108');
    pointer('pointerup', x + 20);
    assert.deepEqual(counts(), [1, 1]);
    dispose();
  }
});

test('轨道点击保持原生行为，拖动限制范围且取消或失焦只结束一次', () => {
  const { slider, view, pointer, counts, dispose } = setup();
  assert.equal(pointer('pointerdown', 50).defaultPrevented, false);
  pointer('pointermove', 70);
  assert.equal(slider.value, '90');
  pointer('pointerdown', 101);
  pointer('pointermove', 1000);
  assert.equal(slider.value, '180');
  pointer('pointermove', -1000);
  assert.equal(slider.value, '0');
  view.dispatchEvent(new Event('blur'));
  pointer('pointercancel', 101);
  pointer('pointermove', 153);
  assert.equal(slider.value, '0');
  assert.deepEqual(counts(), [2, 1]);
  dispose();
});
