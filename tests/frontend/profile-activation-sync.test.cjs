const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(
  __dirname,
  '../../src-tauri/frontend/js/profile-activation-sync.js'
);
const context = {};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
const createProfileActivationHandler = context.createProfileActivationHandler;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test('updates the visible active profile immediately and reconciles persisted state', async () => {
  const calls = [];
  const handler = createProfileActivationHandler({
    loadConfiguration: async () => ({ active_profile: 'Studio', configurations: [] }),
    updateActiveProfile: name => { calls.push(['active', name]); return true; },
    showProfileToast: name => calls.push(['toast', name]),
    reconcileConfiguration: configuration => calls.push(['reconcile', configuration.active_profile]),
    reportError: error => calls.push(['error', error])
  });

  await handler({ payload: 'Studio' });

  assert.deepEqual(calls, [
    ['active', 'Studio'],
    ['toast', 'Studio'],
    ['reconcile', 'Studio']
  ]);
});

test('does not let an older configuration response overwrite a newer activation', async () => {
  const requests = [];
  const reconciled = [];
  const handler = createProfileActivationHandler({
    loadConfiguration: () => {
      const request = deferred();
      requests.push(request);
      return request.promise;
    },
    updateActiveProfile: () => true,
    showProfileToast: () => {},
    reconcileConfiguration: configuration => reconciled.push(configuration.active_profile),
    reportError: error => { throw error; }
  });

  const firstActivation = handler({ payload: 'Gaming' });
  const secondActivation = handler({ payload: 'Work' });

  requests[1].resolve({ active_profile: 'Work' });
  await secondActivation;
  requests[0].resolve({ active_profile: 'Gaming' });
  await firstActivation;

  assert.deepEqual(reconciled, ['Work']);
});

test('reports an error only when it belongs to the latest activation', async () => {
  const requests = [];
  const reported = [];
  const handler = createProfileActivationHandler({
    loadConfiguration: () => {
      const request = deferred();
      requests.push(request);
      return request.promise;
    },
    updateActiveProfile: () => true,
    showProfileToast: () => {},
    reconcileConfiguration: () => {},
    reportError: error => reported.push(String(error))
  });

  const firstActivation = handler({ payload: 'Gaming' });
  const secondActivation = handler({ payload: 'Work' });

  requests[0].reject(new Error('stale failure'));
  await firstActivation;
  requests[1].reject(new Error('current failure'));
  await secondActivation;

  assert.deepEqual(reported, ['Error: current failure']);
});

test('does not show a toast when no configuration has loaded yet', async () => {
  const calls = [];
  const handler = createProfileActivationHandler({
    loadConfiguration: async () => ({ active_profile: 'Work' }),
    updateActiveProfile: () => false,
    showProfileToast: name => calls.push(['toast', name]),
    reconcileConfiguration: configuration => calls.push(['reconcile', configuration.active_profile]),
    reportError: error => { throw error; }
  });

  await handler({ payload: 'Work' });

  assert.deepEqual(calls, [['reconcile', 'Work']]);
});
