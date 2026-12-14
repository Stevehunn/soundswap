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

    // Render saved profiles and expose their activation state.
    function renderAudioProfiles() {
      const container = document.getElementById('audioProfiles');
      container.replaceChildren();
      const profiles = appConfiguration?.configurations || [];
      const t = currentTranslations();
      if (!profiles.length) {
        const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = t.noProfiles; container.appendChild(empty); return;
      }
      profiles.forEach((profile,index) => {
        const active = appConfiguration.active_profile === profile.name;
        const missingDevices = getMissingProfileDevices(profile, availableAudioDevices);
        const row = document.createElement('article');
        row.className = 'profile-row' + (active ? ' profile-active' : '');
        if (row.dataset) row.dataset.profileIndex = String(index);
        const dragHandle = document.createElement('button');
        dragHandle.type = 'button';
        dragHandle.className = 'profile-drag-handle';
        dragHandle.draggable = true;
        dragHandle.textContent = '⠿';
        dragHandle.title = t.reorderProfile;
        dragHandle.setAttribute('aria-label', t.reorderProfile);
        dragHandle.addEventListener('keydown', event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          const offset = event.key === 'ArrowUp' ? -1 : 1;
          void moveAudioProfile(index, index + offset, true);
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
          badge.title = t.missingDeviceDetails.replace('{devices}', missingDevices.map(device => (device.direction === 'output' ? t.outputLabel : t.inputLabel) + ': ' + device.name).join('\n'));
          badge.setAttribute('aria-label', badge.title);
          name.appendChild(badge);
        }
        const description = document.createElement('p');
        appendProfileDeviceDescription(description, t.outputLabel, profile.output_device_name || profile.output_device, 'output', missingDevices, t);
        description.append(document.createTextNode(' · '));
        appendProfileDeviceDescription(description, t.inputLabel, profile.input_device_name || profile.input_device, 'input', missingDevices, t);
        details.append(name,description); identity.append(emoji,details);
        const actions = document.createElement('div'); actions.className = 'profile-actions';
        if (profile.hotkey) { const hotkey=document.createElement('kbd'); hotkey.textContent=profile.hotkey.replaceAll('+',' + '); actions.appendChild(hotkey); }
        const apply = document.createElement('button'); apply.className = active ? 'secondary-button' : 'primary-button'; apply.textContent = active ? t.active : t.apply; apply.disabled = active || Boolean(missingDevices?.length); if (missingDevices?.length) apply.title = t.profileCannotApply; apply.addEventListener('click',()=>applyAudioProfile(profile.name));
        const edit = document.createElement('button'); edit.className='secondary-button profile-edit-button'; edit.innerHTML='<span></span><svg class="profile-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/><path d="m15 5 4 4"/></svg>'; edit.querySelector('span').textContent=t.edit; edit.addEventListener('click',()=>openProfileEditor(index));
        const duplicate = document.createElement('button'); duplicate.className='secondary-button profile-duplicate-button'; duplicate.innerHTML='<span></span><svg class="profile-duplicate-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>'; duplicate.querySelector('span').textContent=t.duplicate; duplicate.addEventListener('click',()=>duplicateAudioProfile(index));
        const remove = document.createElement('button'); remove.className='secondary-button danger-outline profile-delete-button'; remove.innerHTML='<span></span><svg class="profile-delete-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg>'; remove.querySelector('span').textContent=t.delete; remove.addEventListener('click',()=>deleteAudioProfile(index));
        actions.append(apply,edit,duplicate,remove); row.append(dragHandle,identity,actions); container.appendChild(row);
      });
      setupProfileReordering(container);
    }

    function setupProfileReordering(container) {
      if (!container?.dataset) return;
      if (container.dataset.reorderListeners === 'true') return;
      container.dataset.reorderListeners = 'true';
      let draggedIndex = null;
      const clearDragStyles = () => {
        container.querySelectorAll('.profile-row').forEach(row => row.classList.remove('profile-dragging', 'profile-drop-target'));
      };
      container.addEventListener('dragstart', event => {
        const row = event.target.closest('.profile-row');
        if (!row || !event.target.closest('.profile-drag-handle')) {
          event.preventDefault();
          return;
        }
        draggedIndex = Number(row.dataset.profileIndex);
        row.classList.add('profile-dragging');
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', String(draggedIndex));
        }
      });
      container.addEventListener('dragover', event => {
        const row = event.target.closest('.profile-row');
        if (!row || draggedIndex === null) return;
        event.preventDefault();
        clearDragStyles();
        row.classList.add('profile-drop-target');
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      });
      container.addEventListener('drop', event => {
        const row = event.target.closest('.profile-row');
        if (!row || draggedIndex === null) return;
        event.preventDefault();
        const fromIndex = event.dataTransfer
          ? Number(event.dataTransfer.getData('text/plain'))
          : draggedIndex;
        const toIndex = Number(row.dataset.profileIndex);
        draggedIndex = null;
        clearDragStyles();
        void moveAudioProfile(fromIndex, toIndex);
      });
      container.addEventListener('dragend', () => {
        draggedIndex = null;
        clearDragStyles();
      });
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
          document.querySelectorAll('.profile-drag-handle')[toIndex]?.focus();
        }
        return true;
      } catch (error) {
        appConfiguration.configurations = previousOrder;
        renderAudioProfiles();
        showAudioStatus(currentTranslations().profileReorderFailed.replace('{error}', String(error)), true);
        if (restoreFocus) {
          document.querySelectorAll('.profile-drag-handle')[fromIndex]?.focus();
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
