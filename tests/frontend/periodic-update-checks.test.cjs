const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(
  __dirname,
  '../../src-tauri/frontend/js/updater.js'
);

function createUpdaterContext({ releaseUrl, openUrl = async () => {}, invoke = async () => ({ update_available: false, current_version: '1.4.3' }) } = {}) {
  const statusMessages = [];
  const releaseLink = { dataset: { url: releaseUrl } };
  const updateMessage = { textContent: '' };
  const autoUpdateCheckbox = { checked: true };
  const intervals = [];
  const button = { disabled: false };
  const installButton = { disabled: false, textContent: '', classList: { add() {}, remove() {} } };
  const dialog = { classList: { add() {}, remove() {} } };
  releaseLink.classList = { add() {}, remove() {} };
  const context = {
    URL,
    setInterval(callback, delay) {
      const interval = { callback, delay };
      intervals.push(interval);
      return interval;
    },
    openAccessibleDialog(id) { if (id === 'updateDialog') dialog.classList.remove('hidden'); },
    closeAccessibleDialog(id) { if (id === 'updateDialog') dialog.classList.add('hidden'); },
    document: {
      getElementById(id) {
        if (id === 'updateReleaseLink') return releaseLink;
        if (id === 'updateMessage') return updateMessage;
        if (id === 'checkForUpdates') return autoUpdateCheckbox;
        if (id === 'updateButton') return button;
        if (id === 'installUpdateButton') return installButton;
        if (id === 'updateDialog') return dialog;
        return null;
      }
    },
    currentTranslations() {
      return {
        updateOpenFailed: 'Could not open the release page: {error}',
        updateChecking: 'Checking…',
        updateAvailable: 'Update {version} available',
        installUpdate: 'Install update',
        updateCurrent: 'Current version {version}',
        updateCheckFailed: 'Update check failed: {error}'
      };
    },
    getTauriInvoke() { return invoke; },
    recordDiagnosticEvent() {},
    window: {
      __TAURI__: {
        opener: { openUrl }
      }
    },
    showAudioStatus(message, isError) {
      statusMessages.push({ message, isError });
    }
  };

  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

  return { context, statusMessages, updateMessage, autoUpdateCheckbox, intervals, button, installButton, dialog };
}

test('does not start a second release check while one is already in flight', async () => {
  let resolveFirstCheck;
  let invokeCount = 0;
  const pendingCheck = new Promise((resolve) => { resolveFirstCheck = resolve; });
  const { context, button } = createUpdaterContext({
    invoke: () => {
      invokeCount += 1;
      return pendingCheck;
    }
  });

  const firstCheck = context.checkForUpdates(false);
  await context.checkForUpdates(true);

  assert.equal(invokeCount, 1);
  assert.equal(button.disabled, true);

  resolveFirstCheck({ update_available: false, current_version: '1.4.3' });
  await firstCheck;

  assert.equal(button.disabled, false);
  await context.checkForUpdates(true);
  assert.equal(invokeCount, 2);
});

test('opens the Soundswap GitHub release page with the Tauri opener', async () => {
  const openedUrls = [];
  const { context, statusMessages } = createUpdaterContext({
    releaseUrl: 'https://github.com/Stevehunn/soundswap/releases/tag/v1.5.0',
    openUrl: async (url) => openedUrls.push(url)
  });

  await context.openReleasePage();

  assert.deepEqual(openedUrls, [
    'https://github.com/Stevehunn/soundswap/releases/tag/v1.5.0'
  ]);
  assert.deepEqual(statusMessages, []);
});

test('does not open a release URL outside the Soundswap GitHub releases page', async () => {
  const openedUrls = [];
  const { context, statusMessages, updateMessage } = createUpdaterContext({
    releaseUrl: 'https://example.com/download',
    openUrl: async (url) => openedUrls.push(url)
  });

  await context.openReleasePage();

  assert.deepEqual(openedUrls, []);
  assert.deepEqual(statusMessages, []);
  assert.match(updateMessage.textContent, /not an allowed Soundswap GitHub page/);
});

test('reports an opener failure inside the update dialog', async () => {
  const { context, statusMessages, updateMessage } = createUpdaterContext({
    releaseUrl: 'https://github.com/Stevehunn/soundswap/releases',
    openUrl: async () => { throw new Error('browser launch failed'); }
  });

  await context.openReleasePage();

  assert.deepEqual(statusMessages, []);
  assert.match(updateMessage.textContent, /Could not open the release page: Error: browser launch failed/);
});

test('does nothing when no release URL is available', async () => {
  let openCount = 0;
  const { context, statusMessages } = createUpdaterContext({
    openUrl: async () => { openCount += 1; }
  });

  await context.openReleasePage();

  assert.equal(openCount, 0);
  assert.deepEqual(statusMessages, []);
});

test('schedules one silent update check every 12 hours', () => {
  const { context, intervals } = createUpdaterContext();

  context.startPeriodicUpdateChecks();
  context.startPeriodicUpdateChecks();

  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].delay, 12 * 60 * 60 * 1000);
});

test('periodic update checks respect the automatic update preference', () => {
  const { context, autoUpdateCheckbox, intervals } = createUpdaterContext();
  let checkCount = 0;
  context.checkForUpdates = (silent) => {
    assert.equal(silent, true);
    checkCount += 1;
  };

  context.startPeriodicUpdateChecks();
  intervals[0].callback();
  assert.equal(checkCount, 1);

  autoUpdateCheckbox.checked = false;
  intervals[0].callback();
  assert.equal(checkCount, 1);

  autoUpdateCheckbox.checked = true;
  intervals[0].callback();
  assert.equal(checkCount, 2);
});
