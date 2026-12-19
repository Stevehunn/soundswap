const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function createThemeContext({ storedTheme = null, saveConfiguration = async () => {} } = {}) {
  const values = new Map();
  if (storedTheme !== null) values.set('soundswap_custom_theme', storedTheme);
  const elements = new Map();
  const style = { setProperty() {} };
  const document = {
    body: { dataset: {} },
    documentElement: { style },
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          value: '',
          innerHTML: '',
          classList: { add() {}, remove() {}, toggle() {} }
        });
      }
      return elements.get(id);
    }
  };
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
  const calls = { applied: [], closed: 0, errors: [] };
  const context = {
    document,
    localStorage,
    appConfiguration: { theme: 'dark' },
    persistConfiguration: saveConfiguration,
    applyTheme(theme) { calls.applied.push(theme); },
    closeColorPicker() { calls.closed += 1; },
    showAudioStatus(message, isError) { calls.errors.push({ message, isError }); },
    updateThemeSelectIcon() {}
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../../src-tauri/frontend/js/theme.js'), 'utf8'),
    context
  );

  // Instrument the real functions after evaluating theme.js: its function
  // declarations replace any same-named stubs supplied in the VM context.
  const applyTheme = context.applyTheme;
  context.applyTheme = (theme) => {
    calls.applied.push(theme);
    applyTheme(theme);
  };
  const closeColorPicker = context.closeColorPicker;
  context.closeColorPicker = () => {
    calls.closed += 1;
    closeColorPicker();
  };

  return { context, elements, localStorage, calls };
}

test('does not persist a preset before the user applies the custom theme', () => {
  const { context, elements, localStorage } = createThemeContext();
  context.selectThemePreset('#A78BFA');

  assert.equal(localStorage.getItem('soundswap_custom_theme'), null);
  assert.equal(elements.get('accentColorPicker').value, '#A78BFA');
  assert.equal(elements.get('accentColorText').value, '#A78BFA');
});

test('does not persist reset colors until the custom theme is applied', () => {
  const previous = JSON.stringify({ bg: '#111111', card: '#222222', text: '#333333', accent: '#444444', iconColor: '#555555' });
  const { context, localStorage, elements } = createThemeContext({ storedTheme: previous });
  context.resetCustomTheme();

  assert.equal(localStorage.getItem('soundswap_custom_theme'), previous);
  assert.equal(elements.get('bgColorPicker').value, '#0B1620');
});

test('restores the previous theme and custom colors when configuration save fails', async () => {
  const previous = JSON.stringify({ bg: '#111111', card: '#222222', text: '#333333', accent: '#444444', iconColor: '#555555' });
  const { context, elements, localStorage, calls } = createThemeContext({
    storedTheme: previous,
    saveConfiguration: async () => { throw new Error('save failed'); }
  });
  for (const [id, value] of Object.entries({
    bgColorPicker: '#AAAAAA',
    cardColorPicker: '#BBBBBB',
    textColorPicker: '#CCCCCC',
    accentColorPicker: '#DDDDDD',
    iconColorPicker: '#EEEEEE'
  })) context.document.getElementById(id).value = value;

  await context.applyCustomTheme();

  assert.equal(context.appConfiguration.theme, 'dark');
  assert.equal(localStorage.getItem('soundswap_custom_theme'), previous);
  assert.deepEqual(calls.applied, []);
  assert.equal(calls.closed, 0);
  assert.equal(calls.errors.length, 1);
  assert.equal(calls.errors[0].isError, true);
});

test('persists custom colors and applies the theme only after configuration save succeeds', async () => {
  let savedTheme;
  const { context, elements, localStorage, calls } = createThemeContext({
    saveConfiguration: async () => { savedTheme = context.appConfiguration.theme; }
  });
  for (const [id, value] of Object.entries({
    bgColorPicker: '#AAAAAA',
    cardColorPicker: '#BBBBBB',
    textColorPicker: '#CCCCCC',
    accentColorPicker: '#DDDDDD',
    iconColorPicker: '#EEEEEE'
  })) context.document.getElementById(id).value = value;

  await context.applyCustomTheme();

  assert.equal(savedTheme, 'custom');
  assert.equal(context.appConfiguration.theme, 'custom');
  assert.deepEqual(JSON.parse(localStorage.getItem('soundswap_custom_theme')), {
    bg: '#AAAAAA', card: '#BBBBBB', text: '#CCCCCC', accent: '#DDDDDD', iconColor: '#EEEEEE'
  });
  assert.deepEqual(calls.applied, ['custom']);
  assert.equal(calls.closed, 1);
  assert.equal(calls.errors.length, 0);
});
