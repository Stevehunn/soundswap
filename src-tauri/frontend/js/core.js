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

