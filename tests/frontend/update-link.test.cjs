const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(
  __dirname,
  '../../src-tauri/frontend/js/updater.js'
);

function createUpdaterContext({ releaseUrl, openUrl = async () => {} } = {}) {
  const statusMessages = [];
  const releaseLink = { dataset: { url: releaseUrl } };
  const updateMessage = { textContent: '' };
  const context = {
    URL,
    document: {
      getElementById(id) {
        if (id === 'updateReleaseLink') return releaseLink;
        if (id === 'updateMessage') return updateMessage;
        return null;
      }
    },
    currentTranslations() {
      return { updateOpenFailed: 'Could not open the release page: {error}' };
    },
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

  return { context, statusMessages, updateMessage };
}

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

test('reports an opener failure instead of silently ignoring it', async () => {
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
