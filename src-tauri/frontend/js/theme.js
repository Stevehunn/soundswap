const defaultCustomTheme = { bg:'#0B1620', card:'#12263A', text:'#E6F1FF', accent:'#4CC9F0', iconColor:'#FFFFFF' };
    function getCustomTheme() { try { return { ...defaultCustomTheme, ...(JSON.parse(localStorage.getItem('soundswap_custom_theme') || '{}')) }; } catch { return {...defaultCustomTheme}; } }
    function applyTheme(theme) {
      const custom=getCustomTheme();
      const colors=theme==='light'?{bg:'#EDF3F7',card:'#FFFFFF',text:'#172B3A',accent:'#159FC4'}:theme==='custom'?custom:defaultCustomTheme;
      document.body.dataset.theme=theme==='light'?'light':'dark';
      document.body.dataset.customTheme=theme==='custom'?'true':'false';
      const root=document.documentElement;
      root.style.setProperty('--app-bg',colors.bg);root.style.setProperty('--surface',colors.card);
      root.style.setProperty('--surface-raised',theme==='light'?'#F3F8FB':colors.card);
      root.style.setProperty('--surface-soft',theme==='light'?'#E8F0F5':'#0D1924');
      root.style.setProperty('--text',colors.text);root.style.setProperty('--accent',colors.accent);root.style.setProperty('--control-icon-color',theme==='light'?'#111827':theme==='custom'?colors.iconColor:'#FFFFFF');
      root.style.setProperty('--border',theme==='light'?'#C8D8E2':'#294254');
      root.style.colorScheme=theme==='light'?'light':'dark';
      const selector=document.getElementById('themeSelect');if(selector)selector.value=theme;updateThemeSelectIcon(theme);
      document.getElementById('customThemeAction')?.classList.toggle('hidden',theme!=='custom');
      localStorage.setItem('soundswap_theme',theme);
    }
    async function changeTheme(theme) {
      const previous=appConfiguration?.theme||'dark';applyTheme(theme);
      if(appConfiguration){appConfiguration.theme=theme;try{await persistConfiguration();}catch(error){appConfiguration.theme=previous;applyTheme(previous);showAudioStatus(String(error),true);}}
      if(theme==='custom')document.getElementById('customThemeAction')?.classList.remove('hidden');
    }

    // Custom theme color picker and preset controls.
    function setCustomThemePickerValues(colors) {
      for(const [key,id] of [['bg','bgColorPicker'],['card','cardColorPicker'],['text','textColorPicker'],['accent','accentColorPicker'],['iconColor','iconColorPicker']]){
        document.getElementById(id).value=colors[key];
        document.getElementById(id.replace('Picker','Text')).value=colors[key].toUpperCase();
      }
    }
    function openColorPicker() {
      setCustomThemePickerValues(getCustomTheme());
      document.getElementById('colorPicker').classList.remove('hidden');
    }
    function closeColorPicker(){document.getElementById('colorPicker').classList.add('hidden');}
    function syncColorText(id){document.getElementById(id.replace('Picker','Text')).value=document.getElementById(id).value.toUpperCase();}
    function syncColorPicker(textId,pickerId){const value=document.getElementById(textId).value.trim();if(/^#[0-9a-fA-F]{6}$/.test(value))document.getElementById(pickerId).value=value;else document.getElementById(textId).value=document.getElementById(pickerId).value.toUpperCase();}
    function selectThemePreset(accent){
      setCustomThemePickerValues({...defaultCustomTheme,accent});
      document.getElementById('colorPicker').classList.remove('hidden');
    }
    async function applyCustomTheme(){
      const colors={bg:document.getElementById('bgColorPicker').value,card:document.getElementById('cardColorPicker').value,text:document.getElementById('textColorPicker').value,accent:document.getElementById('accentColorPicker').value,iconColor:document.getElementById('iconColorPicker').value};
      const previousStoredTheme=localStorage.getItem('soundswap_custom_theme');
      const previousTheme=appConfiguration?.theme;
      try {
        localStorage.setItem('soundswap_custom_theme',JSON.stringify(colors));
        if(appConfiguration){appConfiguration.theme='custom';await persistConfiguration();}
        applyTheme('custom');
        closeColorPicker();
      } catch(error) {
        try {
          if(previousStoredTheme===null) localStorage.removeItem('soundswap_custom_theme');
          else localStorage.setItem('soundswap_custom_theme',previousStoredTheme);
        } catch (_) {
          // Keep the original persistence error visible; storage rollback is best-effort.
        }
        if(appConfiguration) appConfiguration.theme=previousTheme;
        showAudioStatus(String(error),true);
      }
    }
    function resetCustomTheme(){
      setCustomThemePickerValues(defaultCustomTheme);
    }

function updateThemeSelectIcon(theme) {
  const icon = document.getElementById('themeSelectIcon');
  if (!icon) return;
  const isLight = theme === 'light';
  icon.innerHTML = isLight
    ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>'
    : '<path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/>';
}
