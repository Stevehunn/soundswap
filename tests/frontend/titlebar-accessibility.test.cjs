const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const frontend = path.join(__dirname, '../../src-tauri/frontend');
const html = fs.readFileSync(path.join(frontend, 'index.html'), 'utf8');
const i18n = fs.readFileSync(path.join(frontend, 'i18n.js'), 'utf8');

test('exposes title bar window actions as a named semantic group', () => {
  const group = html.match(/<div\b(?=[^>]*\bclass="titlebar-window-controls")[^>]*>/i)?.[0] || null;

  assert.ok(group, 'title bar window controls should exist');
  assert.match(group, /\brole="group"/);
  assert.match(group, /\bdata-i18n-aria="windowControlsLabel"/);
});

test('provides a translated accessible name for the title bar group in every supported language', () => {
  for (const language of ['en', 'fr', 'es', 'de', 'it']) {
    const start = i18n.indexOf(`Object.assign(window.SoundswapI18n.${language}, {`);
    assert.notEqual(start, -1, `translation block for ${language} should exist`);
    const end = i18n.indexOf('\\n});', start);
    const block = i18n.slice(start, end === -1 ? undefined : end);
    assert.match(block, /windowControlsLabel:\\s*"[^"]+"/);
  }
});
