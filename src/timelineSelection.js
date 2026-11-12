// Use viewport coordinates for both the marquee and rendered SVG geometry.
// A small tolerance makes edge touches forgiving without selecting the full button.
export function intersectingFrameIds(markerElements, selection, tolerance = 2) {
  const ids = [];
  for (const marker of markerElements) {
    const diamond = marker.querySelector('.keyframe-diamond');
    if (!diamond) continue;
    const bounds = diamond.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) continue;
    if (selection.right >= bounds.left - tolerance && selection.left <= bounds.right + tolerance
      && selection.bottom >= bounds.top - tolerance && selection.top <= bounds.bottom + tolerance) {
      ids.push(marker.dataset.frameId);
    }
  }
  return ids;
}
