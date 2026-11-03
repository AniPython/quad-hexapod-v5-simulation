// Visibility follows the selected frame type; editability is managed separately.
export function createPosePanelVisibility({ element, signal, finishInteraction }) {
  const toggle = element.querySelector('.body-pose-toggle');
  const content = element.querySelector(`#${toggle.getAttribute('aria-controls')}`);
  const minimize = element.querySelector('.body-pose-minimize');
  let active = false;

  function setExpanded(open, focus = false) {
    content.hidden = !open;
    toggle.hidden = open;
    toggle.setAttribute('aria-expanded', String(open));
    element.classList.toggle('is-expanded', open);
    if (!open) finishInteraction();
    if (focus && active) (open ? minimize : toggle).focus({ preventScroll: true });
  }

  element.hidden = true;
  setExpanded(false);
  toggle.addEventListener('click', () => setExpanded(true, true), { signal });
  minimize.addEventListener('click', () => setExpanded(false, true), { signal });

  return {
    setActive(value) {
      const next = Boolean(value);
      if (next === active) return;
      active = next;
      element.hidden = !active;
      // Opening due to a mode change must not steal keyboard focus from the switch.
      setExpanded(active);
    },
  };
}
