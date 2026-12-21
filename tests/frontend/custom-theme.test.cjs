const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const colors = {
  bg: '#AAAAAA',
  card: '#BBBBBB',
  text: '#CCCCCC',
  accent: '#DDDDDD',
  iconColor: '#EEEEEE'
};

function createThemeContext({
  storedTheme = null,
  customThemeColors = null,
  saveConfiguration = async () => {}
} = {}) {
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
    appConfiguration: { theme: 'dark', custom_theme_colors: customThemeColors },
    persistConfiguration: async () => saveConfiguration(context.appConfiguration),
    showAudioStatus(message, isError) { calls.errors.push({ message, isError }); },
    updateThemeSelectIcon() {},
    closeAccessibleDialog() {}
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../../src-tauri/frontend/js/theme.js'), 'utf8'),
    context
  );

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

function fillColorPicker(context, selectedColors = colors) {
  for (const [key, id] of [
    ['bg', 'bgColorPicker'],
    ['card', 'cardColorPicker'],
    ['text', 'textColorPicker'],
    ['accent', 'accentColorPicker'],
    ['iconColor', 'iconColorPicker']
  ]) {
    context.document.getElementById(id).value = selectedColors[key];
  }
}

test('preset selection only changes the editor preview', () => {
  const { context, elements, localStorage } = createThemeContext();
  context.selectThemePreset('#A78BFA');

  assert.equal(localStorage.getItem('soundswap_custom_theme'), null);
  assert.equal(context.appConfiguration.custom_theme_colors, null);
  assert.equal(elements.get('accentColorPicker').value, '#A78BFA');
  assert.equal(elements.get('accentColorText').value, '#A78BFA');
});

test('reset only changes the editor preview', () => {
  const previous = JSON.stringify({ bg: '#111111', card: '#222222', text: '#333333', accent: '#444444', iconColor: '#555555' });
  const { context, localStorage, elements } = createThemeContext({
    storedTheme: previous,
    customThemeColors: colors
  });
  context.resetCustomTheme();

  assert.deepEqual(JSON.parse(JSON.stringify(context.appConfiguration.custom_theme_colors)), colors);
  assert.equal(localStorage.getItem('soundswap_custom_theme'), previous);
  assert.equal(elements.get('bgColorPicker').value, '#0B1620');
});

test('uses colors from the persisted application configuration instead of stale local storage', () => {
  const staleColors = JSON.stringify({ bg: '#111111', card: '#222222', text: '#333333', accent: '#444444', iconColor: '#555555' });
  const { context } = createThemeContext({ storedTheme: staleColors, customThemeColors: colors });

  assert.deepEqual(JSON.parse(JSON.stringify(context.getCustomTheme())), colors);
});

test('migrates valid legacy local storage colors into the application configuration', () => {
  const legacyColors = JSON.stringify(colors);
  const { context, localStorage } = createThemeContext({ storedTheme: legacyColors });

  assert.equal(context.migrateLegacyCustomTheme(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(context.appConfiguration.custom_theme_colors)), colors);
  assert.equal(localStorage.getItem('soundswap_custom_theme'), legacyColors);
});

test('restores previous settings when saving custom colors fails', async () => {
  const previousColors = { bg: '#111111', card: '#222222', text: '#333333', accent: '#444444', iconColor: '#555555' };
  const { context, localStorage, calls } = createThemeContext({
    customThemeColors: previousColors,
    saveConfiguration: async () => { throw new Error('save failed'); }
  });
  fillColorPicker(context);

  await context.applyCustomTheme();

  assert.equal(context.appConfiguration.theme, 'dark');
  assert.deepEqual(JSON.parse(JSON.stringify(context.appConfiguration.custom_theme_colors)), previousColors);
  assert.deepEqual(calls.applied, []);
  assert.equal(calls.closed, 0);
  assert.equal(calls.errors.length, 1);
  assert.equal(calls.errors[0].isError, true);
  assert.equal(localStorage.getItem('soundswap_custom_theme'), null);
});

test('persists custom colors in the application configuration before applying the theme', async () => {
  let savedConfiguration;
  const { context, localStorage, calls } = createThemeContext({
    saveConfiguration: async (configuration) => {
      savedConfiguration = JSON.parse(JSON.stringify(configuration));
    }
  });
  fillColorPicker(context);

  await context.applyCustomTheme();

  assert.equal(savedConfiguration.theme, 'custom');
  assert.deepEqual(savedConfiguration.custom_theme_colors, colors);
  assert.equal(context.appConfiguration.theme, 'custom');
  assert.deepEqual(JSON.parse(JSON.stringify(context.appConfiguration.custom_theme_colors)), colors);
  assert.deepEqual(calls.applied, ['custom']);
  assert.equal(calls.closed, 1);
  assert.equal(calls.errors.length, 0);
  assert.equal(localStorage.getItem('soundswap_custom_theme'), null);
});
