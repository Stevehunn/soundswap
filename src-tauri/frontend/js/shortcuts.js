    function currentTranslations() { return translations[document.documentElement.lang] || translations.en; }
    function captureShortcut(event, input) {
      const key=event.key; if(['Control','Alt','Shift','Meta'].includes(key)) return;
      event.preventDefault(); if(key==='Escape'){input.value='';return;}
      const mods=[]; if(event.ctrlKey)mods.push('CTRL');if(event.altKey)mods.push('ALT');if(event.shiftKey)mods.push('SHIFT');if(event.metaKey)mods.push('SUPER');
      const names={' ':'SPACE','ArrowRight':'RIGHT','ArrowLeft':'LEFT','ArrowUp':'UP','ArrowDown':'DOWN','Escape':'ESC','Enter':'ENTER','Backspace':'BACKSPACE','Delete':'DELETE'};
      input.value=[...mods,names[key]||key.toUpperCase()].join('+');
    }
    function clearShortcut(inputId){const input=document.getElementById(inputId);if(input){input.value='';input.focus();}}
    async function saveGlobalShortcuts(){
      if(!appConfiguration)return;const previous=structuredClone(appConfiguration.shortcuts||{});
      appConfiguration.shortcuts={show_window:document.getElementById('showWindowShortcut').value.trim(),next_profile:document.getElementById('nextProfileShortcut').value.trim(),previous_profile:document.getElementById('previousProfileShortcut').value.trim()};
      try{await persistConfiguration();showAudioStatus(currentTranslations().shortcutSaved);}
      catch(error){appConfiguration.shortcuts=previous;renderShortcutSettings();showAudioStatus(currentTranslations().shortcutSaveFailed.replace('{error}',String(error)),true);}
    }
    function renderShortcutSettings(){const s=appConfiguration?.shortcuts||{};document.getElementById('showWindowShortcut').value=s.show_window||'';document.getElementById('nextProfileShortcut').value=s.next_profile||'';document.getElementById('previousProfileShortcut').value=s.previous_profile||'';}
    function chooseProfileEmoji(emoji){document.getElementById('profileEmoji').value=emoji;}

