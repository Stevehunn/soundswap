const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(
  __dirname,
  '../../src-tauri/frontend/js/window.js'
);

function createWindowContext(invokeImplementation = async () => {}) {
  const classes = new Set(['hidden']);
  const calls = [];
  const statusMessages = [];
  const dialog = {
    classList: {
      remove(name) { classes.delete(name); },
      add(name) { classes.add(name); },
      contains(name) { return classes.has(name); }
    }
  };
  const context = {
    document: {
      getElementById(id) {
        return id === 'closeDialog' ? dialog : null;
      }
    },
    openAccessibleDialog(id) { if (id === 'closeDialog') dialog.classList.remove('hidden'); },
    closeAccessibleDialog(id) { if (id === 'closeDialog') dialog.classList.add('hidden'); },
    getTauriInvoke() {
      return async (command) => {
        calls.push(command);
        return invokeImplementation(command);
      };
    },
    showAudioStatus(message, isError) {
      statusMessages.push({ message: String(message), isError });
    }
  };

  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

  return { context, classes, calls, statusMessages };
}

test('opens the close dialog when the custom close control is activated', () => {
  const { context, classes, calls } = createWindowContext();

  context.requestCloseChoice();

  assert.equal(classes.has('hidden'), false);
  assert.deepEqual(calls, []);
});

test('cancels the close request without invoking a native action', () => {
  const { context, classes, calls } = createWindowContext();

  context.requestCloseChoice();
  context.cancelClose();

  assert.equal(classes.has('hidden'), true);
  assert.deepEqual(calls, []);
});

test('hides the window to the tray and closes the dialog after success', async () => {
  const { context, classes, calls, statusMessages } = createWindowContext();

  context.requestCloseChoice();
  await context.hideToTray();

  assert.deepEqual(calls, ['hide_to_tray']);
  assert.equal(classes.has('hidden'), true);
  assert.deepEqual(statusMessages, []);
});

test('keeps the close dialog open and reports an error when hiding fails', async () => {
  const { context, classes, calls, statusMessages } = createWindowContext(
    async () => { throw new Error('window hide failed'); }
  );

  context.requestCloseChoice();
  await context.hideToTray();

  assert.deepEqual(calls, ['hide_to_tray']);
  assert.equal(classes.has('hidden'), false);
  assert.equal(statusMessages.length, 1);
  assert.match(statusMessages[0].message, /window hide failed/);
  assert.equal(statusMessages[0].isError, true);
});

test('requests a complete application exit when quit is selected', async () => {
  const { context, calls } = createWindowContext();

  await context.quitApplication();

  assert.deepEqual(calls, ['quit_application']);
});
