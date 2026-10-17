// 将动作数据转换为可直接执行的 Python 赋值，避免把 JSON 的布尔值和 null 当成 Python。
export function toPythonCode(json) {
  const formatted = JSON.stringify(JSON.parse(json), null, 2);
  const literals = { true: 'True', false: 'False', null: 'None' };
  const body = formatted.replace(/"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b/g,
    token => literals[token] ?? token);
  return `data = ${body}\n`;
}

function escapeHTML(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function highlightPython(code) {
  const tokens = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(True|False|None)\b|\b(data)\b|(=)/g;
  let result = '';
  let cursor = 0;
  for (const match of code.matchAll(tokens)) {
    result += escapeHTML(code.slice(cursor, match.index));
    const type = match[1] ? 'string' : match[2] ? 'number' : match[3] ? 'keyword' : match[4] ? 'name' : 'operator';
    result += `<span class="python-${type}">${escapeHTML(match[0])}</span>`;
    cursor = match.index + match[0].length;
  }
  return result + escapeHTML(code.slice(cursor));
}

export function downloadPython(code, filename) {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/x-python;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
