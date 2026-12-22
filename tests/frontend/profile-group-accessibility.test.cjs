const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/profile-groups.js');

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.id = '';
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.className = '';
    this.textContent = '';
    this.value = '';
  }

  append(...elements) {
    this.children.push(...elements);
  }

  appendChild(element) {
    this.children.push(element);
    return element;
  }

  replaceChildren(...elements) {
    this.children = [...elements];
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  addEventListener(name, callback) {
    this.listeners[name] = callback;
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }
}

function renderGroups(groups) {
  const list = new FakeElement('div');
  const context = {
    document: {
      getElementById: id => id === 'profileGroupList' ? list : null,
      createElement: tagName => new FakeElement(tagName)
    },
    appConfiguration: { profile_groups: groups },
    currentTranslations: () => ({
      profileGroupNameForGroup: 'Group name: {name}',
      profileGroupRename: 'Rename',
      profileGroupRenameForGroup: 'Rename group {name}',
      profileGroupDeleteForGroup: 'Delete group {name}',
      delete: 'Delete',
      profileGroupsEmpty: 'No groups created yet.'
    })
  };
  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
  context.renderProfileGroupManager();
  return list;
}

function createDeleteContext(persistFails) {
  const elements = new Map();
  const document = {
    activeElement: null,
    getElementById(id) { return elements.get(id) || null; },
    createElement(tagName) {
      const element = new FakeElement(tagName);
      element.ownerDocument = document;
      return element;
    }
  };
  const list = new FakeElement('div');
  const input = new FakeElement('input');
  input.ownerDocument = document;
  const message = new FakeElement('p');
  const opener = new FakeElement('button');
  opener.ownerDocument = document;
  elements.set('profileGroupList', list);
  elements.set('newProfileGroupName', input);
  elements.set('deleteProfileGroupMessage', message);
  const context = {
    document,
    appConfiguration: {
      profile_groups: [{ id: 'group-a', name: 'Work' }],
      configurations: [],
      profile_group_collapsed: {}
    },
    currentTranslations: () => ({
      profileGroupNameForGroup: 'Group name: {name}',
      profileGroupRename: 'Rename',
      profileGroupRenameForGroup: 'Rename group {name}',
      profileGroupDeleteForGroup: 'Delete group {name}',
      delete: 'Delete',
      profileGroupDeleteConfirm: 'Delete {name}?',
      profileGroupsEmpty: 'No groups created yet.',
      profileGroupDeleted: 'Group deleted',
      profileGroupSaveFailed: 'Save failed: {error}'
    }),
    openAccessibleDialog: () => {},
    closeAccessibleDialog: () => { document.activeElement = opener; },
    persistConfiguration: async () => {
      if (persistFails) throw new Error('disk error');
    },
    renderProfileGroupSelect: () => {},
    renderAudioProfiles: () => {},
    showAudioStatus: () => {}
  };
  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
  context.deleteProfileGroup('group-a');
  return { context, document, input };
}

test('gives each group name field and action buttons group-specific accessible names', () => {
  const list = renderGroups([
    { id: 'group-a', name: 'Work' },
    { id: 'group-b', name: 'Gaming' }
  ]);

  assert.equal(list.children.length, 2);
  assert.deepEqual(
    list.children.map(row => row.children.map(control => control.attributes['aria-label'])),
    [
      ['Group name: Work', 'Rename group Work', 'Delete group Work'],
      ['Group name: Gaming', 'Rename group Gaming', 'Delete group Gaming']
    ]
  );
});

test('keeps the empty-state message when no groups exist', () => {
  const list = renderGroups([]);
  assert.equal(list.children.length, 1);
  assert.equal(list.children[0].textContent, 'No groups created yet.');
});

test('restores focus to the group name field after a successful deletion', async () => {
  const { context, document, input } = createDeleteContext(false);
  await context.confirmDeleteProfileGroup();
  assert.equal(document.activeElement, input);
});

test('restores focus to the group name field when deletion persistence fails', async () => {
  const { context, document, input } = createDeleteContext(true);
  await context.confirmDeleteProfileGroup();
  assert.equal(document.activeElement, input);
});


test('gives the group creation field an explicit translatable accessible name', () => {
  const htmlPath = path.join(__dirname, '../../src-tauri/frontend/index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const input = html.match(/<input\b(?=[^>]*\bid="newProfileGroupName")[^>]*>/)?.[0];

  assert.ok(input, 'group creation input should exist');
  assert.match(input, /\baria-label="Nom du groupe"/);
  assert.match(input, /\bdata-i18n-aria="profileGroupName"/);
});


function createRenameContext(persistFails = false) {
  const elements = new Map();
  const document = {
    activeElement: null,
    getElementById(id) {
      if (elements.has(id)) return elements.get(id);
      const find = element => {
        if (element.id === id) return element;
        for (const child of element.children) {
          const match = find(child);
          if (match) return match;
        }
        return null;
      };
      return find(elements.get('profileGroupList'));
    },
    createElement(tagName) {
      const element = new FakeElement(tagName);
      element.ownerDocument = document;
      return element;
    }
  };
  const list = new FakeElement('div');
  list.ownerDocument = document;
  elements.set('profileGroupList', list);
  const context = {
    document,
    appConfiguration: {
      profile_groups: [
        { id: 'group-a', name: 'Work' },
        { id: 'group-b', name: 'Gaming' }
      ]
    },
    currentTranslations: () => ({
      profileGroupNameForGroup: 'Group name: {name}',
      profileGroupRename: 'Rename',
      profileGroupRenameForGroup: 'Rename group {name}',
      profileGroupDeleteForGroup: 'Delete group {name}',
      delete: 'Delete',
      profileGroupsEmpty: 'No groups created yet.',
      profileGroupNameInvalid: 'Invalid group name',
      profileGroupRenamed: 'Group renamed',
      profileGroupSaveFailed: 'Save failed: {error}'
    }),
    persistConfiguration: async () => {
      if (persistFails) throw new Error('disk error');
    },
    renderAudioProfiles: () => {},
    showAudioStatus: () => {}
  };
  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
  context.renderProfileGroupManager();
  return { context, document };
}

test('restores focus to the renamed group field after a successful rename', async () => {
  const { context, document } = createRenameContext();
  const originalInput = document.getElementById('profileGroupName-group-a');
  originalInput.value = 'Work renamed';
  const renameButton = originalInput.parentNode?.children?.[1] || originalInput;
  // The fake DOM keeps row children but does not model parentNode.
  const row = document.getElementById('profileGroupList').children[0];
  await row.children[1].listeners.click();

  assert.equal(context.appConfiguration.profile_groups[0].name, 'Work renamed');
  assert.equal(document.activeElement.id, 'profileGroupName-group-a');
  assert.notEqual(document.activeElement, originalInput);
});

test('restores focus to the renamed group field after an invalid rename', async () => {
  const { context, document } = createRenameContext();
  const originalInput = document.getElementById('profileGroupName-group-a');
  originalInput.value = 'Gaming';
  const row = document.getElementById('profileGroupList').children[0];
  await row.children[1].listeners.click();

  assert.equal(context.appConfiguration.profile_groups[0].name, 'Work');
  assert.equal(document.activeElement.id, 'profileGroupName-group-a');
  assert.notEqual(document.activeElement, originalInput);
});

test('restores focus to the renamed group field when saving a rename fails', async () => {
  const { context, document } = createRenameContext(true);
  const originalInput = document.getElementById('profileGroupName-group-a');
  originalInput.value = 'Work renamed';
  const row = document.getElementById('profileGroupList').children[0];
  await row.children[1].listeners.click();

  assert.equal(context.appConfiguration.profile_groups[0].name, 'Work');
  assert.equal(document.activeElement.id, 'profileGroupName-group-a');
  assert.notEqual(document.activeElement, originalInput);
});
