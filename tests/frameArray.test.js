import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFrameArray, parseFrameArray } from '../src/frameArray.js';
import { servoPanelOrder } from '../src/robotConfig.js';

test('帧数组按滑块逐行顺序映射，保留小数和合法边界', () => {
  assert.deepEqual(servoPanelOrder.slice(0, 4), ['LFD', 'LFU', 'RFU', 'RFD']);
  const values = servoPanelOrder.map((_, index) => index * 10.5);
  values[0] = 0;
  values[values.length - 1] = 180;
  const pose = parseFrameArray(JSON.stringify(values));
  servoPanelOrder.forEach((name, index) => assert.equal(pose[name], values[index]));
  assert.deepEqual(JSON.parse(formatFrameArray(pose)), values);
});

test('帧数组拒绝错误格式、长度、非数值及越界，不把字符串或空值转换为角度', () => {
  for (const text of ['', '90, 90', '{}', '[]', '[90,]', '[NaN]']) assert.throws(() => parseFrameArray(text));
  const values = servoPanelOrder.map(() => 90);
  assert.throws(() => parseFrameArray(JSON.stringify([...values, 90])), /恰好/);
  for (const bad of [null, true, '90', [], {}, -0.1, 180.1]) {
    const input = [...values];
    input[1] = bad;
    assert.throws(() => parseFrameArray(JSON.stringify(input)), /索引 1（LFU）/);
  }
  assert.throws(() => parseFrameArray(`[${['1e999', ...values.slice(1)].join(',')}]`), /有限数字/);
});
