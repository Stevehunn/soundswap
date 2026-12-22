// Create, rename, and delete user-defined profile groups.
function createProfileGroupId() {
  return globalThis.crypto?.randomUUID?.()
    || 'group-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function renderProfileGroupSelect(selectedId = null) {
  const select = document.getElementById('profileGroupSelect');
  if (!select) return;
  const t = currentTranslations();
  select.replaceChildren();
  const ungrouped = document.createElement('option');
  ungrouped.value = '';
  ungrouped.textContent = t.profileGroupUngrouped;
  select.appendChild(ungrouped);
  for (const group of appConfiguration?.profile_groups || []) {
    const option = document.createElement('option');
    option.value = group.id;
    option.textContent = group.name;
    select.appendChild(option);
  }
  select.value = selectedId || '';
}

function openProfileGroupManager() {
  renderProfileGroupManager();
  openAccessibleDialog('profileGroupManagerDialog', 'newProfileGroupName');
}

function closeProfileGroupManager() {
  closeAccessibleDialog('profileGroupManagerDialog');
}

function focusProfileGroupName(groupId) {
  document.getElementById('profileGroupName-' + groupId)?.focus();
}

function renderProfileGroupManager() {
  const list = document.getElementById('profileGroupList');
  if (!list) return;
  list.replaceChildren();
  const t = currentTranslations();
  const groups = appConfiguration?.profile_groups || [];
  if (!groups.length) {
    const empty = document.createElement('p');
    empty.className = 'settings-hint';
    empty.textContent = t.profileGroupsEmpty;
    list.appendChild(empty);
    return;
  }

  for (const group of groups) {
    const row = document.createElement('div');
    row.className = 'profile-group-manager-row';
    const input = document.createElement('input');
    input.id = 'profileGroupName-' + group.id;
    input.type = 'text';
    input.maxLength = 40;
    input.value = group.name;
    input.setAttribute('aria-label', t.profileGroupNameForGroup.replace('{name}', group.name));
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'secondary-button';
    rename.textContent = t.profileGroupRename;
    rename.setAttribute('aria-label', t.profileGroupRenameForGroup.replace('{name}', group.name));
    rename.addEventListener('click', () => renameProfileGroup(group.id, input.value));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary-button danger-outline';
    remove.textContent = t.delete;
    remove.setAttribute('aria-label', t.profileGroupDeleteForGroup.replace('{name}', group.name));
    remove.addEventListener('click', () => deleteProfileGroup(group.id));
    row.append(input, rename, remove);
    list.appendChild(row);
  }
}

async function createProfileGroup() {
  const input = document.getElementById('newProfileGroupName');
  const name = input?.value.trim();
  if (!name) {
    showAudioStatus(currentTranslations().profileGroupNameRequired, true);
    input?.focus();
    return;
  }
  if (name.length > 40 || appConfiguration.profile_groups.some(group => group.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    showAudioStatus(currentTranslations().profileGroupNameInvalid, true);
    return;
  }
  const group = { id: createProfileGroupId(), name };
  appConfiguration.profile_groups.push(group);
  try {
    await persistConfiguration();
    input.value = '';
    renderProfileGroupManager();
    renderProfileGroupSelect(group.id);
    renderAudioProfiles();
    showAudioStatus(currentTranslations().profileGroupCreated);
  } catch (error) {
    appConfiguration.profile_groups.pop();
    showAudioStatus(currentTranslations().profileGroupSaveFailed.replace('{error}', String(error)), true);
  }
}

async function renameProfileGroup(groupId, requestedName) {
  const group = appConfiguration.profile_groups.find(item => item.id === groupId);
  const name = String(requestedName || '').trim();
  if (!group || !name) return;
  if (name.length > 40 || appConfiguration.profile_groups.some(item => item.id !== groupId && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    showAudioStatus(currentTranslations().profileGroupNameInvalid, true);
    renderProfileGroupManager();
    focusProfileGroupName(groupId);
    return;
  }
  const previousName = group.name;
  group.name = name;
  try {
    await persistConfiguration();
    renderProfileGroupManager();
    renderAudioProfiles();
    focusProfileGroupName(groupId);
    showAudioStatus(currentTranslations().profileGroupRenamed);
  } catch (error) {
    group.name = previousName;
    renderProfileGroupManager();
    focusProfileGroupName(groupId);
    showAudioStatus(currentTranslations().profileGroupSaveFailed.replace('{error}', String(error)), true);
  }
}

let pendingDeleteProfileGroupId = null;

function deleteProfileGroup(groupId) {
  const group = appConfiguration.profile_groups.find(item => item.id === groupId);
  if (!group) return;
  pendingDeleteProfileGroupId = groupId;
  document.getElementById('deleteProfileGroupMessage').textContent =
    currentTranslations().profileGroupDeleteConfirm.replace('{name}', group.name);
  openAccessibleDialog('deleteProfileGroupDialog');
}

function cancelDeleteProfileGroup() {
  pendingDeleteProfileGroupId = null;
  closeAccessibleDialog('deleteProfileGroupDialog');
}

async function confirmDeleteProfileGroup() {
  const groupId = pendingDeleteProfileGroupId;
  const group = appConfiguration.profile_groups.find(item => item.id === groupId);
  if (!group) {
    cancelDeleteProfileGroup();
    return;
  }

  const previousGroups = appConfiguration.profile_groups.slice();
  const previousAssignments = appConfiguration.configurations.map(profile => profile.group_id);
  const collapsedStates = appConfiguration.profile_group_collapsed ||= {};
  const hadCollapsedState = Object.prototype.hasOwnProperty.call(collapsedStates, groupId);
  const previousCollapsedState = collapsedStates[groupId];

  appConfiguration.profile_groups = appConfiguration.profile_groups.filter(item => item.id !== groupId);
  appConfiguration.configurations.forEach(profile => {
    if (profile.group_id === groupId) profile.group_id = null;
  });
  delete collapsedStates[groupId];

  try {
    await persistConfiguration();
    cancelDeleteProfileGroup();
    renderProfileGroupManager();
    renderProfileGroupSelect();
    renderAudioProfiles();
    document.getElementById('newProfileGroupName')?.focus();
    showAudioStatus(currentTranslations().profileGroupDeleted);
  } catch (error) {
    appConfiguration.profile_groups = previousGroups;
    appConfiguration.configurations.forEach((profile, index) => { profile.group_id = previousAssignments[index] ?? null; });
    if (hadCollapsedState) collapsedStates[groupId] = previousCollapsedState;
    else delete collapsedStates[groupId];
    cancelDeleteProfileGroup();
    renderProfileGroupManager();
    document.getElementById('newProfileGroupName')?.focus();
    showAudioStatus(currentTranslations().profileGroupSaveFailed.replace('{error}', String(error)), true);
  }
}
