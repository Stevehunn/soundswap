// Automatic profile backup listing and safe restoration.
function formatProfileBackupDate(timestamp) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return String(timestamp);
  return new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

async function loadProfileBackups() {
  const container = document.getElementById('profileBackups');
  if (!container) return;
  container.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'settings-hint';
  loading.textContent = currentTranslations().profileBackupsLoading;
  container.appendChild(loading);
  try {
    const backups = await getTauriInvoke()('list_profile_backups');
    container.replaceChildren();
    if (!backups.length) {
      const empty = document.createElement('p');
      empty.className = 'settings-hint';
      empty.textContent = currentTranslations().profileBackupsEmpty;
      container.appendChild(empty);
      return;
    }
    for (const backup of backups) {
      const row = document.createElement('div');
      row.className = 'profile-backup-row';
      const details = document.createElement('div');
      details.className = 'profile-backup-details';
      const date = document.createElement('strong');
      date.textContent = formatProfileBackupDate(backup.created_at);
      const count = document.createElement('span');
      count.textContent = currentTranslations().profileBackupCount.replace('{count}', String(backup.profile_count));
      details.append(date, count);
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'secondary-button';
      restore.textContent = currentTranslations().profileBackupRestore;
      restore.addEventListener('click', () => restoreProfileBackup(backup.id, date.textContent));
      row.append(details, restore);
      container.appendChild(row);
    }
  } catch (error) {
    container.replaceChildren();
    const failure = document.createElement('p');
    failure.className = 'settings-hint status-error-text';
    failure.textContent = currentTranslations().profileBackupsLoadFailed.replace('{error}', String(error));
    container.appendChild(failure);
  }
}

async function restoreProfileBackup(backupId, backupDate) {
  const t = currentTranslations();
  if (!window.confirm(t.profileBackupConfirm.replace('{date}', backupDate))) return;
  try {
    appConfiguration = await getTauriInvoke()('restore_profile_backup', { backupId });
    renderAudioProfiles();
    renderShortcutSettings();
    await refreshProfileDeviceAvailability();
    await loadProfileBackups();
    showAudioStatus(t.profileBackupRestored);
  } catch (error) {
    if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.profile_backup_restore_failed');
    showAudioStatus(t.profileBackupRestoreFailed.replace('{error}', String(error)), true);
  }
}
