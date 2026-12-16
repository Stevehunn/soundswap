const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/diagnostics.js');
const context = {
  currentTranslations: () => ({
    diagnosticEventAppStarted: 'Application started',
    diagnosticEventProfileActivationFailed: 'Profile activation failed'
  })
};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

test('formats diagnostic entries with localized event descriptions', () => {
  const formatted = context.formatDiagnosticLog(
    '1765731234567|INFO|app.started\n1765731234568|ERROR|profile.activation.failed\n'
  );
  assert.match(formatted, /INFO\s+Application started/);
  assert.match(formatted, /ERROR\s+Profile activation failed/);
});

test('ignores malformed lines instead of displaying arbitrary content', () => {
  const formatted = context.formatDiagnosticLog(
    'not-a-log-line\n1765731234567|INFO|app.started\n'
  );
  assert.equal(formatted.split('\n').length, 1);
  assert.match(formatted, /Application started/);
});

test('limits the displayed history to the newest entries', () => {
  const raw = Array.from({ length: 5 }, (_, index) =>
    (1765731234567 + index) + '|INFO|app.started'
  ).join('\n');
  const formatted = context.formatDiagnosticLog(raw, 2);
  assert.equal(formatted.split('\n').length, 2);
});