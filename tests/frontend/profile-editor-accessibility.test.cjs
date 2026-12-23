const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const htmlPath = path.join(__dirname, '../../src-tauri/frontend/index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

function findElementById(id, tagName) {
  const pattern = new RegExp('<' + tagName + '\\b(?=[^>]*\\bid="' + id + '")[^>]*>', 'i');
  return html.match(pattern)?.[0] || null;
}

test('associates the profile emoji input with its translated visible label', () => {
  const label = findElementById('profileEmojiLabel', 'span');
  const input = findElementById('profileEmoji', 'input');

  assert.ok(label, 'profile emoji label should exist');
  assert.match(label, /data-i18n="emojiOptional"/);
  assert.ok(input, 'profile emoji input should exist');
  assert.match(input, /aria-labelledby="profileEmojiLabel"/);
});

test('associates the profile shortcut input with its translated visible label', () => {
  const label = findElementById('profileHotkeyLabel', 'span');
  const input = findElementById('profileHotkey', 'input');

  assert.ok(label, 'profile shortcut label should exist');
  assert.match(label, /data-i18n="profileShortcut"/);
  assert.ok(input, 'profile shortcut input should exist');
  assert.match(input, /aria-labelledby="profileHotkeyLabel"/);
});

test('exposes the profile emoji choices as a labelled group', () => {
  const group = html.match(/<div\\b(?=[^>]*\\bclass="emoji-picker")[^>]*>/i)?.[0] || null;

  assert.ok(group, 'profile emoji picker should exist');
  assert.match(group, /\\brole="group"/);
  assert.match(group, /\\bdata-i18n-aria="chooseAudioEmoji"/);
});
