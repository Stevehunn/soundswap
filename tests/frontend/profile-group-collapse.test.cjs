const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/profiles.js');
const context = {};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

function configure({ persist = async () => {} } = {}) {
  const statuses = [];
  let renders = 0;
  Object.assign(context, {
    appConfiguration: { profile_group_collapsed: {} },
    persistConfiguration: persist,
    renderAudioProfiles: () => { renders += 1; },
    currentTranslations: () => ({ profileGroupSaveFailed: 'Could not save group state: {error}' }),
    showAudioStatus: (message, isError = false) => statuses.push({ message, isError })
  });
  return { statuses, get renders() { return renders; }, state: context.appConfiguration.profile_group_collapsed };
}

test('persists collapsed state independently for named and ungrouped sections', async () => {
  const state = configure();
  assert.equal(await context.toggleProfileGroupCollapsed('work-group'), true);
  assert.equal(await context.toggleProfileGroupCollapsed('__ungrouped__'), true);
  assert.deepEqual(JSON.parse(JSON.stringify(state.state)), { 'work-group': true, '__ungrouped__': true });
  assert.equal(state.renders, 2);
  assert.deepEqual(state.statuses, []);
});

test('expands a collapsed group by removing its true state', async () => {
  const state = configure();
  state.state['work-group'] = true;
  assert.equal(await context.toggleProfileGroupCollapsed('work-group'), true);
  assert.equal(Object.hasOwn(state.state, 'work-group'), true);
  assert.equal(state.state['work-group'], false);
});

test('restores previous state when persistence fails', async () => {
  const state = configure({ persist: async () => { throw new Error('disk full'); } });
  state.state['work-group'] = true;
  assert.equal(await context.toggleProfileGroupCollapsed('work-group'), false);
  assert.equal(state.state['work-group'], true);
  assert.equal(state.renders, 1);
  assert.deepEqual(state.statuses, [{
    message: 'Could not save group state: Error: disk full',
    isError: true
  }]);
});
