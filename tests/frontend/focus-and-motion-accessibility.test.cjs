const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const styles = fs.readFileSync(
  path.join(__dirname, '../../src-tauri/frontend/styles.css'),
  'utf8'
);

test('keyboard focus indicators cover interactive and programmatically focusable controls', () => {
  assert.match(
    styles,
    /:where\(button,input,select,textarea,a\[href\],\[tabindex\]:not\(\[tabindex="-1"\]\),\[contenteditable="true"\]\):focus-visible\s*\{[^}]*outline:2px solid var\(--accent\)/
  );
});

test('reduced-motion preference disables decorative animation and transitions', () => {
  assert.match(
    styles,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*animation:none!important;transition:none!important/s
  );
});
