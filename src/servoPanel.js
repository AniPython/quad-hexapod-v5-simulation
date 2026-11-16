import { robotConfig, servoGroups, servoPanelOrder } from './robotConfig.js';
import { poses, poseOptions } from './poses.js';
import { bindSliderDrag } from './sliderDrag.js';

// UI 只收集 degree 输入并显示控制层结果，不处理轴向或弧度转换。
export function createServoPanel({ onBeforeEdit = () => {}, onPoseEdit = () => {}, onPoseEditEnd = () => {}, onResetAll = () => {}, onPoseSelected = () => {} } = {}) {
  const container = document.querySelector('#servo-groups');
  const toggleGroups = document.querySelector('#toggle-servo-groups');
  function syncGroupToggle() {
    toggleGroups.textContent = container.hidden ? '展开舵机' : '收起舵机';
    toggleGroups.setAttribute('aria-expanded', String(!container.hidden));
    toggleGroups.title = `${container.hidden ? '显示' : '隐藏'}全部 ${servoPanelOrder.length} 个舵机滑块`;
  }
  function toggleGroupVisibility() {
    container.hidden = !container.hidden;
    syncGroupToggle();
  }
  syncGroupToggle();
  toggleGroups.addEventListener('click', toggleGroupVisibility);
  const reset = document.querySelector('#reset-all');
  const status = document.querySelector('#servo-status');
  const poseContainer = document.querySelector('#pose-buttons');
  const poseButtons = new Map();
  const rows = new Map();
  const disposeSliderDrags = [];
  let controller = null;
  let editable = false;
  let poseSelectionSuppressed = false;
  poseContainer.replaceChildren();
  for (const option of poseOptions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.pose = option.id;
    button.textContent = option.label;
    button.disabled = true;
    button.setAttribute('aria-pressed', 'false');
    poseContainer.appendChild(button);
    poseButtons.set(option.id, button);
  }
  container.replaceChildren();
  const labelForServo = Object.fromEntries(servoGroups.flatMap(group => [['U', '上'], ['D', '下']].map(([suffix, label]) => [`${group.name}${suffix}`, `${group.label}${label}`])));
  for (const name of servoPanelOrder) {
      const labelText = labelForServo[name];
      const config = robotConfig[name];
      const row = document.createElement('div');
      row.className = 'servo-row';
      row.dataset.servo = name;
      const label = document.createElement('label');
      label.htmlFor = `${name.toLowerCase()}-angle`;
      label.textContent = `${labelText}(${name})`;
      const resetOne = document.createElement('button');
      resetOne.type = 'button';
      resetOne.className = 'servo-reset-button';
      resetOne.dataset.servo = name;
      resetOne.setAttribute('aria-label', `${labelText}(${name})重置为 90 度`);
      resetOne.title = '重置为 90°';
      resetOne.disabled = true;
      resetOne.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.64 6.36M3 4v7h7"/></svg>';
      const slider = document.createElement('input');
      slider.id = label.htmlFor;
      slider.type = 'range';
      slider.min = String(config.min);
      slider.max = String(config.max);
      slider.step = 'any';
      slider.value = String(config.home);
      slider.disabled = true;
      slider.dataset.servo = name;
      slider.setAttribute('aria-label', `${labelText}(${name}) 角度`);
      slider.title = name.endsWith('U') ? '减小：向后摆；增大：向前摆' : '减小：向下压；增大：向上抬';
      const sliderTrack = document.createElement('div');
      sliderTrack.className = 'servo-slider-track';
      const thumbLabel = document.createElement('span');
      thumbLabel.className = 'servo-slider-thumb-label';
      thumbLabel.setAttribute('aria-hidden', 'true');
      sliderTrack.append(slider, thumbLabel);
      disposeSliderDrags.push(bindSliderDrag(slider, thumbLabel));
      const linkControls = document.createElement('div');
      linkControls.className = 'servo-link-controls';
      for (const mode of ['sync', 'mirror']) {
        const linkButton = document.createElement('button');
        linkButton.type = 'button';
        linkButton.className = 'servo-link-button';
        linkButton.dataset.linkMode = mode;
        linkButton.dataset.servo = name;
        linkButton.textContent = mode === 'sync' ? '同步' : '镜像';
        linkButton.setAttribute('aria-pressed', 'false');
        linkButton.setAttribute('aria-label', `${labelText} ${linkButton.textContent}`);
        linkControls.appendChild(linkButton);
      }
      const resetAngle = document.createElement('button');
      resetAngle.type = 'button';
      resetAngle.className = 'servo-reset-angle-button';
      resetAngle.dataset.servo = name;
      resetAngle.textContent = '复位';
      resetAngle.title = '当前舵机复位到 90°';
      resetAngle.setAttribute('aria-label', `${labelText}(${name})复位到 90 度`);
      resetAngle.disabled = true;
      linkControls.appendChild(resetAngle);
      const nameLine = document.createElement('div');
      nameLine.className = 'servo-name-line';
      nameLine.append(label, resetOne, linkControls);
      row.append(nameLine, sliderTrack);
      container.appendChild(row);
      rows.set(name, { slider, thumbLabel });
  }
  const linkModes = new Map();
  function pairedServo(name) {
    return `${name[0] === 'L' ? 'R' : 'L'}${name.slice(1)}`;
  }
  function updateLinkButtons() {
    container.querySelectorAll('.servo-link-button').forEach((button) => {
      const active = linkModes.get(button.dataset.servo) === button.dataset.linkMode;
      button.setAttribute('aria-pressed', String(active));
    });
  }
  function onLinkClick(event) {
    const button = event.target.closest('.servo-link-button');
    if (!button || !editable) return;
    const { servo: name, linkMode: mode } = button.dataset;
    const pair = pairedServo(name);
    const current = linkModes.get(name);
    const nextMode = current === mode ? null : mode;
    for (const member of [name, pair]) {
      if (nextMode) linkModes.set(member, nextMode);
      else linkModes.delete(member);
    }
    if (nextMode && controller) {
      try {
        onBeforeEdit();
        const sourceAngle = Number(rows.get(name).slider.value);
        const pairedAngle = nextMode === 'sync' ? sourceAngle : 180 - sourceAngle;
        showAngle(pair, controller.setServoAngle(pair, pairedAngle));
        onPoseEdit();
        onPoseEditEnd();
        markPose();
        status.textContent = `${labelForServo[name]}与${labelForServo[pair]}已${nextMode === 'sync' ? '同步' : '镜像'}`;
      } catch (error) {
        fail('关节绑定失败，请查看控制台。');
        console.error(error);
      }
    }
    updateLinkButtons();
  }
  function onResetOne(event) {
    const button = event.target.closest('.servo-reset-button, .servo-reset-angle-button');
    if (!button || !controller || !editable) return;
    const { servo: name } = button.dataset;
    try {
      onBeforeEdit();
      showAngle(name, controller.setServoAngle(name, 90));
      const pair = pairedServo(name);
      const mode = linkModes.get(name);
      if (mode && button.matches('.servo-reset-button')) {
        const pairAngle = mode === 'sync' ? 90 : 90;
        showAngle(pair, controller.setServoAngle(pair, pairAngle));
      }
      markPose();
      status.textContent = `${labelForServo[name]}已重置为 90°`;
      onPoseEdit();
      onPoseEditEnd();
    } catch (error) {
      fail('关节重置失败，请查看控制台。');
      console.error(error);
    }
  }
  function showAngle(name, angle) {
    const { slider, thumbLabel } = rows.get(name);
    slider.value = String(angle);
    const displayAngle = Number(angle.toFixed(1));
    const offset = Math.round(displayAngle - 90);
    thumbLabel.innerHTML = `<span>${displayAngle}°</span><span>${offset}</span>`;
    const range = Number(slider.max) - Number(slider.min);
    const progress = range ? Math.max(0, Math.min(1, (displayAngle - Number(slider.min)) / range)) : 0;
    // 与原生 range 拇指使用同一段行程；百分比随布局更新，避免缩放或隐藏面板后错位。
    thumbLabel.style.left = `calc(${progress * 100}% + var(--servo-thumb-width) * ${0.5 - progress})`;
    slider.setAttribute('aria-valuetext', `${displayAngle} 度`);
  }
  function fail(message) {
    rows.forEach(({ slider }) => { slider.disabled = true; });
    poseButtons.forEach((button) => { button.disabled = true; });
    status.textContent = message;
  }
  function markPose(activeId = null) {
    poseButtons.forEach((button, id) => button.setAttribute('aria-pressed', String(!poseSelectionSuppressed && id === activeId)));
  }
  function matchingPoseId(angles) {
    return poseOptions.find(({ id }) => Object.keys(robotConfig).every((name) =>
      Math.abs(angles[name] - poses[id][name]) < 0.01))?.id ?? null;
  }
  function onPose(event) {
    const button = event.target.closest('button[data-pose]');
    if (!button || !controller || button.disabled) return;
    const id = button.dataset.pose;
    if (!poseButtons.has(id)) return;
    try {
      poseSelectionSuppressed = false;
      onBeforeEdit();
      const angles = controller.applyPose(poses[id]);
      Object.entries(angles).forEach(([name, angle]) => showAngle(name, angle));
      markPose(id);
      status.textContent = `目标姿态：${button.textContent}`;
      onPoseSelected(angles, id, button.textContent);
    } catch (error) {
      fail('姿态切换失败，请查看控制台。');
      console.error(error);
    }
  }
  function onInput(event) {
    const name = event.target.dataset.servo;
    if (!rows.has(name) || !controller || !editable) return;
    try {
      const requestedAngle = Math.round(Number(event.target.value));
      onBeforeEdit();
      const angle = controller.setServoAngle(name, requestedAngle);
      showAngle(name, angle);
      const pair = pairedServo(name);
      const mode = linkModes.get(name);
      if (mode) {
        const pairAngle = mode === 'sync' ? angle : 180 - angle;
        showAngle(pair, controller.setServoAngle(pair, pairAngle));
      }
      markPose();
      status.textContent = `自定义姿态 · ${name}：${Number(angle.toFixed(1))}°`;
      onPoseEdit();
    } catch (error) {
      fail('关节控制失败，请查看控制台。');
      console.error(error);
    }
  }
  function onReset() {
    try {
      poseSelectionSuppressed = false;
      onBeforeEdit();
      if (controller) {
        Object.entries(controller.resetAllAngles()).forEach(([name, angle]) => showAngle(name, angle));
        markPose('lieDown');
        status.textContent = '已回到初始状态 · 世界原点 · 全部舵机 90°';
      }
      onResetAll();
    } catch (error) {
      fail('初始状态恢复失败，请查看控制台。');
      console.error(error);
    }
  }
  container.addEventListener('input', onInput);
  container.addEventListener('change', onPoseEditEnd);
  container.addEventListener('click', onLinkClick);
  container.addEventListener('click', onResetOne);
  reset.addEventListener('click', onReset);
  poseContainer.addEventListener('click', onPose);

  return {
    connect(nextController) {
      controller = nextController;
      Object.entries(controller.getServoAngles()).forEach(([name, angle]) => showAngle(name, angle));
      this.setEditable(editable);
      poseButtons.forEach((button) => { button.disabled = false; });
      markPose('lieDown');
      status.textContent = '初始趴下姿态 · 全部目标 90°';
    },
    syncAngles(angles, label = '时间轴电机目标') {
      Object.entries(angles).forEach(([name, angle]) => showAngle(name, angle));
      markPose(matchingPoseId(angles));
      status.textContent = label;
    },
    setEditable(value) {
      editable = Boolean(value);
      const controlsEnabled = Boolean(controller) && editable;
      rows.forEach(({ slider }) => { slider.disabled = !controlsEnabled; });
      container.querySelectorAll('.servo-reset-button, .servo-reset-angle-button, .servo-link-button').forEach((button) => {
        button.disabled = !controlsEnabled;
      });
    },
    clearPoseSelection() {
      poseSelectionSuppressed = true;
      markPose();
    },
    fail,
    dispose() {
      disposeSliderDrags.forEach(dispose => dispose());
      toggleGroups.removeEventListener('click', toggleGroupVisibility);
      container.removeEventListener('input', onInput);
      container.removeEventListener('change', onPoseEditEnd);
      container.removeEventListener('click', onLinkClick);
      container.removeEventListener('click', onResetOne);
      reset.removeEventListener('click', onReset);
      poseContainer.removeEventListener('click', onPose);
      controller = null;
      rows.forEach(({ slider }) => { slider.disabled = true; });
      poseButtons.forEach((button) => { button.disabled = true; });
    },
  };
}
