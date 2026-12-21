    // Profile creation and editing.
    let editingProfileIndex = null;
    async function openProfileEditor(index=null) {
      editingProfileIndex=index;
      const profile=index===null?null:appConfiguration.configurations[index];
      document.getElementById('profileEditorTitle').textContent=profile?currentTranslations().edit:currentTranslations().newProfile;
      document.getElementById('profileName').value=profile?.name||'';
      document.getElementById('profileEmoji').value=profile?.emoji||'';
      updateProfileEmojiPickerState();
      document.getElementById('profileHotkey').value=profile?.hotkey||'';
      renderProfileGroupSelect(profile?.group_id || null);
      openAccessibleDialog('profileEditorDialog', 'profileName');
      await refreshAudioDevices();
      if(profile){
        document.getElementById('outputDeviceSelect').value=profile.output_device;
        document.getElementById('inputDeviceSelect').value=profile.input_device;
      }
    }
    function closeProfileEditor(){closeAccessibleDialog('profileEditorDialog');editingProfileIndex=null;}
    async function saveAudioProfile() {
      const name=document.getElementById('profileName').value.trim();
      const outputSelect=document.getElementById('outputDeviceSelect');
      const inputSelect=document.getElementById('inputDeviceSelect');
      const outputDevice=outputSelect.value,inputDevice=inputSelect.value;
      if(!name){showAudioStatus(currentTranslations().profileNameRequired,true);document.getElementById('profileName').focus();return;}
      if(!outputDevice||!inputDevice){showAudioStatus(currentTranslations().bothDevicesRequired,true);return;}
      const previous=editingProfileIndex===null?null:{...appConfiguration.configurations[editingProfileIndex]};
      const previousActive=appConfiguration.active_profile;
      const profile={name,emoji:document.getElementById('profileEmoji').value.trim()||null,output_device:outputDevice,input_device:inputDevice,
        output_device_name:outputSelect.selectedOptions[0]?.textContent||null,input_device_name:inputSelect.selectedOptions[0]?.textContent||null,
        hotkey:document.getElementById('profileHotkey').value||null,
        group_id:document.getElementById('profileGroupSelect')?.value || null};
      if(editingProfileIndex===null)appConfiguration.configurations.push(profile);
      else {
        appConfiguration.configurations[editingProfileIndex]=profile;
        if(previousActive===previous.name) {
          appConfiguration.active_profile=(previous.output_device===outputDevice&&previous.input_device===inputDevice)?name:null;
        }
      }
      try{
        await persistConfiguration();closeProfileEditor();renderAudioProfiles();
        showAudioStatus(currentTranslations().saved);
      }catch(error){
        if(editingProfileIndex===null)appConfiguration.configurations.pop();
        else appConfiguration.configurations[editingProfileIndex]=previous;
        appConfiguration.active_profile=previousActive;
        showAudioStatus(currentTranslations().profileSaveFailed.replace('{error}',String(error)),true);
      }
    }


    // Build a unique, length-limited name for a duplicated profile.
    function createUniqueProfileCopyName(originalName, profiles, copySuffix) {
      const baseName = String(originalName || '').trim();
      const suffixFor = number => number === 1
        ? copySuffix
        : copySuffix.endsWith(')')
          ? copySuffix.slice(0, -1) + ' ' + number + ')'
          : copySuffix + ' ' + number;
      let number = 1;
      while (true) {
        const suffix = suffixFor(number);
        const candidate = baseName.slice(0, Math.max(0, 60 - suffix.length)).trimEnd() + suffix;
        if (!profiles.some(profile => profile.name === candidate)) return candidate;
        number += 1;
      }
    }

    // Duplicate a profile without copying its global keyboard shortcut.
    async function duplicateAudioProfile(index) {
      const source = appConfiguration?.configurations?.[index];
      if (!source) return;

      const t = currentTranslations();
      const duplicate = {
        ...source,
        name: createUniqueProfileCopyName(source.name, appConfiguration.configurations, t.copySuffix),
        hotkey: null
      };
      const insertionIndex = index + 1;
      appConfiguration.configurations.splice(insertionIndex, 0, duplicate);

      try {
        await persistConfiguration();
        renderAudioProfiles();
        showAudioStatus(t.profileDuplicated.replace('{name}', duplicate.name));
      } catch (error) {
        if (appConfiguration.configurations[insertionIndex] === duplicate) {
          appConfiguration.configurations.splice(insertionIndex, 1);
        }
        showAudioStatus(t.profileDuplicateFailed.replace('{error}', String(error)), true);
      }
    }

    // Profile deletion is confirmed before changing persisted configuration.
    let pendingDeleteIndex=null;
    function deleteAudioProfile(index){
      const profile=appConfiguration.configurations[index];if(!profile)return;
      pendingDeleteIndex=index;
      document.getElementById('deleteProfileMessage').textContent=currentTranslations().confirmDelete.replace('{name}',profile.name);
      openAccessibleDialog('deleteProfileDialog');
    }
    function cancelDeleteProfile(){pendingDeleteIndex=null;closeAccessibleDialog('deleteProfileDialog');}
    async function confirmDeleteProfile(){
      const index=pendingDeleteIndex;const removed=appConfiguration.configurations[index];if(!removed){cancelDeleteProfile();return;}
      const previousActiveProfile=appConfiguration.active_profile;
      appConfiguration.configurations.splice(index,1);
      if(appConfiguration.active_profile===removed.name)appConfiguration.active_profile=null;
      try{
        await persistConfiguration();cancelDeleteProfile();renderAudioProfiles();showAudioStatus(currentTranslations().deleted);
      }catch(error){
        appConfiguration.configurations.splice(index,0,removed);appConfiguration.active_profile=previousActiveProfile;
        cancelDeleteProfile();showAudioStatus(currentTranslations().profileDeleteFailed.replace('{error}',String(error)),true);
      }
    }

    // Keep emoji picker labels and selected state in sync with the editable field.
    function updateProfileEmojiPickerState() {
      const selectedEmoji = document.getElementById('profileEmoji')?.value || '';
      const labelPrefix = currentTranslations().chooseAudioEmoji;
      document.querySelectorAll('.emoji-choice').forEach(button => {
        const emoji = button.textContent.trim();
        button.setAttribute('aria-label', `${labelPrefix}: ${emoji}`);
        button.setAttribute('aria-pressed', String(emoji === selectedEmoji));
      });
    }

    // Set the emoji selected in the profile editor.
    function chooseProfileEmoji(emoji) {
      document.getElementById('profileEmoji').value = emoji;
      updateProfileEmojiPickerState();
    }

    if (typeof document !== 'undefined') {
      document.getElementById('profileEmoji')?.addEventListener('input', updateProfileEmojiPickerState);
    }
