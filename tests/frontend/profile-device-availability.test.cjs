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

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
    this.disabled = false;
  }
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = [...children]; }
  addEventListener() {}
  setAttribute(name, value) { this.attributes[name] = value; }
  set innerHTML(value) {
    this._innerHTML = value;
    this.span = new FakeElement('span');
  }
  get innerHTML() { return this._innerHTML; }
  querySelector(selector) { return selector === 'span' ? this.span : null; }
}

function renderProfileWithAvailability(availability) {
  const container = new FakeElement('div');
  Object.assign(context, {
    appConfiguration: { configurations: [profile], active_profile: null },
    availableAudioDevices: availability,
    currentTranslations: () => ({
      outputLabel: 'Output',
      inputLabel: 'Input',
      missingDevice: 'Device missing',
      missingDevices: '2 devices missing',
      missingDeviceDetails: 'Unavailable devices:\\n{devices}',
      missingDeviceTooltip: 'Not connected: {name}',
      profileCannotApply: 'Connect all devices first.',
      apply: 'Apply',
      edit: 'Edit',
      delete: 'Delete',
      active: 'Active',
      reorderProfile: 'Move profile “{name}” (use ↑ / ↓ on the handle)'
    }),
    document: {
      getElementById: () => container,
      createElement: tagName => new FakeElement(tagName),
      createTextNode: text => ({ textContent: text })
    },
    openProfileEditor: () => {},
    deleteAudioProfile: () => {},
    applyAudioProfile: () => {}
  });
  context.renderAudioProfiles();
  const profileRow = container.children[0];
  const actions = profileRow.children.find(child => child.className === 'profile-actions');
  return actions.children;
}

test('disables only Apply when a saved profile endpoint is missing', () => {
  const actions = renderProfileWithAvailability({
    output: [],
    input: ['input-endpoint-id']
  });

  assert.equal(actions[0].disabled, true);
  assert.equal(actions[1].disabled, false);
  assert.equal(actions[2].disabled, false);
});

test('keeps Apply enabled when both saved endpoints are available', () => {
  const actions = renderProfileWithAvailability({
    output: ['output-endpoint-id'],
    input: ['input-endpoint-id']
  });

  assert.equal(actions[0].disabled, false);
  assert.equal(actions[1].disabled, false);
  assert.equal(actions[2].disabled, false);
});
