    // Language data
    const translations = window.SoundSwaperI18n;

    // Apply a language without changing persisted settings (used during startup).
    function applyLanguage(lang) {
      const selectedLanguage = translations[lang] ? lang : 'en';
      const t = translations[selectedLanguage];
      const languageSelect=document.getElementById('languageSelect');if(languageSelect)languageSelect.value=selectedLanguage;
      document.documentElement.lang = selectedLanguage;
      document.querySelectorAll('[data-i18n]').forEach(el => {
        if (t[el.dataset.i18n]) el.textContent = t[el.dataset.i18n];
      });
      document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { if (t[el.dataset.i18nPlaceholder]) el.placeholder = t[el.dataset.i18nPlaceholder]; });
      document.querySelectorAll('[data-i18n-aria]').forEach(el => { if (t[el.dataset.i18nAria]) el.setAttribute('aria-label', t[el.dataset.i18nAria]); });
    }

    const defaultCustomTheme = { bg:'#0B1620', card:'#12263A', text:'#E6F1FF', accent:'#4CC9F0' };
    function getCustomTheme() { try { return { ...defaultCustomTheme, ...(JSON.parse(localStorage.getItem('soundswap_custom_theme') || '{}')) }; } catch { return {...defaultCustomTheme}; } }
    function applyTheme(theme) {
      const custom=getCustomTheme();
      const colors=theme==='light'?{bg:'#EDF3F7',card:'#FFFFFF',text:'#172B3A',accent:'#159FC4'}:theme==='custom'?custom:defaultCustomTheme;
      document.body.dataset.theme=theme==='light'?'light':'dark';
      document.body.dataset.customTheme=theme==='custom'?'true':'false';
      const root=document.documentElement;
      root.style.setProperty('--app-bg',colors.bg);root.style.setProperty('--surface',colors.card);
      root.style.setProperty('--surface-raised',theme==='light'?'#F3F8FB':colors.card);
      root.style.setProperty('--surface-soft',theme==='light'?'#E8F0F5':'#0D1924');
      root.style.setProperty('--text',colors.text);root.style.setProperty('--accent',colors.accent);
      root.style.setProperty('--border',theme==='light'?'#C8D8E2':'#294254');
      root.style.colorScheme=theme==='light'?'light':'dark';
      const selector=document.getElementById('themeSelect');if(selector)selector.value=theme;
      document.getElementById('customThemeAction')?.classList.toggle('hidden',theme!=='custom');
      localStorage.setItem('soundswap_theme',theme);
    }
    async function changeTheme(theme) {
      const previous=appConfiguration?.theme||'dark';applyTheme(theme);
      if(appConfiguration){appConfiguration.theme=theme;try{await persistConfiguration();}catch(error){appConfiguration.theme=previous;applyTheme(previous);showAudioStatus(String(error),true);}}
      if(theme==='custom')document.getElementById('customThemeAction')?.classList.remove('hidden');
    }

    // Check GitHub releases through the native Rust backend.
    async function checkForUpdates(silent=false) {
      const dialog=document.getElementById('updateDialog');
      const message=document.getElementById('updateMessage');
      const releaseLink=document.getElementById('updateReleaseLink');
      const installButton=document.getElementById('installUpdateButton');
      const button=document.getElementById('updateButton');
      if(!silent&&dialog)dialog.classList.remove('hidden');
      if(button)button.disabled=true;
      if(message)message.textContent=currentTranslations().updateChecking;
      releaseLink.classList.add('hidden');installButton.classList.add('hidden');
      try{
        const result=await getTauriInvoke()('check_for_updates');
        const t=currentTranslations();
        if(result.update_available){
          message.textContent=t.updateAvailable.replace('{version}',result.latest_version);
          releaseLink.href=result.release_url;releaseLink.classList.remove('hidden');
          installButton.textContent=t.installUpdate;installButton.classList.remove('hidden');
          if(silent)dialog.classList.remove('hidden');
        }else if(!silent){message.textContent=t.updateCurrent.replace('{version}',result.current_version);}
        else dialog.classList.add('hidden');
      }catch(error){
        if(!silent)message.textContent=currentTranslations().updateCheckFailed.replace('{error}',String(error));
        else dialog.classList.add('hidden');
      }finally{if(button)button.disabled=false;}
    }

    // Install the signed update through Tauri's native updater plugin.
    async function installUpdate() {
      const button = document.getElementById('installUpdateButton');
      const message = document.getElementById('updateMessage');
      const t = translations[document.documentElement.lang] || translations.en;
      button.disabled = true;
      button.textContent = t.updateInstalling;
      message.textContent = t.updateInstalling;
      try {
        await getTauriInvoke()('install_update');
        // On Windows, the updater launches the installer and exits the current process.
        message.textContent = t.updateInstalling;
      } catch (error) {
        message.textContent = t.updateInstallFailed.replace('{error}', String(error));
        button.disabled = false;
        button.textContent = t.installUpdate;
      }
    }

    function closeUpdateDialog() {
      document.getElementById('updateDialog').classList.add('hidden');
    }

    function openColorPicker() {
      const colors=getCustomTheme();
      for(const [key,id] of [['bg','bgColorPicker'],['card','cardColorPicker'],['text','textColorPicker'],['accent','accentColorPicker']]){
        document.getElementById(id).value=colors[key];document.getElementById(id.replace('Picker','Text')).value=colors[key].toUpperCase();
      }
      document.getElementById('colorPicker').classList.remove('hidden');
    }
    function closeColorPicker(){document.getElementById('colorPicker').classList.add('hidden');}
    function syncColorText(id){document.getElementById(id.replace('Picker','Text')).value=document.getElementById(id).value.toUpperCase();}
    function syncColorPicker(textId,pickerId){const value=document.getElementById(textId).value.trim();if(/^#[0-9a-fA-F]{6}$/.test(value))document.getElementById(pickerId).value=value;else document.getElementById(textId).value=document.getElementById(pickerId).value.toUpperCase();}
    function selectThemePreset(accent){const colors={...defaultCustomTheme,accent};localStorage.setItem('soundswap_custom_theme',JSON.stringify(colors));openColorPicker();}
    async function applyCustomTheme(){
      const colors={bg:document.getElementById('bgColorPicker').value,card:document.getElementById('cardColorPicker').value,text:document.getElementById('textColorPicker').value,accent:document.getElementById('accentColorPicker').value};
      localStorage.setItem('soundswap_custom_theme',JSON.stringify(colors));
      if(appConfiguration){appConfiguration.theme='custom';await persistConfiguration();}
      applyTheme('custom');closeColorPicker();
    }
    function resetCustomTheme(){localStorage.setItem('soundswap_custom_theme',JSON.stringify(defaultCustomTheme));openColorPicker();}

    let appConfiguration = null;

    let audioStatusTimer = null;
    function showAudioStatus(message, isError = false) {
      const status = document.getElementById('audioStatus');
      if (!status) return;
      clearTimeout(audioStatusTimer);
      status.textContent = message;
      status.className = 'mb-4 rounded-lg p-3 text-sm ' + (isError ? 'status-error' : 'status-success');
      audioStatusTimer = setTimeout(() => {
        status.classList.add('hidden');
        status.textContent = '';
      }, 10000);
    }

    function getTauriInvoke() {
      const invoke = window.__TAURI__?.core?.invoke;
      if (!invoke) {
        throw new Error(currentTranslations().desktopOnly);
      }
      return invoke;
    }

    async function loadAudioDirection(deviceType) {
      const invoke = getTauriInvoke();
      const select = document.getElementById(deviceType + 'DeviceSelect');
      const current = document.getElementById(deviceType + 'Current');
      const devices = await invoke('get_audio_devices', { deviceType });
      const defaultDevice = await invoke('get_default_audio_device', { deviceType });
      select.replaceChildren();
      for (const device of devices) select.appendChild(new Option(device.name, device.hardware_id));
      if (!devices.length) select.appendChild(new Option(currentTranslations().noActiveDevices, ''));
      else if (devices.some(device => device.hardware_id === defaultDevice.hardware_id)) select.value = defaultDevice.hardware_id;
      if (current) current.textContent = currentTranslations().currentDefault.replace('{name}', defaultDevice.name);
    }

    async function refreshAudioDevices() {
      const button = document.getElementById('refreshProfileDevices');
      if (button) { button.disabled = true; const label = button.querySelector('.button-label'); if (label) label.textContent = currentTranslations().refreshing; }
      try {
        await Promise.all([loadAudioDirection('output'), loadAudioDirection('input')]);
      } catch (error) {
        showAudioStatus(String(error), true);
        for (const type of ['output','input']) {
          const select = document.getElementById(type + 'DeviceSelect');
          if (select) select.replaceChildren(new Option(currentTranslations().unableLoadDevices,''));
        }
      } finally {
        if (button) { button.disabled = false; const label = button.querySelector('.button-label'); if (label) label.textContent = currentTranslations().refreshDevices; }
      }
    }

    async function applyAudioDevice(deviceType) {
      const select = document.getElementById(deviceType + 'DeviceSelect');
      const deviceId = select.value;
      if (!deviceId) {
        showAudioStatus(currentTranslations().selectDevice, true);
        return;
      }

      try {
        const invoke = getTauriInvoke();
        await invoke('set_default_audio_device', { deviceType, deviceId });
        await loadAudioDirection(deviceType);
        if (appConfiguration?.active_profile) {
          const [output, input] = await Promise.all([
            invoke('get_default_audio_device', { deviceType: 'output' }),
            invoke('get_default_audio_device', { deviceType: 'input' })
          ]);
          const active = appConfiguration.configurations.find(profile => profile.name === appConfiguration.active_profile);
          if (!active || active.output_device !== output.hardware_id || active.input_device !== input.hardware_id) {
            appConfiguration.active_profile = null;
            await persistConfiguration();
            renderAudioProfiles();
          }
        }
        showAudioStatus(currentTranslations().defaultDeviceUpdated.replace('{direction}', deviceType === 'output' ? (document.documentElement.lang === 'fr' ? 'de sortie' : 'output') : (document.documentElement.lang === 'fr' ? 'd’entrée' : 'input')));
      } catch (error) {
        showAudioStatus(String(error), true);
      }
    }

 
    async function persistConfiguration() {
      if (!appConfiguration) return;
      await getTauriInvoke()('save_configuration', { configuration: appConfiguration });
    }

