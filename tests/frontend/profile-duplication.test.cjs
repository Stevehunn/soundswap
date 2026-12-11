const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(
  __dirname,
  '../../src-tauri/frontend/js/profile-editor.js'
);
const context = {};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

const createUniqueProfileCopyName = context.createUniqueProfileCopyName;
const profile = {
  name: 'Studio',
  emoji: '🎧',
  output_device: 'output-id',
  input_device: 'input-id',
  output_device_name: 'Speakers',
  input_device_name: 'Microphone',
  hotkey: 'CTRL+ALT+S'
};

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

function configureDuplication({ profiles = [profile], activeProfile = 'Studio', persist = async () => {} } = {}) {
  const statuses = [];
  let renders = 0;
  Object.assign(context, {
    appConfiguration: {
      configurations: profiles.map(item => ({ ...item })),
      active_profile: activeProfile
    },
    currentTranslations: () => ({
      copySuffix: ' (copy)',
      profileDuplicated: 'Profile "{name}" duplicated.',
      profileDuplicateFailed: 'Could not duplicate the profile: {error}'
    }),
    persistConfiguration: persist,
    renderAudioProfiles: () => { renders += 1; },
    showAudioStatus: (message, isError = false) => statuses.push({ message, isError })
  });
  return {
    statuses,
    get renders() { return renders; },
    get configuration() { return context.appConfiguration; }
  };
}

test('creates a copy name and adds a number when that name already exists', () => {
  const profiles = [
    { name: 'Studio' },
    { name: 'Studio (copy)' },
    { name: 'Studio (copy 2)' }
  ];

  assert.equal(
    createUniqueProfileCopyName('Studio', profiles, ' (copy)'),
    'Studio (copy 3)'
  );
});

test('keeps generated profile names within the 60-character limit', () => {
  const longName = 'A'.repeat(60);
  const name = createUniqueProfileCopyName(longName, [], ' (copy)');

  assert.equal(name.length, 60);
  assert.ok(name.endsWith(' (copy)'));
});

test('duplicates a profile after its source and clears the copied shortcut', async () => {
  const state = configureDuplication();

  await context.duplicateAudioProfile(0);

  const profiles = state.configuration.configurations;
  assert.equal(profiles.length, 2);
  assert.equal(profiles[0].name, 'Studio');
  assert.deepEqual(normalize(profiles[1]), {
    ...profile,
    name: 'Studio (copy)',
    hotkey: null
  });
  assert.equal(state.configuration.active_profile, 'Studio');
  assert.equal(state.renders, 1);
  assert.deepEqual(state.statuses, [{
    message: 'Profile "Studio (copy)" duplicated.',
    isError: false
  }]);
});

test('removes the in-memory duplicate when persistence fails', async () => {
  const state = configureDuplication({
    persist: async () => { throw new Error('disk full'); }
  });

  await context.duplicateAudioProfile(0);

  assert.equal(state.configuration.configurations.length, 1);
  assert.equal(state.configuration.configurations[0].name, 'Studio');
  assert.equal(state.configuration.active_profile, 'Studio');
  assert.equal(state.renders, 0);
  assert.deepEqual(state.statuses, [{
    message: 'Could not duplicate the profile: Error: disk full',
    isError: true
  }]);
});

test('does nothing when the requested profile index does not exist', async () => {
  const state = configureDuplication();

  await context.duplicateAudioProfile(5);

  assert.equal(state.configuration.configurations.length, 1);
  assert.equal(state.renders, 0);
  assert.deepEqual(state.statuses, []);
});
