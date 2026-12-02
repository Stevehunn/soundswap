    // Language data
    const translations = window.SoundswapI18n;

    // Shared translation lookup used by every frontend module.
    function currentTranslations() {
      return translations[document.documentElement.lang] || translations.en;
    }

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

    // Opt-in local diagnostics. Enable in the WebView console with:
    // localStorage.setItem('soundswap_perf', '1')
    function isPerformanceLoggingEnabled() {
      try { return localStorage.getItem('soundswap_perf') === '1'; }
      catch (_) { return false; }
    }

    async function measurePerformance(label, operation) {
      if (!isPerformanceLoggingEnabled()) return operation();
      const startedAt = performance.now();
      try {
        return await operation();
      } finally {
        console.info('[SoundSwap performance] ' + label + ': ' + (performance.now() - startedAt).toFixed(1) + ' ms');
      }
    }

    function measurePerformanceSync(label, operation) {
      if (!isPerformanceLoggingEnabled()) return operation();
      const startedAt = performance.now();
      try {
        return operation();
      } finally {
        console.info('[SoundSwap performance] ' + label + ': ' + (performance.now() - startedAt).toFixed(1) + ' ms');
      }
    }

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

    async function persistConfiguration() {
      if (!appConfiguration) return;
      await getTauriInvoke()('save_configuration', { configuration: appConfiguration });
    }
