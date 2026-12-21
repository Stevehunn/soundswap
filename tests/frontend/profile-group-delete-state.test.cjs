const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/profile-groups.js');
const context = {};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

function configure({ persist = async () => {} } = {}) {
  const statuses = [];
  const hidden = { value: false };
  const message = { textContent: '' };
  const elements = {
    deleteProfileGroupDialog: {
      classList: {
        add: () => { hidden.value = true; },
        remove: () => { hidden.value = false; }
      }
    },
    deleteProfileGroupMessage: message
  };
  Object.assign(context, {
    appConfiguration: {
      profile_groups: [{ id: 'group-a', name: 'Work' }],
      configurations: [{ name: 'Editor', group_id: 'group-a' }],
      profile_group_collapsed: { 'group-a': true, 'other-group': false }
    },
    document: { getElementById: id => elements[id] || null },
    openAccessibleDialog: id => elements[id]?.classList.remove('hidden'),
    closeAccessibleDialog: id => elements[id]?.classList.add('hidden'),
    persistConfiguration: persist,
    currentTranslations: () => ({
      profileGroupDeleteConfirm: 'Delete {name}?',
      profileGroupDeleteConfirmUnused: '',
      profileGroupDeleted: 'Group deleted.',
      profileGroupSaveFailed: 'Could not save group: {error}'
    }),
    renderProfileGroupManager: () => {},
    renderProfileGroupSelect: () => {},
    renderAudioProfiles: () => {},
    showAudioStatus: (text, isError = false) => statuses.push({ text, isError })
  });
  return { statuses, message, hidden };
}

test('deleting a group removes its collapsed state and keeps other groups unchanged', async () => {
  const state = configure();
  context.deleteProfileGroup('group-a');
  assert.equal(state.message.textContent, 'Delete Work?');
  await context.confirmDeleteProfileGroup();

  assert.deepEqual(JSON.parse(JSON.stringify(context.appConfiguration.profile_group_collapsed)), {
    'other-group': false
  });
  assert.equal(context.appConfiguration.profile_groups.length, 0);
  assert.equal(context.appConfiguration.configurations[0].group_id, null);
  assert.deepEqual(state.statuses, [{ text: 'Group deleted.', isError: false }]);
});

test('failed deletion restores the exact collapsed-state entry', async () => {
  const state = configure({ persist: async () => { throw new Error('disk full'); } });
  context.deleteProfileGroup('group-a');
  await context.confirmDeleteProfileGroup();

  assert.deepEqual(JSON.parse(JSON.stringify(context.appConfiguration.profile_group_collapsed)), {
    'group-a': true,
    'other-group': false
  });
  assert.equal(context.appConfiguration.profile_groups[0].id, 'group-a');
  assert.equal(context.appConfiguration.configurations[0].group_id, 'group-a');
  assert.deepEqual(state.statuses, [{
    text: 'Could not save group: Error: disk full',
    isError: true
  }]);
});

test('failed deletion does not create a collapsed-state entry that was previously absent', async () => {
  const state = configure({ persist: async () => { throw new Error('disk full'); } });
  delete context.appConfiguration.profile_group_collapsed['group-a'];
  context.deleteProfileGroup('group-a');
  await context.confirmDeleteProfileGroup();

  assert.equal(Object.hasOwn(context.appConfiguration.profile_group_collapsed, 'group-a'), false);
  assert.equal(state.statuses.length, 1);
});
