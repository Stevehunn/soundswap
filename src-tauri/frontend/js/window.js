    async function minimizeWindow() {
      try{await getTauriInvoke()('minimize_main_window');}catch(error){showAudioStatus(String(error),true);}
    }
    async function toggleMaximizeWindow() {
      try{await getTauriInvoke()('toggle_main_window_maximize');}catch(error){showAudioStatus(String(error),true);}
    }
    function startWindowDragging(event) {
      if (event.button !== 0 || event.target.closest("button, input, select, a, label, .titlebar-controls, .titlebar-window-controls, [role=button]")) return;
      try { getTauriInvoke()("start_window_dragging"); }
      catch (error) { showAudioStatus(String(error), true); }
    }
    function requestCloseChoice(){document.getElementById('closeDialog').classList.remove('hidden');}
    function cancelClose(){document.getElementById('closeDialog').classList.add('hidden');}
    async function hideToTray(){try{await getTauriInvoke()('hide_to_tray');cancelClose();}catch(error){showAudioStatus(String(error),true);}}
    async function quitApplication(){try{await getTauriInvoke()('quit_application');}catch(error){showAudioStatus(String(error),true);}}
    function showPage(page){
      document.getElementById('profilesPage').classList.toggle('hidden',page!=='profiles');
      document.getElementById('optionsPage').classList.toggle('hidden',page!=='options');
      const optionsButton=document.getElementById('optionsButton');if(optionsButton)optionsButton.classList.toggle('selected',page==='options');
      if(page==='options' && typeof loadProfileBackups==='function') void loadProfileBackups();
    }
    async function saveOption(key,value){
      const previous=appConfiguration[key];appConfiguration[key]=value;
      try{await persistConfiguration();}
      catch(error){appConfiguration[key]=previous;const id=key==='check_for_updates'?'checkForUpdates':'notifyProfileChange';document.getElementById(id).checked=!!previous;showAudioStatus(String(error),true);}
    }

