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
        const row = document.createElement('article');
        row.className = 'profile-row' + (active ? ' profile-active' : '');
        const identity = document.createElement('div'); identity.className = 'profile-identity';
        const emoji = document.createElement('span'); emoji.className = 'profile-emoji'; emoji.textContent = profile.emoji || '🎧';
        const details = document.createElement('div'); details.className = 'profile-details';
        const name = document.createElement('div'); name.className = 'profile-name-line';
        const title = document.createElement('strong'); title.textContent = profile.name; name.appendChild(title);
        if (active) { const badge = document.createElement('span'); badge.className = 'active-badge'; badge.textContent = t.active; name.appendChild(badge); }
        const description = document.createElement('p'); description.textContent = t.outputLabel + ': ' + (profile.output_device_name || profile.output_device) + ' · ' + t.inputLabel + ': ' + (profile.input_device_name || profile.input_device);
        details.append(name,description); identity.append(emoji,details);
        const actions = document.createElement('div'); actions.className = 'profile-actions';
        if (profile.hotkey) { const hotkey=document.createElement('kbd'); hotkey.textContent=profile.hotkey.replaceAll('+',' + '); actions.appendChild(hotkey); }
        const apply = document.createElement('button'); apply.className = active ? 'secondary-button' : 'primary-button'; apply.textContent = active ? t.active : t.apply; apply.disabled = active; apply.addEventListener('click',()=>applyAudioProfile(profile.name));
        const edit = document.createElement('button'); edit.className='secondary-button'; edit.textContent=t.edit; edit.addEventListener('click',()=>openProfileEditor(index));
        const remove = document.createElement('button'); remove.className='secondary-button danger-outline'; remove.textContent=t.delete; remove.addEventListener('click',()=>deleteAudioProfile(index));
        actions.append(apply,edit,remove); row.append(identity,actions); container.appendChild(row);
      });
    }

    async function toggleStartWithWindows(enabled) {
      const checkbox = document.getElementById('startWithWindows');
      checkbox.disabled = true;
      try {
        await getTauriInvoke()('set_start_with_windows', { enabled });
        if (appConfiguration) appConfiguration.start_with_windows = enabled;
        showAudioStatus(enabled
          ? currentTranslations().startupEnabled
          : currentTranslations().startupDisabled);
      } catch (error) {
        checkbox.checked = !enabled;
        showAudioStatus(currentTranslations().startupSaveFailed.replace('{error}', String(error)), true);
      } finally {
        checkbox.disabled = false;
      }
    }

    async function loadAppVersion() {
      try {
        const version = await getTauriInvoke()('get_app_version');
        document.getElementById('versionText').textContent = 'v' + version;
        const currentVersion = document.getElementById('currentVersion');
        if (currentVersion) currentVersion.textContent = 'v' + version;
      } catch (error) {
        document.getElementById('versionText').textContent = '—';
        showAudioStatus(String(error), true);
      }
    }

    async function loadAppConfiguration() {
      const profilesContainer = document.getElementById('audioProfiles');
      try {
        appConfiguration = await getTauriInvoke()('load_configuration');
        appConfiguration.configurations ||= [];
        appConfiguration.shortcuts ||= {show_window:'CTRL+ALT+S',next_profile:'CTRL+ALT+N',previous_profile:'CTRL+ALT+P'};
        appConfiguration.active_profile ??= null;

        // Keep an explicit user choice; otherwise initialize from the Windows/WebView OS locale.
        const savedLanguage = localStorage.getItem('soundswap_language');
        if (savedLanguage && translations[savedLanguage]) {
          appConfiguration.language = savedLanguage;
        } else {
          const locale = (navigator.languages?.[0] || navigator.language || 'en').toLowerCase();
          appConfiguration.language = locale.startsWith('fr') ? 'fr' : 'en';
          localStorage.setItem('soundswap_language', appConfiguration.language);
          await persistConfiguration();
        }
        appConfiguration.language = translations[appConfiguration.language] ? appConfiguration.language : 'en';
        if (!appConfiguration.theme || appConfiguration.theme === 'system') {
          appConfiguration.theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
          await persistConfiguration();
        }

        localStorage.setItem('soundswap_language', appConfiguration.language);
        applyLanguage(appConfiguration.language);
        applyTheme(appConfiguration.theme);
        document.getElementById('notifyProfileChange').checked = appConfiguration.notify_on_profile_change !== false;
        document.getElementById('checkForUpdates').checked = appConfiguration.check_for_updates !== false;
        renderAudioProfiles();
        renderShortcutSettings();

        try {
          const startup = await getTauriInvoke()('get_start_with_windows');
          appConfiguration.start_with_windows = startup;
          document.getElementById('startWithWindows').checked = startup;
        } catch (error) {
          showAudioStatus(String(error), true);
        }
        if (appConfiguration.check_for_updates !== false) checkForUpdates(true);
      } catch (error) {
        if (profilesContainer) {
          profilesContainer.textContent = currentTranslations().profileLoadFailed.replace('{error}', String(error));
        }
        showAudioStatus(currentTranslations().profileLoadFailed.replace('{error}', String(error)), true);
      }
    }

    async function changeLanguage(lang) {
      const selectedLanguage = translations[lang] ? lang : 'en';
      const previousLanguage = appConfiguration?.language || document.documentElement.lang || 'en';
      applyLanguage(selectedLanguage);
      localStorage.setItem('soundswap_language', selectedLanguage);
      if (!appConfiguration) return;

      appConfiguration.language = selectedLanguage;
      try {
        await persistConfiguration();
        renderAudioProfiles();
      } catch (error) {
        appConfiguration.language = previousLanguage;
        localStorage.setItem('soundswap_language', previousLanguage);
        applyLanguage(previousLanguage);
        renderAudioProfiles();
        showAudioStatus(currentTranslations().languageSaveFailed.replace('{error}', String(error)), true);
      }
    }

    let editingProfileIndex = null;
    async function openProfileEditor(index=null) {
      editingProfileIndex=index;
      const profile=index===null?null:appConfiguration.configurations[index];
      document.getElementById('profileEditorTitle').textContent=profile?currentTranslations().edit:currentTranslations().newProfile;
      document.getElementById('profileName').value=profile?.name||'';
      document.getElementById('profileEmoji').value=profile?.emoji||'';
      document.getElementById('profileHotkey').value=profile?.hotkey||'';
      document.getElementById('profileEditorDialog').classList.remove('hidden');
      await refreshAudioDevices();
      if(profile){
        document.getElementById('outputDeviceSelect').value=profile.output_device;
        document.getElementById('inputDeviceSelect').value=profile.input_device;
      }
    }
    function closeProfileEditor(){document.getElementById('profileEditorDialog').classList.add('hidden');editingProfileIndex=null;}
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
        hotkey:document.getElementById('profileHotkey').value||null};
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

    async function applyAudioProfile(profileName) {
      const profile=appConfiguration?.configurations?.find(item=>item.name===profileName);if(!profile)return;
      try{
        await getTauriInvoke()('activate_audio_profile',{profileName});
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

    let pendingDeleteIndex=null;
    function deleteAudioProfile(index){
      const profile=appConfiguration.configurations[index];if(!profile)return;
      pendingDeleteIndex=index;
      document.getElementById('deleteProfileMessage').textContent=currentTranslations().confirmDelete.replace('{name}',profile.name);
      document.getElementById('deleteProfileDialog').classList.remove('hidden');
    }
    function cancelDeleteProfile(){pendingDeleteIndex=null;document.getElementById('deleteProfileDialog').classList.add('hidden');}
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

