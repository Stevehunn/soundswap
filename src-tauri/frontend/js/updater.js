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
