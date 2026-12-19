    // Startup preferences and persisted application configuration.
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

    function resolveStartupLanguage(configuredLanguage, locale) {
      if (translations[configuredLanguage]) return configuredLanguage;

      const normalizedLocale = String(locale || 'en').toLowerCase();
      const supportedLanguage = ['fr', 'es', 'de', 'it']
        .find(language => normalizedLocale.startsWith(language));
      return supportedLanguage || 'en';
    }

    async function loadAppConfiguration() {
      const profilesContainer = document.getElementById('audioProfiles');
      try {
        appConfiguration = await getTauriInvoke()('load_configuration');
        appConfiguration.configurations ||= [];
        appConfiguration.profile_groups ||= [];
        appConfiguration.profile_group_collapsed ||= {};
        appConfiguration.shortcuts ||= {show_window:'CTRL+ALT+S',next_profile:'CTRL+ALT+N',previous_profile:'CTRL+ALT+P'};
        appConfiguration.active_profile ??= null;

        // The persisted configuration is the source of truth. localStorage is only
        // kept as a compatibility mirror and must never override the saved choice.
        const configuredLanguage = appConfiguration.language;
        const hasLanguageInitializationMarker = localStorage.getItem('soundswap_language') !== null;
        const needsInitialLanguage = !hasLanguageInitializationMarker && configuredLanguage === 'en';
        if (!translations[configuredLanguage] || needsInitialLanguage) {
          const locale = navigator.languages?.[0] || navigator.language || 'en';
          appConfiguration.language = resolveStartupLanguage(
            translations[configuredLanguage] ? '' : configuredLanguage,
            locale
          );
          if (appConfiguration.language !== configuredLanguage) await persistConfiguration();
        }
        if (!appConfiguration.theme || appConfiguration.theme === 'system') {
          appConfiguration.theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
          await persistConfiguration();
        }

        // One-time migration from the old WebView-only custom theme storage.
        if (migrateLegacyCustomTheme()) {
          try {
            await persistConfiguration();
            localStorage.removeItem('soundswap_custom_theme');
          } catch (error) {
            // Keep the legacy value available as a fallback and allow startup to continue.
            appConfiguration.custom_theme_colors = null;
            showAudioStatus(String(error), true);
          }
        }

        localStorage.setItem('soundswap_language', appConfiguration.language);
        applyLanguage(appConfiguration.language);
        applyTheme(appConfiguration.theme);
        await refreshProfileDeviceAvailability();
        startProfileDeviceAvailabilityMonitoring();
        document.getElementById('notifyProfileChange').checked = appConfiguration.notify_on_profile_change !== false;
        document.getElementById('checkForUpdates').checked = appConfiguration.check_for_updates !== false;
        renderAudioProfiles();
        renderShortcutSettings();
        await loadProfileBackups();
        void loadDiagnosticLog();

        try {
          const startup = await getTauriInvoke()('get_start_with_windows');
          appConfiguration.start_with_windows = startup;
          document.getElementById('startWithWindows').checked = startup;
        } catch (error) {
          showAudioStatus(String(error), true);
        }
        if (appConfiguration.check_for_updates !== false) checkForUpdates(true);
        startPeriodicUpdateChecks();
      } catch (error) {
        if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.configuration_load_failed');
        if (profilesContainer) {
          profilesContainer.textContent = currentTranslations().profileLoadFailed.replace('{error}', String(error));
        }
        showAudioStatus(currentTranslations().profileLoadFailed.replace('{error}', String(error)), true);
        // Keep backup recovery available even when the main configuration cannot be parsed.
        void loadProfileBackups();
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
        await loadProfileBackups();
      } catch (error) {
        appConfiguration.language = previousLanguage;
        localStorage.setItem('soundswap_language', previousLanguage);
        applyLanguage(previousLanguage);
        renderAudioProfiles();
        showAudioStatus(currentTranslations().languageSaveFailed.replace('{error}', String(error)), true);
      }
    }
