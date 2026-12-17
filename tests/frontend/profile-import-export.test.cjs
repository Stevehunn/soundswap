const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/profile-import-export.js');
const context = {};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

const sample = {
  name: 'Studio',
  emoji: '🎧',
  output_device: 'output-id',
  input_device: 'input-id',
  output_device_name: 'Speakers',
  input_device_name: 'Microphone',
  hotkey: 'CTRL+ALT+1'
};

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

function configure({ profiles = [], groups = [], persist = async () => {} } = {}) {
  const statuses = [];
  let renders = 0;
  Object.assign(context, {
    appConfiguration: { configurations: profiles.map(profile => ({ ...profile })), profile_groups: groups.map(group => ({ ...group })), active_profile: 'Existing' },
    createProfileGroupId: (() => { let id = 0; return () => 'imported-group-' + (++id); })(),
    currentTranslations: () => ({
      profilesImported: '{count} profiles imported.',
      profilesImportInvalid: 'Import failed: {error}',
      profilesExported: 'Profiles exported.',
      profilesExportFailed: 'Export failed: {error}'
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

test('exports a versioned profiles-and-groups document without shortcuts or preferences', () => {
  const exported = context.buildProfileExport([sample]);
  assert.deepEqual(normalize(exported), {
    format: 'soundswap-profiles',
    version: 2,
    groups: [],
    profiles: [{
      name: 'Studio',
      emoji: '🎧',
      output_device: 'output-id',
      input_device: 'input-id',
      output_device_name: 'Speakers',
      input_device_name: 'Microphone',
      group_id: null
    }]
  });
});

test('parses valid profile documents and always clears imported profile shortcuts', () => {
  const parsed = context.parseProfileImport(JSON.stringify({
    format: 'soundswap-profiles',
    version: 1,
    profiles: [sample]
  }));
  assert.deepEqual(normalize(parsed), { profiles: [{ ...sample, hotkey: null, group_id: null }], groups: [] });
});

test('parses v2 groups and keeps profile-to-group assignments', () => {
  const parsed = context.parseProfileImport(JSON.stringify({
    format: 'soundswap-profiles',
    version: 2,
    groups: [{ id: 'group-1', name: 'Work' }],
    profiles: [{ ...sample, group_id: 'group-1' }]
  }));
  assert.deepEqual(normalize(parsed), {
    groups: [{ id: 'group-1', name: 'Work' }],
    profiles: [{ ...sample, hotkey: null, group_id: 'group-1' }]
  });
});

test('rejects unsupported formats and malformed profiles instead of partially importing', () => {
  assert.throws(() => context.parseProfileImport('{"profiles":[]}'), /Unsupported or invalid/);
  assert.throws(() => context.parseProfileImport(JSON.stringify({
    format: 'soundswap-profiles', version: 1, profiles: [{ name: 'Broken' }]
  })), /must contain both audio device identifiers/);
});

test('renames imported profiles case-insensitively and respects the 60-character limit', () => {
  const profiles = [{ name: 'studio' }, { name: 'Studio (2)' }];
  assert.equal(context.createUniqueImportedProfileName('Studio', profiles), 'Studio (3)');
  assert.equal(context.createUniqueImportedProfileName('Studio', [{ name: 'Other' }]), 'Studio');
  const longName = 'A'.repeat(60);
  const renamed = context.createUniqueImportedProfileName(longName, [{ name: longName }]);
  assert.equal(renamed.length, 60);
  assert.ok(renamed.endsWith('(2)'));
});

test('merges profiles, keeps existing active profile and persists once', async () => {
  const state = configure({ profiles: [{ ...sample, name: 'Existing' }] });
  let saves = 0;
  context.persistConfiguration = async () => { saves += 1; };
  const file = {
    size: 100,
    text: async () => JSON.stringify({
      format: 'soundswap-profiles', version: 1, profiles: [sample, { ...sample, name: 'Studio' }]
    })
  };
  await context.importAudioProfiles({ files: [file], value: 'file' });

  assert.equal(state.configuration.configurations.length, 3);
  assert.deepEqual(
    state.configuration.configurations.map(profile => profile.name),
    ['Existing', 'Studio', 'Studio (2)']
  );
  assert.equal(state.configuration.configurations[1].hotkey, null);
  assert.equal(state.configuration.active_profile, 'Existing');
  assert.equal(saves, 1);
  assert.equal(state.renders, 1);
  assert.deepEqual(state.statuses, [{ message: '2 profiles imported.', isError: false }]);
});

test('merges imported groups by name and remaps profile assignments', async () => {
  const state = configure({ groups: [{ id: 'existing-group', name: 'Work' }] });
  const file = {
    size: 100,
    text: async () => JSON.stringify({
      format: 'soundswap-profiles',
      version: 2,
      groups: [{ id: 'source-group', name: 'Work' }],
      profiles: [{ ...sample, group_id: 'source-group' }]
    })
  };
  await context.importAudioProfiles({ files: [file], value: 'file' });

  assert.deepEqual(normalize(state.configuration.profile_groups), [{ id: 'existing-group', name: 'Work' }]);
  assert.equal(state.configuration.configurations[0].group_id, 'existing-group');
});

test('rolls back all imported profiles when persistence fails', async () => {
  const state = configure({
    profiles: [{ ...sample, name: 'Existing' }],
    persist: async () => { throw new Error('disk full'); }
  });
  const file = {
    size: 100,
    text: async () => JSON.stringify({
      format: 'soundswap-profiles', version: 1, profiles: [sample]
    })
  };
  await context.importAudioProfiles({ files: [file], value: 'file' });

  assert.equal(state.configuration.configurations.length, 1);
  assert.equal(state.configuration.configurations[0].name, 'Existing');
  assert.equal(state.configuration.active_profile, 'Existing');
  assert.equal(state.renders, 0);
  assert.equal(state.statuses.length, 1);
  assert.equal(state.statuses[0].isError, true);
});

test('does not import files larger than 2 MB', async () => {
  const state = configure();
  const file = { size: 2 * 1024 * 1024 + 1, text: async () => '{"format":"soundswap-profiles"}' };
  await context.importAudioProfiles({ files: [file], value: 'file' });
  assert.equal(state.configuration.configurations.length, 0);
  assert.equal(state.renders, 0);
  assert.equal(state.statuses[0].isError, true);
});
