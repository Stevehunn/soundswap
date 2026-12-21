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

test('limits the displayed history to the newest entries by default', () => {
  const raw = Array.from({ length: 35 }, (_, index) =>
    (1765731234567 + index * 60_000) + '|INFO|app.started'
  ).join('\n');
  const formatted = context.formatDiagnosticLog(raw);
  assert.equal(formatted.split('\n').length, 30);
  assert.match(formatted, /Application started/);
  assert.match(formatted, new RegExp(new Date(1765731234567 + 34 * 60_000).toLocaleString()));
  assert.doesNotMatch(formatted, new RegExp(new Date(1765731234567).toLocaleString()));
});

test('can format the complete retained history for the show-all view and export', () => {
  const raw = Array.from({ length: 35 }, (_, index) =>
    (1765731234567 + index) + '|INFO|app.started'
  ).join('\n');
  const formatted = context.formatDiagnosticLog(raw, Number.POSITIVE_INFINITY);
  assert.equal(formatted.split('\n').length, 35);
});

test('refreshes the show-all count using the active language after translations change', () => {
  let translations = { diagnosticsShowAll: 'Show all ({count})', diagnosticsShowLess: 'Show less' };
  const output = { textContent: '' };
  const toggle = {
    textContent: '',
    classList: {
      toggle() {},
      add() {}
    }
  };
  context.currentTranslations = () => translations;
  context.document = {
    getElementById(id) {
      if (id === 'diagnosticLog') return output;
      if (id === 'toggleDiagnosticLog') return toggle;
      return null;
    }
  };
  vm.runInContext(`diagnosticLogRaw = ${JSON.stringify(Array.from({ length: 35 }, (_, index) =>
    (1765731234567 + index) + '|INFO|app.started'
  ).join('\n'))}`, context);

  context.renderDiagnosticLog();
  assert.equal(toggle.textContent, 'Show all (35)');

  translations = { diagnosticsShowAll: 'Afficher tout ({count})', diagnosticsShowLess: 'Afficher moins' };
  context.renderDiagnosticLog();
  assert.equal(toggle.textContent, 'Afficher tout (35)');
  assert.doesNotMatch(toggle.textContent, /\{count\}/);
});
