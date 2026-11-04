import { Matrix4, Vector4 } from 'three';

// Clip the axis segment in homogeneous coordinates so labels remain at its
// visible end even when the full 3 m helper extends beyond the viewport.
function visibleEnd(start, end) {
  let enter = 0, exit = 1;
  for (const component of ['x', 'y', 'z']) {
    for (const sign of [-1, 1]) {
      const a = start.w + sign * start[component];
      const b = end.w + sign * end[component];
      if (a < 0 && b < 0) return null;
      if ((a < 0) !== (b < 0)) {
        const t = a / (a - b);
        if (a < 0) enter = Math.max(enter, t);
        else exit = Math.min(exit, t);
      }
    }
  }
  if (enter > exit) return null;
  const point = start.clone().lerp(end, exit);
  return point.w > 0 ? point.divideScalar(point.w) : null;
}

export function createAxisLabels(viewport, axes, camera) {
  const overlay = document.createElement('div');
  overlay.className = 'axis-labels';
  overlay.setAttribute('aria-hidden', 'true');
  const labels = ['X', 'Y', 'Z'].map((name, index) => {
    const label = document.createElement('span');
    label.className = `axis-label axis-label-${name.toLowerCase()}`;
    label.textContent = name;
    overlay.append(label);
    // AxesHelper stores origin/end pairs for X, Y and Z.
    const end = new Vector4().fromBufferAttribute(axes.geometry.attributes.position, index * 2 + 1);
    end.w = 1;
    return { label, end };
  });
  viewport.append(overlay);
  const matrix = new Matrix4();
  return {
    update() {
      overlay.hidden = !axes.visible;
      if (!axes.visible) return;
      axes.updateWorldMatrix(true, false);
      camera.updateWorldMatrix(true, false);
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(axes.matrixWorld);
      const start = new Vector4(0, 0, 0, 1).applyMatrix4(matrix);
      for (const { label, end } of labels) {
        const point = visibleEnd(start, end.clone().applyMatrix4(matrix));
        label.hidden = !point;
        if (!point) continue;
        label.style.left = `${Math.max(16, Math.min(viewport.clientWidth - 16, (point.x + 1) * viewport.clientWidth / 2))}px`;
        label.style.top = `${Math.max(16, Math.min(viewport.clientHeight - 16, (1 - point.y) * viewport.clientHeight / 2))}px`;
      }
    },
    dispose() { overlay.remove(); },
  };
}
