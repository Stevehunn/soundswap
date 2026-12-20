// Check GitHub releases through the native Rust backend.
    let updateCheckInFlight = false;

    async function checkForUpdates(silent=false) {
      if (updateCheckInFlight) return;
      updateCheckInFlight = true;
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
          releaseLink.dataset.url=result.release_url;releaseLink.classList.remove('hidden');
          installButton.textContent=t.installUpdate;installButton.classList.remove('hidden');
          if(silent)dialog.classList.remove('hidden');
        }else if(!silent){message.textContent=t.updateCurrent.replace('{version}',result.current_version);}
        else dialog.classList.add('hidden');
      }catch(error){
        if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.update_check_failed');
        if(!silent)message.textContent=currentTranslations().updateCheckFailed.replace('{error}',String(error));
        else dialog.classList.add('hidden');
      }finally{
        updateCheckInFlight = false;
        if(button)button.disabled=false;
      }
    }

    // Repeat the silent check while the application remains open. The persisted
    // preference is reflected by the checkbox after configuration has loaded.
    const UPDATE_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
    let periodicUpdateCheckTimer = null;

    function startPeriodicUpdateChecks() {
      if (periodicUpdateCheckTimer !== null) return;

      periodicUpdateCheckTimer = setInterval(() => {
        const autoUpdateCheckbox = document.getElementById('checkForUpdates');
        if (autoUpdateCheckbox?.checked) checkForUpdates(true);
      }, UPDATE_CHECK_INTERVAL_MS);
    }

    // Open the validated GitHub release page in the user's default browser.
    async function openReleasePage() {
      const releaseLink = document.getElementById('updateReleaseLink');
      const releaseUrl = releaseLink?.dataset?.url;
      if (!releaseUrl) return;

      try {
        const url = new URL(releaseUrl);
        const isSoundswapReleasePage = url.protocol === 'https:'
          && url.hostname === 'github.com'
          && /^[/]Stevehunn[/]soundswap[/]releases(?:[/]|$)/i.test(url.pathname);
        if (!isSoundswapReleasePage) {
          throw new Error('The release URL is not an allowed Soundswap GitHub page.');
        }

        const openUrl = window.__TAURI__?.opener?.openUrl;
        if (typeof openUrl !== 'function') {
          throw new Error('The Tauri opener plugin is unavailable.');
        }
        await openUrl(url.href);
      } catch (error) {
        const message = document.getElementById('updateMessage');
        if (message) {
          message.textContent = currentTranslations().updateOpenFailed.replace('{error}', String(error));
        }
      }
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
