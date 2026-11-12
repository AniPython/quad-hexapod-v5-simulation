import { poseOptions, poses } from './poses.js';
import { presetBodyPose } from './motionEditor.js';

export function createQuickPoseMenu(trigger) {
  const abort = new AbortController();
  const menu = document.createElement('div');
  menu.id = 'quick-pose-menu'; menu.className = 'quick-pose-menu';
  menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', '快捷姿态');
  menu.hidden = true;
  trigger.innerHTML = '快捷姿态 <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';
  trigger.setAttribute('aria-haspopup', 'menu'); trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', menu.id);
  const items = [];
  for (const [title, ids] of [['基础姿态', ['stand', 'lieDown', 'lowerBody', 'raiseBody']], ['抬腿动作', ['liftLeftFront', 'liftRightFront']]]) {
    const heading = document.createElement('div'); heading.className = 'quick-pose-heading'; heading.textContent = title;
    heading.setAttribute('role', 'presentation'); menu.append(heading);
    for (const id of ids) {
      const preset = poseOptions.find(option => option.id === id);
      if (!preset) continue;
      const item = document.createElement('button');
      item.type = 'button'; item.setAttribute('role', 'menuitem'); item.tabIndex = -1; item.dataset.pose = id;
      const icons = { stand: 'M4 15h16M6 10h12M8 10v5m8-5v5', lieDown: 'M4 15h16M6 12h12', lowerBody: 'M5 17h14M12 4v9m-4-4 4 4 4-4', raiseBody: 'M5 17h14M12 13V4m-4 4 4-4 4 4', liftLeftFront: 'M4 9h6v6h10M7 9V5m-2 2 2-2 2 2', liftRightFront: 'M20 9h-6v6H4M17 9V5m-2 2 2-2 2 2' };
      item.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[id]}"/></svg><span>${preset.label}<small hidden>转为关节角度帧</small></span>`;
      menu.append(item); items.push(item);
    }
  }
  document.body.append(menu);
  const listen = (node, type, callback, options = {}) => node.addEventListener(type, callback, { ...options, signal: abort.signal });
  function close(focus = false) {
    menu.hidden = true; trigger.setAttribute('aria-expanded', 'false');
    if (focus && !trigger.disabled) trigger.focus({ preventScroll: true });
  }
  function open(last = false) {
    if (trigger.disabled) return;
    menu.hidden = false;
    const rect = trigger.getBoundingClientRect();
    menu.style.maxHeight = `${Math.max(120, window.innerHeight - 16)}px`;
    const height = menu.offsetHeight;
    menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, rect.bottom + height + 8 <= window.innerHeight ? rect.bottom + 6 : rect.top - height - 6)}px`;
    trigger.setAttribute('aria-expanded', 'true');
    items[last ? items.length - 1 : 0]?.focus({ preventScroll: true });
  }
  listen(trigger, 'click', () => menu.hidden ? open() : close());
  listen(trigger, 'keydown', event => {
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); open(event.key === 'ArrowUp'); }
  });
  listen(menu, 'click', event => {
    const item = event.target.closest('[data-pose]');
    if (!item) return;
    close(true);
    trigger.dispatchEvent(new CustomEvent('pose-select', { detail: item.dataset.pose }));
  });
  listen(menu, 'keydown', event => {
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    } else if (event.key === 'Tab') close(true);
  });
  listen(document, 'pointerdown', event => { if (!menu.contains(event.target) && !trigger.contains(event.target)) close(); });
  listen(document, 'focusin', event => { if (!menu.contains(event.target) && !trigger.contains(event.target)) close(); });
  listen(window, 'resize', () => close());
  listen(document, 'scroll', event => { if (!menu.contains(event.target)) close(); }, { capture: true });
  return {
    update(bodyMode) {
      if (trigger.disabled) close();
      for (const item of items) item.querySelector('small').hidden = !(bodyMode && !presetBodyPose(poses[item.dataset.pose]));
    },
    dispose() { abort.abort(); menu.remove(); },
  };
}
