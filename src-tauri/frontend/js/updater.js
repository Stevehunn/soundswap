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
