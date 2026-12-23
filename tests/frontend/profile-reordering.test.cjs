const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/profiles.js');
const context = {};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

function configure({ persist = async () => {} } = {}) {
  const statuses = [];
  let renders = 0;
  Object.assign(context, {
    appConfiguration: {
      configurations: [
        { name: 'Gaming', hotkey: 'CTRL+ALT+1' },
        { name: 'Studio', hotkey: 'CTRL+ALT+2' },
        { name: 'Calls', hotkey: null }
      ],
      active_profile: 'Studio'
    },
    persistConfiguration: persist,
    renderAudioProfiles: () => { renders += 1; },
    currentTranslations: () => ({
      profileReordered: 'Profile order saved.',
      profileReorderFailed: 'Could not save the profile order: {error}'
    }),
    showAudioStatus: (message, isError = false) => statuses.push({ message, isError })
  });
  return {
    statuses,
    get renders() { return renders; },
    get profiles() { return context.appConfiguration.configurations; },
    get activeProfile() { return context.appConfiguration.active_profile; }
  };
}

test('calculates pointer drop positions before and after a target row', () => {
  assert.equal(context.getProfileDropIndex(2, 0, false, 4), 0);
  assert.equal(context.getProfileDropIndex(0, 2, true, 4), 2);
  assert.equal(context.getProfileDropIndex(3, 1, true, 4), 2);
  assert.equal(context.getProfileDropIndex(1, 1, false, 4), 1);
  assert.equal(context.getProfileDropIndex(0, 9, false, 4), null);
});

test('moves a profile to the requested position without changing its data', () => {
  const profiles = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  assert.equal(context.moveProfileInList(profiles, 2, 0), true);
  assert.deepEqual(profiles.map(profile => profile.name), ['C', 'A', 'B']);
});

test('rejects invalid and unchanged profile positions', () => {
  const profiles = [{ name: 'A' }, { name: 'B' }];
  assert.equal(context.moveProfileInList(profiles, 0, 0), false);
  assert.equal(context.moveProfileInList(profiles, -1, 1), false);
  assert.equal(context.moveProfileInList(profiles, 0, 2), false);
  assert.deepEqual(profiles.map(profile => profile.name), ['A', 'B']);
});

test('persists the new order and keeps active profile and shortcuts unchanged', async () => {
  const state = configure();
  const moved = await context.moveAudioProfile(2, 0);
  assert.equal(moved, true);
  assert.deepEqual(state.profiles.map(profile => profile.name), ['Calls', 'Gaming', 'Studio']);
  assert.deepEqual(state.profiles.map(profile => profile.hotkey), [null, 'CTRL+ALT+1', 'CTRL+ALT+2']);
  assert.equal(state.activeProfile, 'Studio');
  assert.equal(state.renders, 1);
  assert.deepEqual(state.statuses, [{ message: 'Profile order saved.', isError: false }]);
});

test('restores the original order when persistence fails', async () => {
  const state = configure({ persist: async () => { throw new Error('disk full'); } });
  const moved = await context.moveAudioProfile(2, 0);
  assert.equal(moved, false);
  assert.deepEqual(normalize(state.profiles.map(profile => profile.name)), ['Gaming', 'Studio', 'Calls']);
  assert.equal(state.activeProfile, 'Studio');
  assert.equal(state.renders, 1);
  assert.deepEqual(state.statuses, [{
    message: 'Could not save the profile order: Error: disk full',
    isError: true
  }]);
});

test('does not persist when the requested profile position is invalid', async () => {
  let saves = 0;
  const state = configure({ persist: async () => { saves += 1; } });
  assert.equal(await context.moveAudioProfile(0, 10), false);
  assert.equal(saves, 0);
  assert.equal(state.renders, 0);
  assert.deepEqual(state.statuses, []);
});

test('builds a reorder label that identifies the profile and keyboard instructions', () => {
  const label = context.getProfileReorderLabel('Studio', {
    reorderProfile: 'Move profile “{name}” (use ↑ / ↓ on the handle)'
  });

  assert.equal(label, 'Move profile “Studio” (use ↑ / ↓ on the handle)');
});


test('restores focus to the same profile after repeated list refreshes', () => {
  const document = { activeElement: null };
  const dragHandle = {
    closest(selector) {
      return selector === '.profile-row' ? row : null;
    },
    focus() { document.activeElement = this; }
  };
  const row = {
    dataset: { profileIndex: '2' },
    querySelector(selector) {
      return selector === '.profile-drag-handle' ? dragHandle : null;
    }
  };
  const container = {
    contains(element) {
      return element === applyButton || element === dragHandle;
    },
    querySelectorAll(selector) {
      return selector === '.profile-row' ? [row] : [];
    }
  };
  const applyButton = {
    closest(selector) {
      return selector === '.profile-row' ? row : null;
    }
  };
  document.activeElement = applyButton;
  context.document = document;

  const firstRefreshIndex = context.getFocusedProfileIndex(container);
  assert.equal(firstRefreshIndex, 2);
  context.restoreProfileListFocus(container, firstRefreshIndex);
  assert.equal(document.activeElement, dragHandle);

  const secondRefreshIndex = context.getFocusedProfileIndex(container);
  assert.equal(secondRefreshIndex, 2);
  context.restoreProfileListFocus(container, secondRefreshIndex);
  assert.equal(document.activeElement, dragHandle);
});

test('does not move focus when the profile list refreshes without a focused profile row', () => {
  const document = { activeElement: null };
  const outsideButton = { closest: () => null };
  const container = {
    contains: element => element === outsideButton,
    querySelectorAll: () => []
  };
  document.activeElement = outsideButton;
  context.document = document;

  const focusedProfileIndex = context.getFocusedProfileIndex(container);
  assert.equal(focusedProfileIndex, null);
  context.restoreProfileListFocus(container, focusedProfileIndex);
  assert.equal(document.activeElement, outsideButton);
});
