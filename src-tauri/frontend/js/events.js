    // Register native events before loading UI state. A listener failure is reported
    // but must never block configuration, profiles, or the footer version from loading.
    async function registerNativeEventListeners() {
      const eventApi = window.__TAURI__?.event;
      if (eventApi?.listen) {
        const register = async (eventName, handler) => {
          try {
            await eventApi.listen(eventName, handler);
            return true;
          } catch (error) {
            showAudioStatus('Event listener ' + eventName + ': ' + String(error), true);
            return false;
          }
        };
        // Register the close handler first, then tell Rust it is safe to intercept
        // native close requests. If registration fails, the native X still closes.
        const closeListenerReady = await register('soundswap://close-requested', requestCloseChoice);
        if (closeListenerReady) {
          try {
            await getTauriInvoke()('set_close_listener_ready');
          } catch (error) {
            showAudioStatus('Close handler setup: ' + String(error), true);
          }
        }
        await Promise.all([
          register('soundswap://audio-devices-changed', () => refreshAudioDevices()),
          register('soundswap://shortcut-error', event => showAudioStatus(String(event.payload), true)),
          register('soundswap://profile-activated', async event => {
            const profileName = String(event.payload);

            // Update the visible active marker immediately, including when activation
            // came from a global shortcut while the window was hidden.
            if (appConfiguration) {
              appConfiguration.active_profile = profileName;
              renderAudioProfiles();
              showProfileToast(profileName);
            }

            // Then reconcile the UI with the persisted native configuration.
            try {
              const latest = await getTauriInvoke()('load_configuration');
              appConfiguration = {...appConfiguration, ...latest};
              renderAudioProfiles();
            } catch (error) {
              showAudioStatus(String(error), true);
            }
          })
        ]);
      }
      await Promise.all([
        measurePerformance('startup.version', loadAppVersion),
        measurePerformance('startup.configuration-and-profiles', loadAppConfiguration)
      ]);
    }
    registerNativeEventListeners().catch(error => {
      const container = document.getElementById('audioProfiles');
      if (container) container.textContent = String(error);
      showAudioStatus(String(error), true);
    });
  