import { activeRobot, robotProfiles, robotStorageKey, servoCount } from './robotProfile.js';

export function initializeRobotSelection({ capture }) {
  const selector = document.querySelector('#robot-model');
  selector.value = activeRobot.id;
  const purchase = document.querySelector('#robot-purchase');
  purchase.href = activeRobot.purchaseUrl;
  purchase.textContent = `购买${activeRobot.label}`;
  function showSwitchError(message) {
    const status = document.querySelector('#robot-switch-hint');
    status.textContent = message;
    status.hidden = false;
  }
  document.title = `Robot Studio · ${activeRobot.label}动作编辑`;
  document.querySelector('#robot-foot-count').textContent = String(activeRobot.legAssemblies.length);
  document.querySelector('.gait-parameter-hint').textContent =
    `每组按左前、右前／${activeRobot.id === 'hexapod' ? '左中、右中／' : ''}左后、右后的顺序设置 ${servoCount} 个舵机；显示值已四舍五入，编辑时请输入整数。勾选舵机后可在组底部批量设置。`;
  document.querySelector('#gait-array-title').nextElementSibling.textContent = `Plain Text · ${servoCount} 个整数`;
  document.querySelector('#gait-array-hint').textContent =
    `只可以编辑临时步态，${servoCount} 个整数以英文逗号分隔，支持空格和换行。应用后再点击“应用参数”使步态生效。`;

  function changeRobot() {
    if (!Object.hasOwn(robotProfiles, selector.value) || selector.value === activeRobot.id) return;
    try {
      const state = capture();
      if (state) sessionStorage.setItem(robotStorageKey('session'), JSON.stringify(state));
      const url = new URL(window.location.href);
      url.searchParams.set('robot', selector.value);
      window.location.assign(url.href);
    } catch (error) {
      selector.value = activeRobot.id;
      showSwitchError(`无法保留当前编辑内容，未切换型号：${error.message}`);
    }
  }
  selector.addEventListener('change', changeRobot);
  return {
    restore(callback) {
      try {
        const saved = sessionStorage.getItem(robotStorageKey('session'));
        if (saved) callback(JSON.parse(saved));
        // 快照只用于本次切换返回，避免后续刷新覆盖新编辑的数据。
        sessionStorage.removeItem(robotStorageKey('session'));
      } catch (error) {
        showSwitchError(`当前型号已加载，编辑快照恢复失败：${error.message}`);
      }
    },
    dispose() { selector.removeEventListener('change', changeRobot); },
  };
}
