// Keyboard shortcut capture, persistence and profile emoji selection.
function captureShortcut(event, input) {
  const key = event.key;
  if (key === 'Tab' || ['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return;

  event.preventDefault();
  if (key === 'Escape') {
    input.value = '';
    return;
  }

  const modifiers = [];
  if (event.ctrlKey) modifiers.push('CTRL');
  if (event.altKey) modifiers.push('ALT');
  if (event.shiftKey) modifiers.push('SHIFT');
  if (event.metaKey) modifiers.push('SUPER');

  const keyNames = {
    ' ': 'SPACE',
    ArrowRight: 'RIGHT',
    ArrowLeft: 'LEFT',
    ArrowUp: 'UP',
    ArrowDown: 'DOWN',
    Escape: 'ESC',
    Enter: 'ENTER',
    Backspace: 'BACKSPACE',
    Delete: 'DELETE'
  };

  input.value = [...modifiers, keyNames[key] || key.toUpperCase()].join('+');
}

function clearShortcut(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;

  input.value = '';
  input.focus();
}

async function saveGlobalShortcuts() {
  if (!appConfiguration) return;

  const previousShortcuts = structuredClone(appConfiguration.shortcuts || {});
  appConfiguration.shortcuts = {
    show_window: document.getElementById('showWindowShortcut').value.trim(),
    next_profile: document.getElementById('nextProfileShortcut').value.trim(),
    previous_profile: document.getElementById('previousProfileShortcut').value.trim()
  };

  try {
    await persistConfiguration();
    showAudioStatus(currentTranslations().shortcutSaved);
  } catch (error) {
    if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.shortcut_save_failed');
    appConfiguration.shortcuts = previousShortcuts;
    renderShortcutSettings();
    showAudioStatus(
      currentTranslations().shortcutSaveFailed.replace('{error}', String(error)),
      true
    );
  }
}

function renderShortcutSettings() {
  const shortcuts = appConfiguration?.shortcuts || {};
  document.getElementById('showWindowShortcut').value = shortcuts.show_window || '';
  document.getElementById('nextProfileShortcut').value = shortcuts.next_profile || '';
  document.getElementById('previousProfileShortcut').value = shortcuts.previous_profile || '';
}
