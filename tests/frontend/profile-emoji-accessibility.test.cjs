const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/profile-editor.js');

class FakeElement {
  constructor(textContent = '') {
    this.textContent = textContent;
    this.value = '';
    this.attributes = {};
    this.listeners = {};
  }

  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  dispatch(type) { this.listeners[type]?.(); }
}

function createContext(selectedEmoji = '') {
  const input = new FakeElement();
  input.value = selectedEmoji;
  const buttons = ['🎧', '🎤', '🎙️'].map(emoji => new FakeElement(emoji));
  const elements = new Map([['profileEmoji', input]]);
  const document = {
    getElementById(id) { return elements.get(id) || null; },
    querySelectorAll(selector) {
      return selector === '.emoji-choice' ? buttons : [];
    }
  };
  const context = {
    document,
    currentTranslations: () => ({ chooseAudioEmoji: 'Choose an audio emoji' })
  };
  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
  return { context, input, buttons };
}

test('gives each emoji button a distinct accessible name and exposes the selected state', () => {
  const { context, buttons } = createContext('🎤');

  context.updateProfileEmojiPickerState();

  assert.deepEqual(buttons.map(button => button.getAttribute('aria-label')), [
    'Choose an audio emoji: 🎧',
    'Choose an audio emoji: 🎤',
    'Choose an audio emoji: 🎙️'
  ]);
  assert.deepEqual(buttons.map(button => button.getAttribute('aria-pressed')), [
    'false',
    'true',
    'false'
  ]);
});

test('updates the selected state when an emoji button is chosen', () => {
  const { context, input, buttons } = createContext('🎧');

  context.chooseProfileEmoji('🎙️');

  assert.equal(input.value, '🎙️');
  assert.deepEqual(buttons.map(button => button.getAttribute('aria-pressed')), [
    'false',
    'false',
    'true'
  ]);
});

test('updates the selected state when the emoji is edited manually', () => {
  const { input, buttons } = createContext('🎧');

  input.value = '🎤';
  input.dispatch('input');

  assert.deepEqual(buttons.map(button => button.getAttribute('aria-pressed')), [
    'false',
    'true',
    'false'
  ]);
});

test('clears the selected state when the emoji field is empty or custom', () => {
  const { input, buttons } = createContext('🎧');

  input.value = 'custom';
  input.dispatch('input');

  assert.deepEqual(buttons.map(button => button.getAttribute('aria-pressed')), [
    'false',
    'false',
    'false'
  ]);

  input.value = '';
  input.dispatch('input');

  assert.deepEqual(buttons.map(button => button.getAttribute('aria-pressed')), [
    'false',
    'false',
    'false'
  ]);
});
