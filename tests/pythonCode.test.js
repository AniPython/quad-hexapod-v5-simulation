import test from 'node:test';
import assert from 'node:assert/strict';
import { toPythonCode, highlightPython } from '../src/pythonCode.js';

test('Python 导出包含 data 赋值，并将 JSON 常量转换为有效的 Python 常量', () => {
  const code = toPythonCode(JSON.stringify({ enabled: true, loop: false, optional: null,
    values: [1, -2, 0.125, 1e21], nested: { flag: true } }));
  assert.ok(code.startsWith('data = {\n'));
  assert.match(code, /"enabled": True/);
  assert.match(code, /"loop": False/);
  assert.match(code, /"optional": None/);
  assert.match(code, /"flag": True/);
  assert.match(code, /-2,/);
  assert.match(code, /1e\+21/);
  assert.ok(code.endsWith('\n'));
  assert.throws(() => toPythonCode('not json'));
});

test('Python 转换不改变字符串中的关键字、中文、换行及引号', () => {
  const value = 'true false null True False None 中文 "引号" \\path\n换行';
  const literal = JSON.stringify(value);
  const code = toPythonCode(JSON.stringify({ text: value, true: 'null', nothing: null }));
  assert.ok(code.includes(`"text": ${literal}`));
  assert.ok(code.includes('"true": "null"'));
  assert.ok(code.includes('"nothing": None'));
});

test('Python 高亮区分变量、赋值、字符串、数字和关键字，不执行或漏出 HTML', () => {
  const code = toPythonCode(JSON.stringify({ text: '<script>alert("true")</script>&', value: -12.5, flag: true }));
  const html = highlightPython(code);
  assert.match(html, /class="python-name">data<\/span>/);
  assert.match(html, /class="python-operator">=<\/span>/);
  assert.match(html, /class="python-number">-12\.5<\/span>/);
  assert.match(html, /class="python-keyword">True<\/span>/);
  assert.equal((html.match(/class="python-keyword"/g) ?? []).length, 1);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  const restored = html.replace(/<span class="python-\w+">/g, '').replaceAll('</span>', '')
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  assert.equal(restored, code);
});
