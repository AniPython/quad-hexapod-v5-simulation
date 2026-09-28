function escapeHTML(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function highlightJSON(json) {
  const tokenPattern = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;
  let result = '';
  let cursor = 0;
  for (const match of json.matchAll(tokenPattern)) {
    result += escapeHTML(json.slice(cursor, match.index));
    const token = match[0];
    const className = match[2] ? 'json-key' : match[1] ? 'json-string' : match[3] ? 'json-number' : 'json-literal';
    result += `<span class="${className}">${escapeHTML(token)}</span>`;
    cursor = match.index + token.length;
  }
  return result + escapeHTML(json.slice(cursor));
}
