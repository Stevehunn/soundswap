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
      const selector=document.getElementById('themeSelect');if(selector)selector.value=theme;
      document.getElementById('customThemeAction')?.classList.toggle('hidden',theme!=='custom');
      localStorage.setItem('soundswap_theme',theme);
    }
    async function changeTheme(theme) {
      const previous=appConfiguration?.theme||'dark';applyTheme(theme);
      if(appConfiguration){appConfiguration.theme=theme;try{await persistConfiguration();}catch(error){appConfiguration.theme=previous;applyTheme(previous);showAudioStatus(String(error),true);}}
      if(theme==='custom')document.getElementById('customThemeAction')?.classList.remove('hidden');
    }

    // Custom theme color picker and preset controls.
    function openColorPicker() {
      const colors=getCustomTheme();
      for(const [key,id] of [['bg','bgColorPicker'],['card','cardColorPicker'],['text','textColorPicker'],['accent','accentColorPicker'],['iconColor','iconColorPicker']]){
        document.getElementById(id).value=colors[key];document.getElementById(id.replace('Picker','Text')).value=colors[key].toUpperCase();
      }
      document.getElementById('colorPicker').classList.remove('hidden');
    }
    function closeColorPicker(){document.getElementById('colorPicker').classList.add('hidden');}
    function syncColorText(id){document.getElementById(id.replace('Picker','Text')).value=document.getElementById(id).value.toUpperCase();}
    function syncColorPicker(textId,pickerId){const value=document.getElementById(textId).value.trim();if(/^#[0-9a-fA-F]{6}$/.test(value))document.getElementById(pickerId).value=value;else document.getElementById(textId).value=document.getElementById(pickerId).value.toUpperCase();}
    function selectThemePreset(accent){const colors={...defaultCustomTheme,accent};localStorage.setItem('soundswap_custom_theme',JSON.stringify(colors));openColorPicker();}
    async function applyCustomTheme(){
      const colors={bg:document.getElementById('bgColorPicker').value,card:document.getElementById('cardColorPicker').value,text:document.getElementById('textColorPicker').value,accent:document.getElementById('accentColorPicker').value,iconColor:document.getElementById('iconColorPicker').value};
      localStorage.setItem('soundswap_custom_theme',JSON.stringify(colors));
      if(appConfiguration){appConfiguration.theme='custom';await persistConfiguration();}
      applyTheme('custom');closeColorPicker();
    }
    function resetCustomTheme(){localStorage.setItem('soundswap_custom_theme',JSON.stringify(defaultCustomTheme));openColorPicker();}
