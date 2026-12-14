    // Last successfully enumerated endpoint IDs used to determine profile availability.
    // Keep the last known snapshot if Windows temporarily fails to answer a check.
    let availableAudioDevices = null;
    let profileDeviceAvailabilityCheck = null;
    let profileDeviceAvailabilityTimer = null;
    let profileDeviceAvailabilityFailureLogged = false;

    const PROFILE_DEVICE_AVAILABILITY_POLL_INTERVAL_MS = 5000;

    async function refreshProfileDeviceAvailability() {
      if (profileDeviceAvailabilityCheck) return profileDeviceAvailabilityCheck;

      profileDeviceAvailabilityCheck = (async () => {
        try {
          const invoke = getTauriInvoke();
          const [outputDevices, inputDevices] = await Promise.all([
            invoke('get_audio_devices', { deviceType: 'output' }),
            invoke('get_audio_devices', { deviceType: 'input' })
          ]);
          availableAudioDevices = {
            output: outputDevices.map(device => device.hardware_id),
            input: inputDevices.map(device => device.hardware_id)
          };
          profileDeviceAvailabilityFailureLogged = false;
          return true;
        } catch (_) {
          if (!profileDeviceAvailabilityFailureLogged) {
            if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('WARN', 'audio.devices.enumeration_failed');
            profileDeviceAvailabilityFailureLogged = true;
          }
          // A transient enumeration error is not proof that every endpoint disappeared.
          // Preserve the last successful snapshot instead of hiding existing warnings.
          return false;
        } finally {
          profileDeviceAvailabilityCheck = null;
          if (appConfiguration) renderAudioProfiles();
        }
      })();

      return profileDeviceAvailabilityCheck;
    }

    // Poll while the application is running, including when its window is hidden to tray.
    // The in-flight guard prevents overlapping WASAPI enumerations if Windows is slow.
    function startProfileDeviceAvailabilityMonitoring() {
      if (profileDeviceAvailabilityTimer !== null) return;
      profileDeviceAvailabilityTimer = setInterval(() => {
        if (appConfiguration) void refreshProfileDeviceAvailability();
      }, PROFILE_DEVICE_AVAILABILITY_POLL_INTERVAL_MS);
    }

    // Audio device discovery, refresh and default-device selection.
    async function loadAudioDirection(deviceType) {
      const invoke = getTauriInvoke();
      const select = document.getElementById(deviceType + 'DeviceSelect');
      const current = document.getElementById(deviceType + 'Current');
      const devices = await measurePerformance('audio.list-devices.' + deviceType, () =>
        invoke('get_audio_devices', { deviceType }));
      const defaultDevice = await measurePerformance('audio.get-default.' + deviceType, () =>
        invoke('get_default_audio_device', { deviceType }));
      select.replaceChildren();
      for (const device of devices) select.appendChild(new Option(device.name, device.hardware_id));
      if (!devices.length) select.appendChild(new Option(currentTranslations().noActiveDevices, ''));
      else if (devices.some(device => device.hardware_id === defaultDevice.hardware_id)) select.value = defaultDevice.hardware_id;
      if (current) current.textContent = currentTranslations().currentDefault.replace('{name}', defaultDevice.name);
      return devices;
    }

    async function refreshAudioDevices() {
      const button = document.getElementById('refreshProfileDevices');
      if (button) { button.disabled = true; const label = button.querySelector('.button-label'); if (label) label.textContent = currentTranslations().refreshing; }
      try {
        const [outputDevices, inputDevices] = await Promise.all([loadAudioDirection('output'), loadAudioDirection('input')]);
        availableAudioDevices = {
          output: outputDevices.map(device => device.hardware_id),
          input: inputDevices.map(device => device.hardware_id)
        };
        if (appConfiguration) renderAudioProfiles();
      } catch (error) {
        if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.audio_refresh_failed');
        // Keep the last known availability snapshot on transient errors.
        if (appConfiguration) renderAudioProfiles();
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
        await measurePerformance('audio.set-default.' + deviceType, () =>
          invoke('set_default_audio_device', { deviceType, deviceId }));
        await loadAudioDirection(deviceType);
        if (appConfiguration?.active_profile) {
          const [output, input] = await Promise.all([
            measurePerformance('audio.get-default.output', () =>
              invoke('get_default_audio_device', { deviceType: 'output' })),
            measurePerformance('audio.get-default.input', () =>
              invoke('get_default_audio_device', { deviceType: 'input' }))
          ]);
          const active = appConfiguration.configurations.find(profile => profile.name === appConfiguration.active_profile);
          if (!active || active.output_device !== output.hardware_id || active.input_device !== input.hardware_id) {
            appConfiguration.active_profile = null;
            await persistConfiguration();
            renderAudioProfiles();
          }
        }
        await refreshProfileDeviceAvailability();
        showAudioStatus(currentTranslations().defaultDeviceUpdated.replace('{direction}', deviceType === 'output' ? (document.documentElement.lang === 'fr' ? 'de sortie' : 'output') : (document.documentElement.lang === 'fr' ? 'd’entrée' : 'input')));
      } catch (error) {
        showAudioStatus(String(error), true);
      }
    }
