    // Import and export only audio profiles; application preferences stay local.
    const PROFILE_EXPORT_FORMAT = 'soundswap-profiles';
    const PROFILE_EXPORT_VERSION = 1;
    const MAX_PROFILE_IMPORT_SIZE = 2 * 1024 * 1024;
    const MAX_IMPORTED_PROFILES = 500;

    function createUniqueImportedProfileName(originalName, profiles) {
      const baseName = String(originalName || '').trim();
      const names = new Set(profiles.map(profile => String(profile.name || '').trim().toLowerCase()));
      if (!names.has(baseName.toLowerCase())) return baseName;

      let number = 2;
      while (true) {
        const suffix = ' (' + number + ')';
        const candidate = baseName.slice(0, Math.max(0, 60 - suffix.length)).trimEnd() + suffix;
        if (!names.has(candidate.toLowerCase())) return candidate;
        number += 1;
      }
    }

    function validateImportedProfile(profile, index) {
      if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
        throw new Error('Profile ' + (index + 1) + ' is not a valid object.');
      }
      const name = typeof profile.name === 'string' ? profile.name.trim() : '';
      const outputDevice = typeof profile.output_device === 'string' ? profile.output_device : '';
      const inputDevice = typeof profile.input_device === 'string' ? profile.input_device : '';
      if (!name || name.length > 60) {
        throw new Error('Profile ' + (index + 1) + ' has an invalid name.');
      }
      if (!outputDevice.trim() || !inputDevice.trim()) {
        throw new Error('Profile "' + name + '" must contain both audio device identifiers.');
      }
      if (profile.emoji != null && (typeof profile.emoji !== 'string' || profile.emoji.length > 8)) {
        throw new Error('Profile "' + name + '" has an invalid emoji.');
      }
      for (const field of ['output_device_name', 'input_device_name']) {
        if (profile[field] != null && typeof profile[field] !== 'string') {
          throw new Error('Profile "' + name + '" has invalid device details.');
        }
      }
      return {
        name,
        emoji: profile.emoji || null,
        output_device: outputDevice,
        input_device: inputDevice,
        output_device_name: profile.output_device_name || null,
        input_device_name: profile.input_device_name || null,
        // Profile shortcuts are deliberately not imported to avoid global conflicts.
        hotkey: null
      };
    }

    function parseProfileImport(contents) {
      const data = JSON.parse(contents);
      if (!data || typeof data !== 'object' || Array.isArray(data) ||
          data.format !== PROFILE_EXPORT_FORMAT || data.version !== PROFILE_EXPORT_VERSION ||
          !Array.isArray(data.profiles)) {
        throw new Error('Unsupported or invalid Soundswap profile file.');
      }
      if (data.profiles.length > MAX_IMPORTED_PROFILES) {
        throw new Error('The file contains too many profiles.');
      }
      return data.profiles.map(validateImportedProfile);
    }

    function buildProfileExport(profiles) {
      return {
        format: PROFILE_EXPORT_FORMAT,
        version: PROFILE_EXPORT_VERSION,
        profiles: profiles.map(profile => ({
          name: profile.name,
          emoji: profile.emoji || null,
          output_device: profile.output_device,
          input_device: profile.input_device,
          output_device_name: profile.output_device_name || null,
          input_device_name: profile.input_device_name || null
        }))
      };
    }

    async function exportAudioProfiles() {
      try {
        const profiles = appConfiguration?.configurations || [];
        const contents = JSON.stringify(buildProfileExport(profiles), null, 2);
        const blob = new Blob([contents], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const date = new Date().toISOString().slice(0, 10);
        link.href = url;
        link.download = 'Soundswap-profiles-' + date + '.json';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showAudioStatus(currentTranslations().profilesExported);
      } catch (error) {
        if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.profile_export_failed');
        showAudioStatus(currentTranslations().profilesExportFailed.replace('{error}', String(error)), true);
      }
    }

    async function importAudioProfiles(input) {
      const file = input?.files?.[0];
      if (!file) return;
      input.value = '';
      if (file.size > MAX_PROFILE_IMPORT_SIZE) {
        showAudioStatus(currentTranslations().profilesImportInvalid.replace('{error}', 'File is larger than 2 MB.'), true);
        return;
      }

      try {
        const importedProfiles = parseProfileImport(await file.text());
        const existingProfiles = appConfiguration?.configurations || [];
        const mergedProfiles = existingProfiles.slice();
        for (const imported of importedProfiles) {
          const profile = { ...imported };
          profile.name = createUniqueImportedProfileName(profile.name, mergedProfiles);
          mergedProfiles.push(profile);
        }

        appConfiguration.configurations = mergedProfiles;
        try {
          await persistConfiguration();
        } catch (error) {
          appConfiguration.configurations = existingProfiles;
          throw error;
        }

        renderAudioProfiles();
        showAudioStatus(currentTranslations().profilesImported.replace('{count}', String(importedProfiles.length)));
      } catch (error) {
        if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.profile_import_failed');
        showAudioStatus(currentTranslations().profilesImportInvalid.replace('{error}', String(error)), true);
      }
    }
