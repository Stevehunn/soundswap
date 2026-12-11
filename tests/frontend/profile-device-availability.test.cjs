const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(
  __dirname,
  '../../src-tauri/frontend/js/profiles.js'
);
const context = {};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
const getMissingProfileDevices = context.getMissingProfileDevices;

const profile = {
  output_device: 'output-endpoint-id',
  output_device_name: 'Speakers',
  input_device: 'input-endpoint-id',
  input_device_name: 'Microphone'
};

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

test('does not report missing devices before availability has been checked', () => {
  assert.equal(getMissingProfileDevices(profile, null), null);
});

test('matches endpoints by their stable IDs rather than their friendly names', () => {
  const missing = getMissingProfileDevices(profile, {
    output: ['output-endpoint-id'],
    input: ['input-endpoint-id']
  });

  assert.deepEqual(normalize(missing), []);
});

test('reports only a missing output endpoint', () => {
  const missing = getMissingProfileDevices(profile, {
    output: [],
    input: ['input-endpoint-id']
  });

  assert.deepEqual(normalize(missing), [
    { direction: 'output', name: 'Speakers' }
  ]);
});

test('reports only a missing input endpoint', () => {
  const missing = getMissingProfileDevices(profile, {
    output: ['output-endpoint-id'],
    input: []
  });

  assert.deepEqual(normalize(missing), [
    { direction: 'input', name: 'Microphone' }
  ]);
});

test('reports both missing endpoints with their saved display names', () => {
  const missing = getMissingProfileDevices(profile, {
    output: [],
    input: []
  });

  assert.deepEqual(normalize(missing), [
    { direction: 'output', name: 'Speakers' },
    { direction: 'input', name: 'Microphone' }
  ]);
});

test('falls back to the saved endpoint ID when no display name exists', () => {
  const profileWithoutNames = {
    ...profile,
    output_device_name: null,
    input_device_name: ''
  };
  const missing = getMissingProfileDevices(profileWithoutNames, {
    output: [],
    input: []
  });

  assert.deepEqual(normalize(missing), [
    { direction: 'output', name: 'output-endpoint-id' },
    { direction: 'input', name: 'input-endpoint-id' }
  ]);
});
