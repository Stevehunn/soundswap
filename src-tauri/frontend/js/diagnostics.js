const diagnosticEventTranslationKeys = {
  'app.started': 'diagnosticEventAppStarted',
  'profile.activation.succeeded': 'diagnosticEventProfileActivationSucceeded',
  'profile.activation.failed': 'diagnosticEventProfileActivationFailed',
  'audio.default_device.change_failed': 'diagnosticEventAudioDefaultDeviceChangeFailed',
  'audio.default_device.changed': 'diagnosticEventAudioDefaultDeviceChanged',
  'audio.devices.enumeration_failed': 'diagnosticEventAudioEnumerationFailed',
  'configuration.saved': 'diagnosticEventConfigurationSaved',
  'configuration.save_failed': 'diagnosticEventConfigurationSaveFailed',
  'profile_backup.restored': 'diagnosticEventBackupRestored',
  'profile_backup.restore_failed': 'diagnosticEventBackupRestoreFailed',
  'update.check_failed': 'diagnosticEventUpdateCheckFailed',
  'frontend.javascript_error': 'diagnosticEventJavascriptError',
  'frontend.unhandled_rejection': 'diagnosticEventUnhandledRejection',
  'frontend.native_event_listener_failed': 'diagnosticEventNativeEventListenerFailed',
  'frontend.startup_failed': 'diagnosticEventStartupFailed',
  'frontend.audio_refresh_failed': 'diagnosticEventAudioRefreshFailed',
  'frontend.configuration_load_failed': 'diagnosticEventConfigurationLoadFailed',
  'frontend.configuration_save_failed': 'diagnosticEventConfigurationSaveFailed',
  'frontend.shortcut_save_failed': 'diagnosticEventShortcutSaveFailed',
  'frontend.update_check_failed': 'diagnosticEventFrontendUpdateCheckFailed',
  'frontend.profile_import_failed': 'diagnosticEventProfileImportFailed',
  'frontend.profile_export_failed': 'diagnosticEventProfileExportFailed',
  'frontend.profile_backup_restore_failed': 'diagnosticEventFrontendBackupRestoreFailed'
};

const DIAGNOSTIC_LOG_INITIAL_LIMIT = 30;
let diagnosticLogRaw = '';
let diagnosticLogExpanded = false;

function formatDiagnosticLog(rawLog, maxEntries = DIAGNOSTIC_LOG_INITIAL_LIMIT) {
  const entries = String(rawLog || '').split(/\\r?\\n/).filter(Boolean);
  const visibleEntries = Number.isFinite(maxEntries) ? entries.slice(-maxEntries) : entries;
  const translations = currentTranslations();
  return visibleEntries.map(line => {
    const [timestamp, level, event] = line.split('|');
    if (!timestamp || !level || !event || !/^\\d+$/.test(timestamp)) return null;
    const date = new Date(Number(timestamp));
    const formattedDate = Number.isNaN(date.getTime()) ? timestamp : date.toLocaleString();
    const translationKey = diagnosticEventTranslationKeys[event];
    const description = translationKey ? (translations[translationKey] || event) : event;
    return formattedDate + '  ' + level.padEnd(5) + '  ' + description;
  }).filter(Boolean).join('\\n');
}

function countValidDiagnosticEntries(rawLog) {
  return String(rawLog || '').split(/\\r?\\n/).filter(line => {
    const [timestamp, level, event] = line.split('|');
    return Boolean(timestamp && level && event && /^\\d+$/.test(timestamp));
  }).length;
}

function renderDiagnosticLog() {
  const output = document.getElementById('diagnosticLog');
  const toggle = document.getElementById('toggleDiagnosticLog');
  if (output) {
    const formatted = formatDiagnosticLog(
      diagnosticLogRaw,
      diagnosticLogExpanded ? Number.POSITIVE_INFINITY : DIAGNOSTIC_LOG_INITIAL_LIMIT
    );
    output.textContent = formatted || currentTranslations().diagnosticsEmpty;
  }
  if (toggle) {
    const entryCount = countValidDiagnosticEntries(diagnosticLogRaw);
    toggle.classList.toggle('hidden', entryCount <= DIAGNOSTIC_LOG_INITIAL_LIMIT);
    toggle.textContent = diagnosticLogExpanded
      ? currentTranslations().diagnosticsShowLess
      : currentTranslations().diagnosticsShowAll.replace('{count}', String(entryCount));
  }
}

function toggleDiagnosticLog() {
  diagnosticLogExpanded = !diagnosticLogExpanded;
  renderDiagnosticLog();
}

async function loadDiagnosticLog() {
  const output = document.getElementById('diagnosticLog');
  const refreshButton = document.getElementById('refreshDiagnosticLog');
  if (refreshButton) refreshButton.disabled = true;
  if (output) output.textContent = currentTranslations().diagnosticsLoading;
  try {
    diagnosticLogRaw = await getTauriInvoke()('get_diagnostic_log');
    renderDiagnosticLog();
  } catch (_) {
    diagnosticLogRaw = '';
    if (output) output.textContent = currentTranslations().diagnosticsLoadFailed;
    const toggle = document.getElementById('toggleDiagnosticLog');
    if (toggle) toggle.classList.add('hidden');
  } finally {
    if (refreshButton) refreshButton.disabled = false;
  }
}

async function exportDiagnosticLog() {
  try {
    const rawLog = await getTauriInvoke()('get_diagnostic_log');
    const formatted = formatDiagnosticLog(rawLog, Number.POSITIVE_INFINITY);
    if (!formatted) {
      showAudioStatus(currentTranslations().diagnosticsEmpty, true);
      return;
    }
    const blob = new Blob([formatted + '\\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'soundswap-diagnostics-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (_) {
    showAudioStatus(currentTranslations().diagnosticsExportFailed, true);
  }
}
