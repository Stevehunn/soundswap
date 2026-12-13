const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/audio-devices.js');

function createContext(invoke) {
  const intervals = [];
  const context = {
    appConfiguration: { configurations: [] },
    getTauriInvoke: () => invoke,
    renderAudioProfiles() {},
    setInterval(callback, delay) {
      intervals.push({ callback, delay });
      return intervals.length;
    }
  };
  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
  return { context, intervals };
}

test('polls device availability every five seconds and starts only one monitor', () => {
  const { context, intervals } = createContext(async () => []);
  context.startProfileDeviceAvailabilityMonitoring();
  context.startProfileDeviceAvailabilityMonitoring();

  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].delay, 5000);
});

test('updates the known endpoint snapshot after a successful enumeration', async () => {
  const invoke = async (_command, { deviceType }) => deviceType === 'output'
    ? [{ hardware_id: 'speaker-id' }]
    : [{ hardware_id: 'microphone-id' }];
  const { context } = createContext(invoke);

  const success = await context.refreshProfileDeviceAvailability();

  assert.equal(success, true);
  assert.deepEqual(JSON.parse(JSON.stringify(context.availableAudioDevices)), {
    output: ['speaker-id'],
    input: ['microphone-id']
  });
});

test('preserves the last successful snapshot when a later enumeration fails', async () => {
  let shouldFail = false;
  const invoke = async (_command, { deviceType }) => {
    if (shouldFail) throw new Error('temporary WASAPI failure');
    return deviceType === 'output'
      ? [{ hardware_id: 'speaker-id' }]
      : [{ hardware_id: 'microphone-id' }];
  };
  const { context } = createContext(invoke);

  await context.refreshProfileDeviceAvailability();
  shouldFail = true;
  const success = await context.refreshProfileDeviceAvailability();

  assert.equal(success, false);
  assert.deepEqual(JSON.parse(JSON.stringify(context.availableAudioDevices)), {
    output: ['speaker-id'],
    input: ['microphone-id']
  });
});

test('does not overlap concurrent availability checks', async () => {
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const invoke = async () => {
    calls += 1;
    await gate;
    return [];
  };
  const { context } = createContext(invoke);

  const first = context.refreshProfileDeviceAvailability();
  const second = context.refreshProfileDeviceAvailability();
  await Promise.resolve();

  assert.equal(calls, 2);
  release();
  await Promise.all([first, second]);
  assert.equal(calls, 2);
});
