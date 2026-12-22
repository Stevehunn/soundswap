const defaultCustomTheme = { bg:'#0B1620', card:'#12263A', text:'#E6F1FF', accent:'#4CC9F0', iconColor:'#FFFFFF' };

function readLegacyCustomTheme() {
  try {
    const stored = localStorage.getItem('soundswap_custom_theme');
    if (!stored) return null;
    const parsed = JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object') return null;
    const colors = { ...defaultCustomTheme };
    for (const key of Object.keys(defaultCustomTheme)) {
      if (typeof parsed[key] === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed[key])) {
        colors[key] = parsed[key];
      }
    }
    return colors;
  } catch (_) {
    return null;
  }
}

function getCustomTheme() {
  return {
    ...defaultCustomTheme,
    ...(appConfiguration?.custom_theme_colors || readLegacyCustomTheme() || {})
  };
}

// Migrate colors saved by older versions from WebView storage into the main
// application configuration. The caller persists the updated configuration.
function migrateLegacyCustomTheme() {
  if (!appConfiguration || appConfiguration.custom_theme_colors) return false;
  const legacyColors = readLegacyCustomTheme();
  if (!legacyColors) return false;
  appConfiguration.custom_theme_colors = legacyColors;
  return true;
}

function applyTheme(theme) {
  const custom = getCustomTheme();
  const colors = theme === 'light'
    ? { bg:'#EDF3F7', card:'#FFFFFF', text:'#172B3A', accent:'#159FC4' }
    : theme === 'custom' ? custom : defaultCustomTheme;
  document.body.dataset.theme = theme === 'light' ? 'light' : 'dark';
  document.body.dataset.customTheme = theme === 'custom' ? 'true' : 'false';
  const root = document.documentElement;
  root.style.setProperty('--app-bg', colors.bg);
  root.style.setProperty('--surface', colors.card);
  root.style.setProperty('--surface-raised', theme === 'light' ? '#F3F8FB' : colors.card);
  root.style.setProperty('--surface-soft', theme === 'light' ? '#E8F0F5' : '#0D1924');
  root.style.setProperty('--text', colors.text);
  root.style.setProperty('--accent', colors.accent);
  root.style.setProperty('--control-icon-color', theme === 'light' ? '#111827' : theme === 'custom' ? colors.iconColor : '#FFFFFF');
  root.style.setProperty('--border', theme === 'light' ? '#C8D8E2' : '#294254');
  root.style.colorScheme = theme === 'light' ? 'light' : 'dark';
  const selector = document.getElementById('themeSelect');
  if (selector) selector.value = theme;
  updateThemeSelectIcon(theme);
  document.getElementById('customThemeAction')?.classList.toggle('hidden', theme !== 'custom');
  localStorage.setItem('soundswap_theme', theme);
}

async function changeTheme(theme) {
  const previous = appConfiguration?.theme || 'dark';
  applyTheme(theme);
  if (appConfiguration) {
    appConfiguration.theme = theme;
    try {
      await persistConfiguration();
    } catch (error) {
      appConfiguration.theme = previous;
      applyTheme(previous);
      showAudioStatus(String(error), true);
    }
  }
  if (theme === 'custom') document.getElementById('customThemeAction')?.classList.remove('hidden');
}

// Custom theme color picker and preset controls.
function setCustomThemePickerValues(colors) {
  for (const [key, id] of [['bg','bgColorPicker'],['card','cardColorPicker'],['text','textColorPicker'],['accent','accentColorPicker'],['iconColor','iconColorPicker']]) {
    document.getElementById(id).value = colors[key];
    document.getElementById(id.replace('Picker','Text')).value = colors[key].toUpperCase();
  }
  updateThemePresetSelection();
}

function updateThemePresetSelection() {
  const accent = document.getElementById('accentColorPicker').value.toUpperCase();
  for (const button of document.querySelectorAll('[data-theme-preset]')) {
    const isSelected = button.getAttribute('data-theme-preset').toUpperCase() === accent;
    button.setAttribute('aria-pressed', String(isSelected));
  }
}

function openColorPicker() {
  setCustomThemePickerValues(getCustomTheme());
  openAccessibleDialog('colorPicker');
}

function closeColorPicker() {
  closeAccessibleDialog('colorPicker');
}

function syncColorText(id) {
  document.getElementById(id.replace('Picker','Text')).value = document.getElementById(id).value.toUpperCase();
  if (id === 'accentColorPicker') updateThemePresetSelection();
}

function syncColorPicker(textId, pickerId) {
  const value = document.getElementById(textId).value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(value)) {
    document.getElementById(pickerId).value = value;
  } else {
    document.getElementById(textId).value = document.getElementById(pickerId).value.toUpperCase();
  }
  if (pickerId === 'accentColorPicker') updateThemePresetSelection();
}

function selectThemePreset(accent) {
  setCustomThemePickerValues({ ...defaultCustomTheme, accent });
  document.getElementById('colorPicker').classList.remove('hidden');
}

async function applyCustomTheme() {
  if (!appConfiguration) {
    showAudioStatus('The application configuration is not loaded.', true);
    return;
  }

  const colors = {
    bg: document.getElementById('bgColorPicker').value,
    card: document.getElementById('cardColorPicker').value,
    text: document.getElementById('textColorPicker').value,
    accent: document.getElementById('accentColorPicker').value,
    iconColor: document.getElementById('iconColorPicker').value
  };
  const previousTheme = appConfiguration.theme;
  const previousColors = appConfiguration.custom_theme_colors;

  try {
    appConfiguration.custom_theme_colors = colors;
    appConfiguration.theme = 'custom';
    await persistConfiguration();
    try {
      localStorage.removeItem('soundswap_custom_theme');
    } catch (_) {
      // The persisted configuration is authoritative; legacy cleanup is best-effort.
    }
    applyTheme('custom');
    closeColorPicker();
  } catch (error) {
    appConfiguration.theme = previousTheme;
    appConfiguration.custom_theme_colors = previousColors;
    showAudioStatus(String(error), true);
  }
}

function resetCustomTheme() {
  setCustomThemePickerValues(defaultCustomTheme);
}

function updateThemeSelectIcon(theme) {
  const icon = document.getElementById('themeSelectIcon');
  if (!icon) return;
  const isLight = theme === 'light';
  icon.innerHTML = isLight
    ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>'
    : '<path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/>';
}
