    // Return null until device availability is known; otherwise list missing endpoints by direction.
    function getMissingProfileDevices(profile, availableDevices) {
      if (!availableDevices) return null;
      const missing = [];
      if (!availableDevices.output.includes(profile.output_device)) {
        missing.push({
          direction: 'output',
          name: profile.output_device_name || profile.output_device
        });
      }
      if (!availableDevices.input.includes(profile.input_device)) {
        missing.push({
          direction: 'input',
          name: profile.input_device_name || profile.input_device
        });
      }
      return missing;
    }

    function appendProfileDeviceDescription(description, label, deviceName, direction, missingDevices, t) {
      description.append(document.createTextNode(label + ': ' + deviceName));
      if (!missingDevices?.some(device => device.direction === direction)) return;

      const warning = document.createElement('span');
      warning.className = 'profile-device-warning';
      warning.textContent = ' ⚠';
      warning.title = t.missingDeviceTooltip.replace('{name}', deviceName);
      warning.setAttribute('aria-label', warning.title);
      description.appendChild(warning);
    }

    // Render profiles grouped by their optional user-defined group.
    function renderAudioProfiles() {
      const container = document.getElementById('audioProfiles');
      const focusedProfileIndex = getFocusedProfileIndex(container);
      container.replaceChildren();
      const profiles = appConfiguration?.configurations || [];
      const groups = appConfiguration?.profile_groups || [];
      const t = currentTranslations();
      if (!profiles.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-state';
        empty.textContent = t.noProfiles;
        container.appendChild(empty);
        return;
      }

      const knownGroupIds = new Set(groups.map(group => group.id));
      const sections = [];
      for (const group of groups) {
        const members = profiles.map((profile, index) => ({ profile, index }))
          .filter(item => item.profile.group_id === group.id);
        if (members.length) sections.push({ group, members });
      }
      const ungrouped = profiles.map((profile, index) => ({ profile, index }))
        .filter(item => !item.profile.group_id || !knownGroupIds.has(item.profile.group_id));
      if (ungrouped.length) sections.push({ group: null, members: ungrouped });

      for (const section of sections) {
        const groupKey = section.group?.id || '__ungrouped__';
        const isCollapsed = appConfiguration.profile_group_collapsed?.[groupKey] === true;
        if (groups.length || section.group) {
          const heading = document.createElement('button');
          heading.type = 'button';
          heading.className = 'profile-group-heading';
          heading.setAttribute('aria-expanded', String(!isCollapsed));
          heading.setAttribute('aria-label', (section.group?.name || t.profileGroupUngrouped)
            + (isCollapsed ? ': ' + t.expandProfileGroup : ': ' + t.collapseProfileGroup));
          const title = document.createElement('strong');
          title.textContent = section.group?.name || t.profileGroupUngrouped;
          const count = document.createElement('span');
          count.className = 'profile-group-count';
          count.textContent = String(section.members.length);
          const chevron = document.createElement('span');
          chevron.className = 'profile-group-chevron' + (isCollapsed ? ' is-collapsed' : '');
          chevron.setAttribute('aria-hidden', 'true');
          chevron.textContent = '⌄';
          heading.append(title, count, chevron);
          heading.addEventListener('click', () => toggleProfileGroupCollapsed(groupKey));
          container.appendChild(heading);
        }
        if (!isCollapsed) {
          for (const item of section.members) {
            container.appendChild(createProfileRow(item.profile, item.index, t));
          }
        }
      }
      setupProfileReordering(container);
      restoreProfileListFocus(container, focusedProfileIndex);
    }

    function getFocusedProfileIndex(container) {
      const activeElement = document.activeElement;
      if (!activeElement || !container.contains(activeElement)) return null;
      const row = activeElement.closest('.profile-row');
      const index = Number(row?.dataset.profileIndex);
      return Number.isInteger(index) ? index : null;
    }

    function restoreProfileListFocus(container, profileIndex) {
      if (!Number.isInteger(profileIndex)) return;
      const row = [...container.querySelectorAll('.profile-row')]
        .find(item => Number(item.dataset.profileIndex) === profileIndex);
      // The Apply button becomes disabled for the active profile, so return focus
      // to its always-available, profile-specific reorder handle instead.
      row?.querySelector('.profile-drag-handle')?.focus();
    }

    async function toggleProfileGroupCollapsed(groupKey) {
      if (!appConfiguration || typeof groupKey !== 'string') return false;
      appConfiguration.profile_group_collapsed ||= {};
      const previous = appConfiguration.profile_group_collapsed[groupKey] === true;
      appConfiguration.profile_group_collapsed[groupKey] = !previous;
      try {
        await persistConfiguration();
        renderAudioProfiles();
        return true;
      } catch (error) {
        if (previous) appConfiguration.profile_group_collapsed[groupKey] = true;
        else delete appConfiguration.profile_group_collapsed[groupKey];
        renderAudioProfiles();
        showAudioStatus(tProfileGroupSaveFailed(error), true);
        return false;
      }
    }

    function tProfileGroupSaveFailed(error) {
      return currentTranslations().profileGroupSaveFailed.replace('{error}', String(error));
    }

    function getProfileReorderLabel(profileName, translations) {
      return translations.reorderProfile.replace('{name}', profileName);
    }

    function createProfileRow(profile, index, t) {
      const active = appConfiguration.active_profile === profile.name;
      const missingDevices = getMissingProfileDevices(profile, availableAudioDevices);
      const row = document.createElement('article');
      row.className = 'profile-row' + (active ? ' profile-active' : '');
      if (row.dataset) {
        row.dataset.profileIndex = String(index);
        row.dataset.profileGroupId = profile.group_id || '';
      }
      const dragHandle = document.createElement('button');
      dragHandle.type = 'button';
      dragHandle.className = 'profile-drag-handle';
      dragHandle.textContent = '⠿';
      const reorderLabel = getProfileReorderLabel(profile.name, t);
      dragHandle.title = reorderLabel;
      dragHandle.setAttribute('aria-label', reorderLabel);
      dragHandle.addEventListener('keydown', event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const siblings = appConfiguration.configurations
          .map((item, profileIndex) => ({ item, profileIndex }))
          .filter(entry => (entry.item.group_id || null) === (profile.group_id || null))
          .map(entry => entry.profileIndex);
        const position = siblings.indexOf(index);
        const targetIndex = siblings[position + (event.key === 'ArrowUp' ? -1 : 1)];
        if (Number.isInteger(targetIndex)) void moveAudioProfile(index, targetIndex, true);
      });
      const identity = document.createElement('div'); identity.className = 'profile-identity';
      const emoji = document.createElement('span'); emoji.className = 'profile-emoji'; emoji.textContent = profile.emoji || '🎧';
      const details = document.createElement('div'); details.className = 'profile-details';
      const name = document.createElement('div'); name.className = 'profile-name-line';
      const title = document.createElement('strong'); title.textContent = profile.name; name.appendChild(title);
      if (active) { const badge = document.createElement('span'); badge.className = 'active-badge'; badge.textContent = t.active; name.appendChild(badge); }
      if (missingDevices?.length) {
        const badge = document.createElement('span');
        badge.className = 'missing-device-badge';
        badge.textContent = missingDevices.length === 1 ? t.missingDevice : t.missingDevices;
        badge.title = t.missingDeviceDetails.replace('{devices}', missingDevices.map(device => (device.direction === 'output' ? t.outputLabel : t.inputLabel) + ': ' + device.name).join('\\n'));
        badge.setAttribute('aria-label', badge.title);
        name.appendChild(badge);
      }
      const description = document.createElement('p');
      appendProfileDeviceDescription(description, t.outputLabel, profile.output_device_name || profile.output_device, 'output', missingDevices, t);
      description.append(document.createTextNode(' · '));
      appendProfileDeviceDescription(description, t.inputLabel, profile.input_device_name || profile.input_device, 'input', missingDevices, t);
      details.append(name, description); identity.append(emoji, details);
      const actions = document.createElement('div'); actions.className = 'profile-actions';
      if (profile.hotkey) { const hotkey=document.createElement('kbd'); hotkey.textContent=profile.hotkey.replaceAll('+',' + '); actions.appendChild(hotkey); }
      const apply = document.createElement('button'); apply.className = active ? 'secondary-button' : 'primary-button'; apply.textContent = active ? t.active : t.apply; apply.disabled = active || Boolean(missingDevices?.length); if (missingDevices?.length) apply.title = t.profileCannotApply; apply.addEventListener('click',()=>applyAudioProfile(profile.name));
      const edit = document.createElement('button'); edit.className='secondary-button profile-edit-button'; edit.innerHTML='<span></span><svg class="profile-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/><path d="m15 5 4 4"/></svg>'; edit.querySelector('span').textContent=t.edit; edit.addEventListener('click',()=>openProfileEditor(index));
      const duplicate = document.createElement('button'); duplicate.className='secondary-button profile-duplicate-button'; duplicate.innerHTML='<span></span><svg class="profile-duplicate-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>'; duplicate.querySelector('span').textContent=t.duplicate; duplicate.addEventListener('click',()=>duplicateAudioProfile(index));
      const remove = document.createElement('button'); remove.className='secondary-button danger-outline profile-delete-button'; remove.innerHTML='<span></span><svg class="profile-delete-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg>'; remove.querySelector('span').textContent=t.delete; remove.addEventListener('click',()=>deleteAudioProfile(index));
      actions.append(apply, edit, duplicate, remove);
      row.append(dragHandle, identity, actions);
      return row;
    }

    function setupProfileReordering(container) {
      if (!container?.dataset) return;
      if (container.dataset.reorderListeners === 'true') return;
      container.dataset.reorderListeners = 'true';

      let dragState = null;
      const clearDragStyles = () => {
        container.querySelectorAll('.profile-row').forEach(row => row.classList.remove('profile-dragging', 'profile-drop-target'));
      };
      const findRowAtPoint = event => {
        const element = document.elementFromPoint?.(event.clientX, event.clientY);
        const row = element?.closest('.profile-row');
        return row && container.contains(row) ? row : null;
      };

      container.addEventListener('pointerdown', event => {
        const handle = event.target.closest('.profile-drag-handle');
        if (!handle || event.button !== 0 || event.isPrimary === false) return;
        const row = handle.closest('.profile-row');
        if (!row) return;

        const fromIndex = Number(row.dataset.profileIndex);
        if (!Number.isInteger(fromIndex)) return;
        dragState = { fromIndex, toIndex: fromIndex, pointerId: event.pointerId };
        row.classList.add('profile-dragging');
        handle.setPointerCapture?.(event.pointerId);
        event.preventDefault();
      });

      container.addEventListener('pointermove', event => {
        if (!dragState || event.pointerId !== dragState.pointerId) return;
        const row = findRowAtPoint(event);
        clearDragStyles();
        [...container.querySelectorAll('.profile-row')].find(row => Number(row.dataset.profileIndex) === dragState.fromIndex)?.classList.add('profile-dragging');
        if (!row) {
          dragState.toIndex = null;
          return;
        }

        const draggedRow = [...container.querySelectorAll('.profile-row')]
          .find(item => Number(item.dataset.profileIndex) === dragState.fromIndex);
        if ((row.dataset.profileGroupId || '') !== (draggedRow?.dataset.profileGroupId || '')) {
          dragState.toIndex = null;
          return;
        }
        row.classList.add('profile-drop-target');
        const targetIndex = Number(row.dataset.profileIndex);
        const rect = row.getBoundingClientRect();
        const dropAfter = event.clientY >= rect.top + rect.height / 2;
        dragState.toIndex = getProfileDropIndex(
          dragState.fromIndex,
          targetIndex,
          dropAfter,
          container.querySelectorAll('.profile-row').length
        );
      });

      const finishPointerDrag = event => {
        if (!dragState || event.pointerId !== dragState.pointerId) return;
        const { fromIndex, toIndex } = dragState;
        dragState = null;
        clearDragStyles();
        if (Number.isInteger(toIndex) && toIndex !== fromIndex) {
          void moveAudioProfile(fromIndex, toIndex);
        }
      };
      container.addEventListener('pointerup', finishPointerDrag);
      container.addEventListener('pointercancel', event => {
        if (!dragState || event.pointerId !== dragState.pointerId) return;
        dragState = null;
        clearDragStyles();
      });
    }

    function getProfileDropIndex(fromIndex, targetIndex, dropAfter, profileCount) {
      if (!Number.isInteger(fromIndex) || !Number.isInteger(targetIndex)
        || !Number.isInteger(profileCount) || fromIndex < 0 || targetIndex < 0
        || fromIndex >= profileCount || targetIndex >= profileCount) return null;
      let insertionIndex = targetIndex + (dropAfter ? 1 : 0);
      if (fromIndex < insertionIndex) insertionIndex -= 1;
      return Math.max(0, Math.min(profileCount - 1, insertionIndex));
    }

    function moveProfileInList(profiles, fromIndex, toIndex) {
      if (!Array.isArray(profiles) || !Number.isInteger(fromIndex) || !Number.isInteger(toIndex)
        || fromIndex < 0 || toIndex < 0 || fromIndex >= profiles.length || toIndex >= profiles.length
        || fromIndex === toIndex) return false;
      const [profile] = profiles.splice(fromIndex, 1);
      profiles.splice(toIndex, 0, profile);
      return true;
    }

    async function moveAudioProfile(fromIndex, toIndex, restoreFocus = false) {
      const profiles = appConfiguration?.configurations;
      if (!Array.isArray(profiles) || fromIndex === toIndex
        || fromIndex < 0 || toIndex < 0 || fromIndex >= profiles.length || toIndex >= profiles.length) return false;
      const previousOrder = [...profiles];
      if (!moveProfileInList(profiles, fromIndex, toIndex)) return false;
      try {
        await persistConfiguration();
        renderAudioProfiles();
        showAudioStatus(currentTranslations().profileReordered);
        if (restoreFocus) {
          [...document.querySelectorAll('.profile-drag-handle')].find(handle => Number(handle.closest('.profile-row')?.dataset.profileIndex) === toIndex)?.focus();
        }
        return true;
      } catch (error) {
        appConfiguration.configurations = previousOrder;
        renderAudioProfiles();
        showAudioStatus(currentTranslations().profileReorderFailed.replace('{error}', String(error)), true);
        if (restoreFocus) {
          [...document.querySelectorAll('.profile-drag-handle')].find(handle => Number(handle.closest('.profile-row')?.dataset.profileIndex) === fromIndex)?.focus();
        }
        return false;
      }
    }

    async function applyAudioProfile(profileName) {
      const profile=appConfiguration?.configurations?.find(item=>item.name===profileName);if(!profile)return;
      try{
        await measurePerformance('audio.activate-profile', () =>
          getTauriInvoke()('activate_audio_profile',{profileName}));
        appConfiguration.active_profile=profileName;
        renderAudioProfiles();
        // The native profile-activated event refreshes the UI and displays the toast.
      }catch(error){showAudioStatus(currentTranslations().shortcutApplyError.replace('{error}',String(error)),true);}
    }

    function showProfileToast(name){
      if(appConfiguration?.notify_on_profile_change===false)return;
      const toast=document.getElementById('profileToast');if(!toast)return;
      toast.textContent=currentTranslations().applied.replace('{name}',name);
      toast.classList.remove('hidden');toast.classList.add('toast-visible');
      clearTimeout(window.profileToastTimer);
      window.profileToastTimer=setTimeout(()=>{toast.classList.remove('toast-visible');setTimeout(()=>toast.classList.add('hidden'),250);},2600);
    }
