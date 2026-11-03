import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosePanelVisibility } from '../src/posePanelVisibility.js';

function panel() {
  const attributes = new Map([['aria-controls', 'content']]);
  const toggle = new EventTarget();
  toggle.getAttribute = key => attributes.get(key);
  toggle.setAttribute = (key, value) => attributes.set(key, value);
  const minimize = new EventTarget();
  const content = {};
  let focused = null;
  let finished = 0;
  toggle.focus = () => { focused = toggle; };
  minimize.focus = () => { focused = minimize; };
  const classes = new Set();
  const element = {
    querySelector: selector => ({
      '.body-pose-toggle': toggle, '#content': content, '.body-pose-minimize': minimize,
    })[selector],
    classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) },
  };
  const abort = new AbortController();
  const visibility = createPosePanelVisibility({
    element, signal: abort.signal, finishInteraction: () => { finished++; },
  });
  return { ...visibility, element, toggle, minimize, content, attributes, classes, abort,
    get focused() { return focused; }, get finished() { return finished; } };
}

test('pose panels are exclusive across servo/body/foot modes and reopen on entry', () => {
  const body = panel(), foot = panel();
  function switchMode(mode) {
    body.setActive(mode === 'body');
    foot.setActive(mode === 'foot');
  }
  assert.equal(body.element.hidden, true);
  assert.equal(foot.element.hidden, true);
  for (const mode of ['body', 'foot', 'servo', 'foot', 'body', 'servo']) {
    switchMode(mode);
    for (const [name, view] of [['body', body], ['foot', foot]]) {
      const active = mode === name;
      assert.equal(view.element.hidden, !active);
      assert.equal(view.content.hidden, !active);
      assert.equal(view.classes.has('is-expanded'), active);
      assert.equal(view.attributes.get('aria-expanded'), String(active));
      assert.equal(view.focused, null, 'automatic changes must not steal focus');
    }
  }
});

test('same-mode updates preserve manual collapse; leaving finishes interaction', () => {
  const view = panel();
  view.setActive(true);
  view.minimize.dispatchEvent(new Event('click'));
  assert.equal(view.element.hidden, false);
  assert.equal(view.content.hidden, true);
  assert.equal(view.toggle.hidden, false);
  assert.equal(view.focused, view.toggle);
  view.setActive(true); // Frame selection, edits, playback and read-only updates.
  assert.equal(view.content.hidden, true);
  view.toggle.dispatchEvent(new Event('click'));
  assert.equal(view.content.hidden, false);
  assert.equal(view.focused, view.minimize);
  const before = view.finished;
  view.setActive(false);
  assert.equal(view.finished, before + 1);
  view.setActive(false);
  assert.equal(view.finished, before + 1, 'inactive refreshes are idempotent');
  view.setActive(true);
  assert.equal(view.content.hidden, false);
  view.abort.abort();
  view.minimize.dispatchEvent(new Event('click'));
  assert.equal(view.content.hidden, false, 'disposed listeners must not run');
});
