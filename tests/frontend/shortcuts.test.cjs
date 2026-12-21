const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(
  __dirname,
  '../../src-tauri/frontend/js/shortcuts.js'
);

function loadShortcutHelpers() {
  const elements = new Map();
  const context = {
    document: {
      getElementById(id) {
        return elements.get(id) || null;
      }
    }
  };

  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

  return { context, elements };
}

function keyboardEvent(key, options = {}) {
  return {
    key,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
    ...options
  };
}

test('ignores modifier-only key presses without changing the shortcut input', () => {
  const { context } = loadShortcutHelpers();
  const input = { value: 'CTRL+K' };

  for (const key of ['Control', 'Alt', 'Shift', 'Meta']) {
    const event = keyboardEvent(key);
    context.captureShortcut(event, input);

    assert.equal(event.prevented, false);
    assert.equal(input.value, 'CTRL+K');
  }
});


test('allows Tab and Shift+Tab to move focus without capturing a shortcut', () => {
  const { context } = loadShortcutHelpers();

  for (const options of [{}, { shiftKey: true }]) {
    const input = { value: 'CTRL+ALT+K' };
    const event = keyboardEvent('Tab', options);

    context.captureShortcut(event, input);

    assert.equal(event.prevented, false);
    assert.equal(input.value, 'CTRL+ALT+K');
  }
});

test('captures modifier combinations in a stable order', () => {
  const { context } = loadShortcutHelpers();
  const input = { value: '' };
  const event = keyboardEvent('k', {
    ctrlKey: true,
    altKey: true,
    shiftKey: true,
    metaKey: true
  });

  context.captureShortcut(event, input);

  assert.equal(event.prevented, true);
  assert.equal(input.value, 'CTRL+ALT+SHIFT+SUPER+K');
});

test('normalizes special keys to the shortcut names expected by the app', () => {
  const { context } = loadShortcutHelpers();
  const cases = [
    [' ', 'SPACE'],
    ['ArrowRight', 'RIGHT'],
    ['ArrowLeft', 'LEFT'],
    ['ArrowUp', 'UP'],
    ['ArrowDown', 'DOWN'],
    ['Enter', 'ENTER'],
    ['Backspace', 'BACKSPACE'],
    ['Delete', 'DELETE']
  ];

  for (const [key, expected] of cases) {
    const input = { value: '' };
    context.captureShortcut(keyboardEvent(key), input);
    assert.equal(input.value, expected, `expected ${key} to normalize to ${expected}`);
  }
});

test('uses uppercase for ordinary keys and preserves function-key names', () => {
  const { context } = loadShortcutHelpers();
  const letterInput = { value: '' };
  const functionInput = { value: '' };

  context.captureShortcut(keyboardEvent('a'), letterInput);
  context.captureShortcut(keyboardEvent('F9'), functionInput);

  assert.equal(letterInput.value, 'A');
  assert.equal(functionInput.value, 'F9');
});

test('Escape clears the current shortcut instead of assigning Escape', () => {
  const { context } = loadShortcutHelpers();
  const input = { value: 'CTRL+ALT+K' };
  const event = keyboardEvent('Escape');

  context.captureShortcut(event, input);

  assert.equal(event.prevented, true);
  assert.equal(input.value, '');
});

test('clearShortcut empties and focuses the requested input', () => {
  const { context, elements } = loadShortcutHelpers();
  let focused = false;
  const input = {
    value: 'CTRL+ALT+K',
    focus() {
      focused = true;
    }
  };
  elements.set('nextProfileShortcut', input);

  context.clearShortcut('nextProfileShortcut');

  assert.equal(input.value, '');
  assert.equal(focused, true);
});

test('clearShortcut safely ignores an input that does not exist', () => {
  const { context } = loadShortcutHelpers();

  assert.doesNotThrow(() => context.clearShortcut('missingShortcut'));
});
