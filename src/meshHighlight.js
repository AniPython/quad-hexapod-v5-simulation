// Clone only the hovered mesh materials so shared CAD materials stay unchanged.
export function createMeshHighlight(color) {
  let current = null;
  function set(object) {
    if (current?.object === object) return;
    if (current) {
      current.object.material = current.original;
      current.copies.forEach(material => material.dispose());
      current = null;
    }
    if (!object?.material) return;
    const original = object.material;
    const copies = (Array.isArray(original) ? original : [original]).map(material => {
      const copy = material.clone();
      if (copy.emissive) { copy.emissive.set(color); copy.emissiveIntensity = 0.6; }
      else copy.color?.set(color);
      return copy;
    });
    object.material = Array.isArray(original) ? copies : copies[0];
    current = { object, original, copies };
  }
  return { set, clear: () => set(null) };
}

export function isWorldVisible(object) {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}
