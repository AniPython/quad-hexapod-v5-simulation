import { Group, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { activeRobot } from './robotProfile.js';
import { robotConfig } from './robotConfig.js';
import { isWorldVisible } from './meshHighlight.js';

// Use the rendered lower joint, including actual physics motion, not its target.
export function renderedFootPosition(node, robot, leg, config, physical) {
  const offset = new Vector3(...robot.footPadCenters[leg])
    .sub(new Vector3(...robot.pivotGeometry[`${leg}D`][0]));
  if (!physical) {
    const axis = new Vector3(config.axis === 'x' ? 1 : 0, config.axis === 'y' ? 1 : 0, config.axis === 'z' ? 1 : 0);
    const alignment = new Quaternion().setFromUnitVectors(axis, new Vector3(...config.pivotAxis).normalize());
    offset.applyQuaternion(alignment.invert());
  }
  return node.localToWorld(offset);
}

export function createFootHandles(modelRoot) {
  const group = new Group();
  group.name = 'FootEditHandles'; group.visible = false;
  const geometry = new SphereGeometry(0.007, 20, 14);
  const handles = activeRobot.legAssemblies.map(leg => {
    const material = new MeshBasicMaterial({ color: '#fb923c', transparent: true,
      opacity: 0.3, depthWrite: false, depthTest: false });
    const mesh = new Mesh(geometry, material);
    mesh.userData.footLeg = leg.name;
    mesh.renderOrder = 20;
    group.add(mesh);
    return mesh;
  });
  modelRoot.add(group);
  let hovered = null;
  function highlight(leg) {
    hovered = leg;
    for (const handle of handles) {
      const selected = handle.userData.footLeg === leg;
      handle.material.color.set(selected ? '#ea580c' : '#fb923c');
      handle.material.opacity = selected ? 0.7 : 0.3;
    }
  }
  function update(enabled) {
    group.visible = enabled;
    if (!enabled) { if (hovered) highlight(null); return; }
    const nodes = new Map();
    modelRoot.updateWorldMatrix(true, true);
    modelRoot.traverse(node => { if (isWorldVisible(node)) nodes.set(node.name, node); });
    for (const handle of handles) {
      const leg = handle.userData.footLeg, config = robotConfig[`${leg}D`];
      const physical = nodes.get(`PhysicsBody_${leg}D`);
      const node = physical ?? nodes.get(config.node);
      handle.visible = Boolean(node);
      if (!node) continue;
      handle.position.copy(modelRoot.worldToLocal(renderedFootPosition(node, activeRobot, leg, config, Boolean(physical))));
    }
    group.updateWorldMatrix(true, true);
  }
  return {
    update, highlight,
    pick(ray) { return group.visible ? ray.intersectObjects(handles.filter(handle => handle.visible), false)[0] : null; },
    dispose() { group.removeFromParent(); geometry.dispose(); handles.forEach(handle => handle.material.dispose()); },
  };
}
