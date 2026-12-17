    // Import and export only audio profiles; application preferences stay local.
    const PROFILE_EXPORT_FORMAT = 'soundswap-profiles';
    const PROFILE_EXPORT_VERSION = 2;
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
        hotkey: null,
        group_id: typeof profile.group_id === 'string' ? profile.group_id : null
      };
    }

    function parseProfileImport(contents) {
      const data = JSON.parse(contents);
      if (!data || typeof data !== 'object' || Array.isArray(data) ||
          data.format !== PROFILE_EXPORT_FORMAT || ![1, PROFILE_EXPORT_VERSION].includes(data.version) ||
          !Array.isArray(data.profiles) || (data.version >= 2 && !Array.isArray(data.groups))) {
        throw new Error('Unsupported or invalid Soundswap profile file.');
      }
      if (data.profiles.length > MAX_IMPORTED_PROFILES || (data.groups?.length || 0) > 100) {
        throw new Error('The file contains too many profiles or groups.');
      }
      const groups = (data.groups || []).map((group, index) => {
        if (!group || typeof group !== 'object' || Array.isArray(group)
          || typeof group.id !== 'string' || !group.id.trim() || group.id.length > 100
          || typeof group.name !== 'string' || !group.name.trim() || group.name.trim().length > 40) {
          throw new Error('Group ' + (index + 1) + ' is invalid.');
        }
        return { id: group.id, name: group.name.trim() };
      });
      const ids = new Set();
      const names = new Set();
      for (const group of groups) {
        if (ids.has(group.id) || names.has(group.name.toLocaleLowerCase())) {
          throw new Error('Group identifiers and names must be unique.');
        }
        ids.add(group.id);
        names.add(group.name.toLocaleLowerCase());
      }
      const profiles = data.profiles.map(validateImportedProfile);
      for (const profile of profiles) {
        if (profile.group_id && !ids.has(profile.group_id)) profile.group_id = null;
      }
      return { profiles, groups };
    }

    function buildProfileExport(profiles, groups = []) {
      return {
        format: PROFILE_EXPORT_FORMAT,
        version: PROFILE_EXPORT_VERSION,
        groups: groups.map(group => ({ id: group.id, name: group.name })),
        profiles: profiles.map(profile => ({
          name: profile.name,
          emoji: profile.emoji || null,
          output_device: profile.output_device,
          input_device: profile.input_device,
          output_device_name: profile.output_device_name || null,
          input_device_name: profile.input_device_name || null,
          group_id: profile.group_id || null
        }))
      };
    }

    async function exportAudioProfiles() {
      try {
        const profiles = appConfiguration?.configurations || [];
        const contents = JSON.stringify(buildProfileExport(profiles, appConfiguration?.profile_groups || []), null, 2);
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
        const importedData = parseProfileImport(await file.text());
        const importedProfiles = importedData.profiles;
        const existingProfiles = appConfiguration?.configurations || [];
        const existingGroups = appConfiguration?.profile_groups || [];
        const mergedGroups = existingGroups.slice();
        const groupIdMap = new Map();
        for (const importedGroup of importedData.groups) {
          const matchingGroup = mergedGroups.find(group => group.name.toLocaleLowerCase() === importedGroup.name.toLocaleLowerCase());
          if (matchingGroup) {
            groupIdMap.set(importedGroup.id, matchingGroup.id);
          } else {
            const group = { id: createProfileGroupId(), name: importedGroup.name };
            mergedGroups.push(group);
            groupIdMap.set(importedGroup.id, group.id);
          }
        }
        const mergedProfiles = existingProfiles.slice();
        for (const imported of importedProfiles) {
          const profile = { ...imported };
          profile.name = createUniqueImportedProfileName(profile.name, mergedProfiles);
          profile.group_id = profile.group_id ? (groupIdMap.get(profile.group_id) || null) : null;
          mergedProfiles.push(profile);
        }

        appConfiguration.configurations = mergedProfiles;
        appConfiguration.profile_groups = mergedGroups;
        try {
          await persistConfiguration();
        } catch (error) {
          appConfiguration.configurations = existingProfiles;
          appConfiguration.profile_groups = existingGroups;
          throw error;
        }

        renderAudioProfiles();
        showAudioStatus(currentTranslations().profilesImported.replace('{count}', String(importedProfiles.length)));
      } catch (error) {
        if (typeof recordDiagnosticEvent === 'function') recordDiagnosticEvent('ERROR', 'frontend.profile_import_failed');
        showAudioStatus(currentTranslations().profilesImportInvalid.replace('{error}', String(error)), true);
      }
    }
