const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/profile-groups.js');

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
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
