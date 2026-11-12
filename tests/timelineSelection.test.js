import test from 'node:test';
import assert from 'node:assert/strict';
import { intersectingFrameIds } from '../src/timelineSelection.js';

const marker = (id, left, top, size = 22) => ({
  dataset: { frameId: id },
  querySelector: selector => selector === '.keyframe-diamond' ? {
    getBoundingClientRect: () => ({ left, top, right: left + size, bottom: top + size, width: size, height: size }),
  } : null,
});

test('框到菱形边缘即选中，无需覆盖全部图标；不命中上方刻度栏', () => {
  const frames = [marker('a', 100, 180), marker('b', 200, 180)];
  assert.deepEqual(intersectingFrameIds(frames, { left: 119, right: 130, top: 188, bottom: 190 }), ['a']);
  assert.deepEqual(intersectingFrameIds(frames, { left: 90, right: 230, top: 120, bottom: 150 }), []);
  assert.deepEqual(intersectingFrameIds(frames, { left: 90, right: 230, top: 190, bottom: 191 }), ['a', 'b']);
  assert.deepEqual(intersectingFrameIds(frames, { left: 123, right: 125, top: 188, bottom: 190 }), ['a']);
  assert.deepEqual(intersectingFrameIds(frames, { left: 126, right: 140, top: 188, bottom: 190 }), []);
});

test('使用滚动、缩放后的实际图标边界，忽略不可见图标', () => {
  const frames = [marker('scrolled', 30, 400, 33), marker('hidden', 30, 400, 0)];
  assert.deepEqual(intersectingFrameIds(frames, { left: 50, right: 70, top: 420, bottom: 425 }), ['scrolled']);
});
