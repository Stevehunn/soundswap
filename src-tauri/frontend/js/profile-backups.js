// Automatic profile backup listing and safe restoration.
let profileBackupsCache = [];
let profileBackupsExpanded = false;

function formatProfileBackupDate(timestamp) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return String(timestamp);
  return new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

function renderProfileBackups() {
  const container = document.getElementById('profileBackups');
  const toggle = document.getElementById('profileBackupsToggle');
  if (!container) return;
  container.replaceChildren();

  if (!profileBackupsCache.length) {
    const empty = document.createElement('p');
    empty.className = 'settings-hint';
    empty.textContent = currentTranslations().profileBackupsEmpty;
    container.appendChild(empty);
    if (toggle) toggle.classList.add('hidden');
    return;
  }

  const visibleBackups = profileBackupsExpanded
    ? profileBackupsCache
    : profileBackupsCache.slice(0, 1);

  for (const backup of visibleBackups) {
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

  if (toggle) {
    toggle.classList.toggle('hidden', profileBackupsCache.length <= 1);
    toggle.textContent = profileBackupsExpanded
      ? currentTranslations().profileBackupsShowLess
      : currentTranslations().profileBackupsShowAll.replace('{count}', String(profileBackupsCache.length));
  }
}

function toggleProfileBackups() {
  profileBackupsExpanded = !profileBackupsExpanded;
  renderProfileBackups();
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
    profileBackupsCache = await getTauriInvoke()('list_profile_backups');
    renderProfileBackups();
  } catch (error) {
    container.replaceChildren();
    const failure = document.createElement('p');
    failure.className = 'settings-hint status-error-text';
    failure.textContent = currentTranslations().profileBackupsLoadFailed.replace('{error}', String(error));
    container.appendChild(failure);
    const toggle = document.getElementById('profileBackupsToggle');
    if (toggle) toggle.classList.add('hidden');
  }
}

function showProfileBackupFeedback(message, isError = false) {
  const dialog = document.getElementById('profileBackupFeedbackDialog');
  const title = document.getElementById('profileBackupFeedbackTitle');
  const description = document.getElementById('profileBackupFeedbackMessage');
  if (!dialog || !title || !description) {
    showAudioStatus(message, isError);
    return;
  }
  title.textContent = isError
    ? currentTranslations().profileBackupFeedbackErrorTitle
    : currentTranslations().profileBackupFeedbackSuccessTitle;
  description.textContent = message;
  dialog.classList.toggle('backup-feedback-error', isError);
  dialog.classList.remove('hidden');
}

function closeProfileBackupFeedback() {
  document.getElementById('profileBackupFeedbackDialog')?.classList.add('hidden');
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
    showProfileBackupFeedback(t.profileBackupRestored);
  } catch (error) {
    if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.profile_backup_restore_failed');
    showProfileBackupFeedback(t.profileBackupRestoreFailed.replace('{error}', String(error)), true);
  }
}
