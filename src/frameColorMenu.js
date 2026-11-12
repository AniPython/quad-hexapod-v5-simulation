import { frameColors, frameColor } from './frameColors.js';

export function createFrameColorMenu(trigger) {
  const abort = new AbortController();
  const menu = document.createElement('div');
  menu.id = 'frame-color-menu'; menu.className = 'quick-pose-menu frame-color-menu';
  menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', '帧颜色');
  menu.hidden = true;
  trigger.innerHTML = '<span class="frame-color-dot" aria-hidden="true"></span>帧颜色 <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';
  trigger.setAttribute('aria-haspopup', 'menu'); trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', menu.id);
  const items = frameColors.map(color => {
    const item = document.createElement('button');
    item.type = 'button'; item.tabIndex = -1; item.dataset.color = color.id;
    item.setAttribute('role', 'menuitemradio'); item.setAttribute('aria-checked', 'false');
    item.innerHTML = `<span class="frame-color-dot" style="background:${color.fill}" aria-hidden="true"></span><span>${color.label}</span><span class="frame-color-check" aria-hidden="true">✓</span>`;
    menu.append(item);
    return item;
  });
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
    const item = event.target.closest('[data-color]');
    if (!item) return;
    close(true);
    trigger.dispatchEvent(new CustomEvent('frame-color-select', { detail: item.dataset.color }));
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
    update(colors, disabled) {
      trigger.disabled = disabled;
      if (disabled) close();
      const unique = new Set(colors);
      const current = unique.size === 1 ? [...unique][0] : null;
      trigger.querySelector('.frame-color-dot').style.background = current ? frameColor(current).fill : '#cbd5e1';
      trigger.title = unique.size > 1 ? '所选帧含多种颜色，选择后统一设置' : '设置所选关键帧的标记颜色';
      for (const item of items) item.setAttribute('aria-checked', String(item.dataset.color === current));
    },
    dispose() { abort.abort(); menu.remove(); },
  };
}
