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
  const presetButtons = ['#4CC9F0', '#A78BFA', '#FF8A4C', '#4ADE80', '#E87961', '#EC4899'].map(accent => ({
    attributes: new Map([['data-theme-preset', accent], ['aria-pressed', 'false']]),
    getAttribute(name) { return this.attributes.get(name) || null; },
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
  }));
  const style = { setProperty() {} };
  const document = {
    body: { dataset: {} },
    documentElement: { style },
    querySelectorAll(selector) {
      return selector === '[data-theme-preset]' ? presetButtons : [];
    },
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
    openAccessibleDialog() {},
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

  return { context, elements, localStorage, calls, presetButtons };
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


test('preset selection exposes the selected color preset to assistive technology', () => {
  const { context, presetButtons } = createThemeContext();
  context.selectThemePreset('#A78BFA');

  assert.deepEqual(
    presetButtons.map(button => button.getAttribute('aria-pressed')),
    ['false', 'true', 'false', 'false', 'false', 'false']
  );
});

test('opening and resetting the theme editor synchronize the selected preset state', () => {
  const { context, presetButtons } = createThemeContext({
    customThemeColors: { ...colors, accent: '#4ADE80' }
  });
  context.openColorPicker();
  assert.deepEqual(
    presetButtons.map(button => button.getAttribute('aria-pressed')),
    ['false', 'false', 'false', 'true', 'false', 'false']
  );

  context.resetCustomTheme();
  assert.deepEqual(
    presetButtons.map(button => button.getAttribute('aria-pressed')),
    ['true', 'false', 'false', 'false', 'false', 'false']
  );
});

test('manual accent color changes clear or restore the matching preset state', () => {
  const { context, presetButtons, elements } = createThemeContext();
  context.selectThemePreset('#A78BFA');

  elements.get('accentColorText').value = '#123456';
  context.syncColorPicker('accentColorText', 'accentColorPicker');
  assert.ok(presetButtons.every(button => button.getAttribute('aria-pressed') === 'false'));

  elements.get('accentColorPicker').value = '#4ADE80';
  context.syncColorText('accentColorPicker');
  assert.deepEqual(
    presetButtons.map(button => button.getAttribute('aria-pressed')),
    ['false', 'false', 'false', 'true', 'false', 'false']
  );
});


test('gives each custom theme color control a distinct accessible name', () => {
  const html = fs.readFileSync(
    path.join(__dirname, '../../src-tauri/frontend/index.html'),
    'utf8'
  );
  const colors = [
    ['bgColorPicker', 'backgroundColorLabel colorPickerTypeLabel'],
    ['bgColorText', 'backgroundColorLabel colorHexValueTypeLabel'],
    ['cardColorPicker', 'cardsColorLabel colorPickerTypeLabel'],
    ['cardColorText', 'cardsColorLabel colorHexValueTypeLabel'],
    ['textColorPicker', 'textColorLabel colorPickerTypeLabel'],
    ['textColorText', 'textColorLabel colorHexValueTypeLabel'],
    ['accentColorPicker', 'accentColorLabel colorPickerTypeLabel'],
    ['accentColorText', 'accentColorLabel colorHexValueTypeLabel'],
    ['iconColorPicker', 'iconColorLabel colorPickerTypeLabel'],
    ['iconColorText', 'iconColorLabel colorHexValueTypeLabel']
  ];

  for (const [id, labelledBy] of colors) {
    const control = html.match(new RegExp('<input[^>]*id="' + id + '"[^>]*>'));
    assert.ok(control, `Expected custom theme control ${id} in the page markup`);
    assert.ok(
      control[0].includes(`aria-labelledby="${labelledBy}"`),
      `Expected ${id} to reference its color name and control type`
    );
  }

  for (const id of [
    'backgroundColorLabel', 'cardsColorLabel', 'textColorLabel',
    'accentColorLabel', 'iconColorLabel', 'colorPickerTypeLabel',
    'colorHexValueTypeLabel'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Expected accessible label element ${id}`);
  }
});
