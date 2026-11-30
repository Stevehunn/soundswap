const defaultCustomTheme = { bg:'#0B1620', card:'#12263A', text:'#E6F1FF', accent:'#4CC9F0' };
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
      root.style.setProperty('--text',colors.text);root.style.setProperty('--accent',colors.accent);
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
