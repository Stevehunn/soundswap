//! Configuration management for SoundSwap.
//! Persists user settings to a JSON file in the user's application data directory.

use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

static TEMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);
static PROFILE_BACKUP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub const MAX_PROFILE_BACKUPS: usize = 10;
const PROFILE_BACKUP_DIRECTORY: &str = "profile_backups";
const PROFILE_BACKUP_FORMAT: &str = "soundswap-profile-backup";
const PROFILE_BACKUP_VERSION: u32 = 2;

struct TemporaryConfigFile {
    path: PathBuf,
}

impl Drop for TemporaryConfigFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

fn create_temporary_config_file(directory: &Path) -> std::io::Result<(TemporaryConfigFile, File)> {
    for _ in 0..100 {
        let counter = TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = directory.join(format!(
            ".{CONFIG_FILE_NAME}.{}.{}.tmp",
            std::process::id(),
            counter
        ));
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => return Ok((TemporaryConfigFile { path }, file)),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }

    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "Could not allocate a unique temporary configuration file.",
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Configuration {
    pub configurations: Vec<ConfigurationItem>,
    /// User-defined groups used to organize audio profiles.
    #[serde(default)]
    pub profile_groups: Vec<ProfileGroup>,
    /// Per-group collapsed state for the profile list; the special key `__ungrouped__` stores the ungrouped section.
    #[serde(default)]
    pub profile_group_collapsed: HashMap<String, bool>,
    /// Name of the profile currently applied to Windows audio defaults.
    #[serde(default)]
    pub active_profile: Option<String>,
    /// User-configurable global shortcuts.
    #[serde(default)]
    pub shortcuts: ShortcutSettings,
    #[serde(default = "default_theme")]
    pub theme: String,
    /// User-defined colors for the custom application theme.
    #[serde(default)]
    pub custom_theme_colors: Option<CustomThemeColors>,
    #[serde(default = "default_language")]
    pub language: String,
    pub check_for_updates: bool,
    pub notify_on_profile_change: bool,
    pub start_with_windows: bool,
    pub data_path: String,
}

fn default_theme() -> String {
    "system".to_string()
}
fn default_language() -> String {
    "en".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeColors {
    pub bg: String,
    pub card: String,
    pub text: String,
    pub accent: String,
    pub icon_color: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProfileGroup {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConfigurationItem {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub emoji: Option<String>,
    pub output_device: String,
    pub input_device: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_device_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_device_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hotkey: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
}

/// Global shortcuts use the accelerator syntax accepted by Tauri, for example
/// "CTRL+ALT+S". Profile shortcuts are stored on each ConfigurationItem.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ShortcutSettings {
    pub show_window: String,
    pub next_profile: String,
    pub previous_profile: String,
}

impl Default for ShortcutSettings {
    fn default() -> Self {
        Self {
            show_window: "CTRL+ALT+S".to_string(),
            next_profile: "CTRL+ALT+N".to_string(),
            previous_profile: "CTRL+ALT+P".to_string(),
        }
    }
}

pub const CONFIG_FILE_NAME: &str = "soundswap_config.json";

impl Default for Configuration {
    fn default() -> Self {
        Self {
            configurations: Vec::new(),
            profile_groups: Vec::new(),
            profile_group_collapsed: HashMap::new(),
            active_profile: None,
            shortcuts: ShortcutSettings::default(),
            theme: default_theme(),
            custom_theme_colors: None,
            language: default_language(),
            check_for_updates: true,
            notify_on_profile_change: true,
            start_with_windows: true,
            data_path: String::new(),
        }
    }
}

impl Configuration {
    /// Save this configuration in the supplied directory.
    pub fn save(&self, data_path: &str) -> std::io::Result<()> {
        save_config_to_path(self, data_path)
    }
}

fn config_file_path(data_path: &str) -> PathBuf {
    Path::new(data_path).join(CONFIG_FILE_NAME)
}

/// Errors encountered while loading an existing configuration file.
#[derive(Debug)]
pub enum ConfigLoadError {
    Read(std::io::Error),
    InvalidEncoding(std::io::Error),
    InvalidJson(serde_json::Error),
}

impl std::fmt::Display for ConfigLoadError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Read(error) => {
                write!(formatter, "Could not read the configuration file: {error}")
            }
            Self::InvalidEncoding(error) => {
                write!(
                    formatter,
                    "The configuration file is not valid UTF-8: {error}"
                )
            }
            Self::InvalidJson(error) => {
                write!(
                    formatter,
                    "The configuration file contains invalid JSON: {error}"
                )
            }
        }
    }
}

/// Load configuration without silently replacing an unreadable or malformed file.
/// A genuinely missing file is a first-run state and therefore returns defaults.
pub fn load_config_checked(data_path: &str) -> Result<Configuration, ConfigLoadError> {
    let contents = match fs::read_to_string(config_file_path(data_path)) {
        Ok(contents) => contents,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Configuration {
                data_path: data_path.to_string(),
                ..Configuration::default()
            });
        }
        Err(error) if error.kind() == std::io::ErrorKind::InvalidData => {
            return Err(ConfigLoadError::InvalidEncoding(error));
        }
        Err(error) => return Err(ConfigLoadError::Read(error)),
    };

    let mut config =
        serde_json::from_str::<Configuration>(&contents).map_err(ConfigLoadError::InvalidJson)?;
    if config.data_path.is_empty() {
        config.data_path = data_path.to_string();
    }
    Ok(config)
}

/// Preserve the original malformed configuration before an explicit backup recovery.
pub fn preserve_invalid_config(data_path: &str) -> std::io::Result<PathBuf> {
    let source = config_file_path(data_path);
    let contents = fs::read(&source)?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();

    for _ in 0..100 {
        let counter = TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
        let destination = Path::new(data_path).join(format!(
            "{CONFIG_FILE_NAME}.corrupt-{timestamp}-{counter}.json"
        ));
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&destination)
        {
            Ok(mut file) => {
                if let Err(error) = file.write_all(&contents).and_then(|_| file.sync_all()) {
                    let _ = fs::remove_file(&destination);
                    return Err(error);
                }
                return Ok(destination);
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }

    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "Could not allocate a unique preserved configuration file.",
    ))
}

/// Compatibility loader for read-only startup surfaces. Write paths must use
/// the checked loader so malformed files cannot be overwritten by defaults.
pub fn load_config(data_path: &str) -> Configuration {
    load_config_checked(data_path).unwrap_or_else(|_| Configuration {
        data_path: data_path.to_string(),
        ..Configuration::default()
    })
}

/// Save configuration as JSON. Returns false if the directory or file cannot be written.
pub fn save_config(config: &Configuration, data_path: &str) -> bool {
    save_config_to_path(config, data_path).is_ok()
}

/// Save configuration through a same-directory temporary file and atomic replacement.
pub fn save_config_to_path(config: &Configuration, data_path: &str) -> std::io::Result<()> {
    fs::create_dir_all(data_path)?;
    let contents = serde_json::to_vec_pretty(config).map_err(std::io::Error::other)?;
    let (temporary, mut file) = create_temporary_config_file(Path::new(data_path))?;

    file.write_all(&contents)?;
    file.sync_all()?;
    drop(file);

    // Keep the temporary file on the same volume as the destination.
    // Rename atomically replaces an existing file on the supported desktop platforms.
    fs::rename(&temporary.path, config_file_path(data_path))?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ProfileBackupDocument {
    format: String,
    version: u32,
    created_at: u64,
    profiles: Vec<ConfigurationItem>,
    #[serde(default)]
    groups: Vec<ProfileGroup>,
}

#[derive(Debug, Clone)]
pub struct ProfileBackupData {
    pub profiles: Vec<ConfigurationItem>,
    pub groups: Vec<ProfileGroup>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileBackupInfo {
    pub id: String,
    pub created_at: u64,
    pub profile_count: usize,
}

fn profile_backup_directory(data_path: &str) -> PathBuf {
    Path::new(data_path).join(PROFILE_BACKUP_DIRECTORY)
}

/// Create an atomic profile-only backup, then prune older backups beyond the retention limit.
pub fn create_profile_backup(
    profiles: &[ConfigurationItem],
    data_path: &str,
) -> std::io::Result<ProfileBackupInfo> {
    create_profile_backup_with_groups(profiles, &[], data_path)
}

/// Create an atomic backup containing both profiles and their group definitions.
pub fn create_profile_backup_with_groups(
    profiles: &[ConfigurationItem],
    groups: &[ProfileGroup],
    data_path: &str,
) -> std::io::Result<ProfileBackupInfo> {
    let directory = profile_backup_directory(data_path);
    fs::create_dir_all(&directory)?;
    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let counter = PROFILE_BACKUP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let id = format!("{created_at}-{counter:020}");
    let destination = directory.join(format!("{id}.json"));
    let temporary_path = directory.join(format!(".{id}.tmp"));
    let document = ProfileBackupDocument {
        format: PROFILE_BACKUP_FORMAT.to_string(),
        version: PROFILE_BACKUP_VERSION,
        created_at,
        profiles: profiles.to_vec(),
        groups: groups.to_vec(),
    };
    let contents = serde_json::to_vec_pretty(&document).map_err(std::io::Error::other)?;
    let temporary = TemporaryConfigFile {
        path: temporary_path,
    };
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary.path)?;
    file.write_all(&contents)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&temporary.path, &destination)?;

    let info = ProfileBackupInfo {
        id,
        created_at,
        profile_count: profiles.len(),
    };
    prune_profile_backups(&directory)?;
    Ok(info)
}

fn prune_profile_backups(directory: &Path) -> std::io::Result<()> {
    let mut paths = fs::read_dir(directory)?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension == "json")
        })
        .collect::<Vec<_>>();
    paths.sort();
    let excess = paths.len().saturating_sub(MAX_PROFILE_BACKUPS);
    for path in paths.into_iter().take(excess) {
        fs::remove_file(path)?;
    }
    Ok(())
}

/// List valid profile backups, newest first. Invalid or incomplete files are ignored.
pub fn list_profile_backups(data_path: &str) -> std::io::Result<Vec<ProfileBackupInfo>> {
    let directory = profile_backup_directory(data_path);
    if !directory.exists() {
        return Ok(Vec::new());
    }
    let mut backups = Vec::new();
    for entry in fs::read_dir(directory)? {
        let path = entry?.path();
        if path.extension().is_none_or(|extension| extension != "json") {
            continue;
        }
        let Ok(contents) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(document) = serde_json::from_str::<ProfileBackupDocument>(&contents) else {
            continue;
        };
        if document.format != PROFILE_BACKUP_FORMAT
            || !(1..=PROFILE_BACKUP_VERSION).contains(&document.version)
        {
            continue;
        }
        let Some(id) = path.file_stem().and_then(|value| value.to_str()) else {
            continue;
        };
        if !is_valid_profile_backup_id(id) {
            continue;
        }
        backups.push(ProfileBackupInfo {
            id: id.to_string(),
            created_at: document.created_at,
            profile_count: document.profiles.len(),
        });
    }
    backups.sort_by(|left, right| {
        right
            .created_at
            .cmp(&left.created_at)
            .then_with(|| right.id.cmp(&left.id))
    });
    Ok(backups)
}

/// Read and validate a profile backup without modifying the current configuration.
pub fn load_profile_backup(
    data_path: &str,
    backup_id: &str,
) -> std::io::Result<Vec<ConfigurationItem>> {
    Ok(load_profile_backup_data(data_path, backup_id)?.profiles)
}

/// Read profiles and groups from a backup. Version 1 backups remain supported.
pub fn load_profile_backup_data(
    data_path: &str,
    backup_id: &str,
) -> std::io::Result<ProfileBackupData> {
    if !is_valid_profile_backup_id(backup_id) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Invalid profile backup identifier.",
        ));
    }
    let path = profile_backup_directory(data_path).join(format!("{backup_id}.json"));
    let contents = fs::read_to_string(path)?;
    let document: ProfileBackupDocument =
        serde_json::from_str(&contents).map_err(std::io::Error::other)?;
    if document.format != PROFILE_BACKUP_FORMAT
        || !(1..=PROFILE_BACKUP_VERSION).contains(&document.version)
    {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "Unsupported or invalid profile backup.",
        ));
    }
    Ok(ProfileBackupData {
        profiles: document.profiles,
        groups: document.groups,
    })
}

fn is_valid_profile_backup_id(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit() || byte == b'-')
}

/// Backwards-compatible helper; errors are intentionally ignored by this legacy void API.
pub fn save_config_with_path(config: &Configuration, data_path: &str) {
    let _ = save_config(config, data_path);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temporary_directory(label: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after UNIX epoch")
            .as_nanos();
        std::env::temp_dir().join(format!("soundswap-{label}-{}-{nonce}", std::process::id()))
    }

    #[test]
    fn test_default_config() {
        let config = Configuration::default();
        assert_eq!(config.theme, "system");
        assert!(config.custom_theme_colors.is_none());
        assert_eq!(config.shortcuts.show_window, "CTRL+ALT+S");
        assert_eq!(config.shortcuts.next_profile, "CTRL+ALT+N");
        assert_eq!(config.shortcuts.previous_profile, "CTRL+ALT+P");
        assert!(config.active_profile.is_none());
        assert_eq!(config.language, "en");
        assert!(config.check_for_updates);
        assert!(config.notify_on_profile_change);
        assert!(config.start_with_windows);
    }

    #[test]
    fn test_load_save_config() {
        let directory = temporary_directory("config-roundtrip");
        let path = directory.to_string_lossy().to_string();
        let config = Configuration {
            language: "fr".to_string(),
            ..Configuration::default()
        };

        config.save(&path).expect("configuration should save");
        let loaded = load_config(&path);

        assert_eq!(loaded.language, "fr");
        assert_eq!(loaded.data_path, path);
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn missing_file_returns_defaults_and_requested_data_path() {
        let directory = temporary_directory("config-missing");
        let path = directory.to_string_lossy().to_string();

        let loaded = load_config(&path);

        assert_eq!(loaded.language, "en");
        assert_eq!(loaded.theme, "system");
        assert!(loaded.configurations.is_empty());
        assert_eq!(loaded.data_path, path);
    }

    #[test]
    fn checked_loader_returns_defaults_only_when_configuration_is_missing() {
        let directory = temporary_directory("config-checked-missing");
        let path = directory.to_string_lossy().to_string();

        let loaded =
            load_config_checked(&path).expect("a missing config should be a first-run state");

        assert_eq!(loaded.language, "en");
        assert_eq!(loaded.data_path, path);
    }

    #[test]
    fn checked_loader_rejects_invalid_json_without_modifying_the_original_file() {
        let directory = temporary_directory("config-checked-invalid");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        let path = config_file_path(directory.to_str().unwrap());
        let original = b"{ invalid json";
        fs::write(&path, original).expect("invalid fixture should be written");

        assert!(matches!(
            load_config_checked(directory.to_str().unwrap()),
            Err(ConfigLoadError::InvalidJson(_))
        ));
        assert_eq!(
            fs::read(&path).expect("original file should remain readable"),
            original
        );

        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn preserve_invalid_config_copies_the_original_without_changing_it() {
        let directory = temporary_directory("config-preserve-invalid");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        let source = config_file_path(directory.to_str().unwrap());
        let original = b"{ invalid json";
        fs::write(&source, original).expect("invalid fixture should be written");

        let preserved = preserve_invalid_config(directory.to_str().unwrap())
            .expect("invalid config should be preserved");

        assert_eq!(
            fs::read(&source).expect("source should remain readable"),
            original
        );
        assert_eq!(
            fs::read(&preserved).expect("preserved copy should be readable"),
            original
        );
        assert!(preserved
            .file_name()
            .unwrap()
            .to_string_lossy()
            .contains(".corrupt-"));

        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn invalid_json_falls_back_to_defaults() {
        let directory = temporary_directory("config-invalid");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        fs::write(
            config_file_path(directory.to_str().unwrap()),
            "{ invalid json",
        )
        .expect("invalid fixture should be written");

        let loaded = load_config(directory.to_str().unwrap());

        assert_eq!(loaded.language, "en");
        assert_eq!(loaded.theme, "system");
        assert!(loaded.configurations.is_empty());
        assert!(loaded.active_profile.is_none());
        assert_eq!(loaded.data_path, directory.to_string_lossy());
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn legacy_configuration_without_new_fields_uses_compatible_defaults() {
        let directory = temporary_directory("config-legacy");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        fs::write(
            config_file_path(directory.to_str().unwrap()),
            r#"{"configurations":[]}"#,
        )
        .expect("legacy fixture should be written");

        let loaded = load_config(directory.to_str().unwrap());

        assert_eq!(loaded.shortcuts.show_window, "CTRL+ALT+S");
        assert_eq!(loaded.shortcuts.next_profile, "CTRL+ALT+N");
        assert_eq!(loaded.shortcuts.previous_profile, "CTRL+ALT+P");
        assert_eq!(loaded.language, "en");
        assert_eq!(loaded.theme, "system");
        assert!(loaded.profile_groups.is_empty());
        assert!(loaded.profile_group_collapsed.is_empty());
        assert!(loaded.active_profile.is_none());
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn collapsed_profile_group_state_survives_configuration_roundtrip() {
        let directory = temporary_directory("config-collapsed-groups");
        let path = directory.to_string_lossy().to_string();
        let config = Configuration {
            profile_group_collapsed: HashMap::from([
                ("work-group".to_string(), true),
                ("__ungrouped__".to_string(), false),
            ]),
            ..Configuration::default()
        };

        save_config_to_path(&config, &path).expect("configuration should save");
        let loaded = load_config(&path);

        assert_eq!(
            loaded.profile_group_collapsed,
            config.profile_group_collapsed
        );
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn restores_requested_data_path_when_saved_path_is_empty() {
        let directory = temporary_directory("config-empty-data-path");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        fs::write(
            config_file_path(directory.to_str().unwrap()),
            r#"{"data_path":"","configurations":[]}"#,
        )
        .expect("legacy fixture should be written");

        let loaded = load_config(directory.to_str().unwrap());

        assert_eq!(loaded.data_path, directory.to_string_lossy());
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn profile_and_active_selection_survive_serialization_roundtrip() {
        let directory = temporary_directory("config-profile");
        let path = directory.to_string_lossy().to_string();
        let config = Configuration {
            configurations: vec![ConfigurationItem {
                name: "Gaming".to_string(),
                emoji: Some("🎮".to_string()),
                output_device: "output-id".to_string(),
                input_device: "input-id".to_string(),
                output_device_name: Some("Speakers".to_string()),
                input_device_name: Some("Microphone".to_string()),
                hotkey: Some("CTRL+ALT+1".to_string()),
                group_id: None,
            }],
            active_profile: Some("Gaming".to_string()),
            shortcuts: ShortcutSettings {
                show_window: "CTRL+SHIFT+S".to_string(),
                next_profile: "CTRL+SHIFT+N".to_string(),
                previous_profile: "CTRL+SHIFT+P".to_string(),
            },
            ..Configuration::default()
        };

        save_config_to_path(&config, &path).expect("configuration should save");
        let loaded = load_config(&path);

        assert_eq!(loaded.active_profile.as_deref(), Some("Gaming"));
        assert_eq!(loaded.configurations.len(), 1);
        let profile = &loaded.configurations[0];
        assert_eq!(profile.name, "Gaming");
        assert_eq!(profile.emoji.as_deref(), Some("🎮"));
        assert_eq!(profile.output_device, "output-id");
        assert_eq!(profile.input_device, "input-id");
        assert_eq!(profile.output_device_name.as_deref(), Some("Speakers"));
        assert_eq!(profile.input_device_name.as_deref(), Some("Microphone"));
        assert_eq!(profile.hotkey.as_deref(), Some("CTRL+ALT+1"));
        assert_eq!(loaded.shortcuts.show_window, "CTRL+SHIFT+S");
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn save_creates_nested_directories_and_uses_expected_filename() {
        let directory = temporary_directory("config-nested").join("settings");
        let path = directory.to_string_lossy().to_string();

        save_config_to_path(&Configuration::default(), &path)
            .expect("save should create missing parent directories");

        assert!(config_file_path(&path).is_file());
        let serialized = fs::read_to_string(config_file_path(&path))
            .expect("saved configuration should be readable");
        assert!(serialized.contains("\"configurations\""));
        fs::remove_dir_all(directory.parent().unwrap())
            .expect("temporary directory should be removed");
    }

    #[test]
    fn application_preferences_survive_save_and_load_roundtrip() {
        let directory = temporary_directory("config-preferences");
        let path = directory.to_string_lossy().to_string();
        let config = Configuration {
            theme: "dark".to_string(),
            language: "fr".to_string(),
            check_for_updates: false,
            notify_on_profile_change: false,
            start_with_windows: false,
            ..Configuration::default()
        };

        save_config_to_path(&config, &path).expect("preferences should save");
        let loaded = load_config(&path);

        assert_eq!(loaded.theme, "dark");
        assert_eq!(loaded.language, "fr");
        assert!(!loaded.check_for_updates);
        assert!(!loaded.notify_on_profile_change);
        assert!(!loaded.start_with_windows);
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn partially_populated_preferences_keep_defaults_for_missing_fields() {
        let directory = temporary_directory("config-partial-preferences");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        fs::write(
            config_file_path(directory.to_str().unwrap()),
            r#"{"configurations":[],"theme":"dark","language":"de","notify_on_profile_change":false}"#,
        )
        .expect("partial configuration fixture should be written");

        let loaded = load_config(directory.to_str().unwrap());

        assert_eq!(loaded.theme, "dark");
        assert_eq!(loaded.language, "de");
        assert!(!loaded.notify_on_profile_change);
        assert!(loaded.check_for_updates);
        assert!(loaded.start_with_windows);
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn custom_theme_colors_survive_configuration_save_and_reload() {
        let directory = temporary_directory("config-custom-theme");
        let path = directory.to_string_lossy().to_string();
        let colors = CustomThemeColors {
            bg: "#101010".to_string(),
            card: "#202020".to_string(),
            text: "#E0E0E0".to_string(),
            accent: "#AABBCC".to_string(),
            icon_color: "#FFFFFF".to_string(),
        };
        let config = Configuration {
            theme: "custom".to_string(),
            custom_theme_colors: Some(colors.clone()),
            ..Configuration::default()
        };

        save_config_to_path(&config, &path).expect("custom theme should save");
        let loaded = load_config_checked(&path).expect("custom theme should reload");

        assert_eq!(loaded.theme, "custom");
        assert_eq!(loaded.custom_theme_colors, Some(colors));
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn legacy_configuration_without_custom_theme_colors_remains_loadable() {
        let directory = temporary_directory("config-legacy-custom-theme");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        fs::write(
            config_file_path(directory.to_str().unwrap()),
            r#"{"configurations":[],"theme":"custom"}"#,
        )
        .expect("legacy configuration should be written");

        let loaded = load_config_checked(directory.to_str().unwrap())
            .expect("legacy configuration should remain loadable");

        assert_eq!(loaded.theme, "custom");
        assert!(loaded.custom_theme_colors.is_none());
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn profile_create_update_and_delete_survive_save_and_load() {
        let directory = temporary_directory("profile-lifecycle");
        let path = directory.to_string_lossy().to_string();
        let mut config = Configuration {
            configurations: vec![
                ConfigurationItem {
                    name: "Gaming".to_string(),
                    emoji: Some("🎮".to_string()),
                    output_device: "gaming-output".to_string(),
                    input_device: "gaming-input".to_string(),
                    output_device_name: Some("Gaming speakers".to_string()),
                    input_device_name: Some("Gaming microphone".to_string()),
                    hotkey: Some("CTRL+ALT+1".to_string()),
                    group_id: None,
                },
                ConfigurationItem {
                    name: "Work".to_string(),
                    emoji: Some("💼".to_string()),
                    output_device: "work-output".to_string(),
                    input_device: "work-input".to_string(),
                    output_device_name: Some("Work speakers".to_string()),
                    input_device_name: Some("Work microphone".to_string()),
                    hotkey: None,
                    group_id: None,
                },
            ],
            ..Configuration::default()
        };

        save_config_to_path(&config, &path).expect("created profiles should save");
        let loaded = load_config(&path);
        assert_eq!(loaded.configurations.len(), 2);
        assert_eq!(loaded.configurations[0].name, "Gaming");
        assert_eq!(loaded.configurations[1].name, "Work");

        config = loaded;
        let gaming = &mut config.configurations[0];
        gaming.name = "Streaming".to_string();
        gaming.emoji = Some("📹".to_string());
        gaming.output_device = "stream-output".to_string();
        gaming.input_device = "stream-input".to_string();
        gaming.output_device_name = Some("Streaming speakers".to_string());
        gaming.input_device_name = Some("Streaming microphone".to_string());
        gaming.hotkey = Some("CTRL+ALT+3".to_string());

        save_config_to_path(&config, &path).expect("updated profile should save");
        let loaded = load_config(&path);
        let updated = &loaded.configurations[0];
        assert_eq!(updated.name, "Streaming");
        assert_eq!(updated.emoji.as_deref(), Some("📹"));
        assert_eq!(updated.output_device, "stream-output");
        assert_eq!(updated.input_device, "stream-input");
        assert_eq!(
            updated.output_device_name.as_deref(),
            Some("Streaming speakers")
        );
        assert_eq!(
            updated.input_device_name.as_deref(),
            Some("Streaming microphone")
        );
        assert_eq!(updated.hotkey.as_deref(), Some("CTRL+ALT+3"));

        config = loaded;
        config
            .configurations
            .retain(|profile| profile.name != "Work");
        save_config_to_path(&config, &path).expect("deleted profile state should save");

        let loaded = load_config(&path);
        assert_eq!(loaded.configurations.len(), 1);
        assert_eq!(loaded.configurations[0].name, "Streaming");
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }
    #[test]
    fn atomic_save_replaces_existing_configuration_without_leaving_temporary_files() {
        let directory = temporary_directory("config-atomic-replace");
        let path = directory.to_string_lossy().to_string();
        let original = Configuration {
            language: "fr".to_string(),
            ..Configuration::default()
        };
        save_config_to_path(&original, &path).expect("initial configuration should save");

        let replacement = Configuration {
            language: "de".to_string(),
            theme: "dark".to_string(),
            ..Configuration::default()
        };
        save_config_to_path(&replacement, &path).expect("replacement should save");

        let loaded = load_config(&path);
        assert_eq!(loaded.language, "de");
        assert_eq!(loaded.theme, "dark");
        let leftovers = fs::read_dir(&directory)
            .expect("configuration directory should be readable")
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
            .count();
        assert_eq!(leftovers, 0, "temporary files should be cleaned up");
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn failed_atomic_replacement_preserves_existing_destination() {
        let directory = temporary_directory("config-atomic-failure");
        fs::create_dir_all(config_file_path(directory.to_str().unwrap()))
            .expect("blocking destination directory should be created");

        let error = save_config_to_path(&Configuration::default(), directory.to_str().unwrap())
            .expect_err("replacing a directory with a file should fail");

        assert!(error.kind() != std::io::ErrorKind::NotFound);
        assert!(config_file_path(directory.to_str().unwrap()).is_dir());
        let leftovers = fs::read_dir(&directory)
            .expect("configuration directory should be readable")
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
            .count();
        assert_eq!(
            leftovers, 0,
            "failed writes should clean up temporary files"
        );
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn save_reports_error_when_data_path_is_a_file() {
        let directory = temporary_directory("config-save-failure");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        let file_path = directory.join("not-a-directory");
        fs::write(&file_path, "blocking file").expect("blocking file should be written");
        let path = file_path.to_string_lossy().to_string();

        let error = save_config_to_path(&Configuration::default(), &path)
            .expect_err("saving into a file path should return an error");
        assert!(
            matches!(
                error.kind(),
                std::io::ErrorKind::AlreadyExists | std::io::ErrorKind::NotADirectory
            ),
            "unexpected error kind: {error}"
        );
        assert!(
            !save_config(&Configuration::default(), &path),
            "legacy save API should report failure"
        );

        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn profile_group_and_assignment_survive_configuration_roundtrip() {
        let directory = temporary_directory("config-profile-groups");
        let path = directory.to_string_lossy().to_string();
        let config = Configuration {
            configurations: vec![ConfigurationItem {
                name: "Work".to_string(),
                emoji: None,
                output_device: "output-id".to_string(),
                input_device: "input-id".to_string(),
                output_device_name: None,
                input_device_name: None,
                hotkey: None,
                group_id: Some("work-group".to_string()),
            }],
            profile_groups: vec![ProfileGroup {
                id: "work-group".to_string(),
                name: "Work".to_string(),
            }],
            ..Configuration::default()
        };

        save_config_to_path(&config, &path).expect("group configuration should save");
        let loaded = load_config(&path);
        assert_eq!(loaded.profile_groups, config.profile_groups);
        assert_eq!(
            loaded.configurations[0].group_id.as_deref(),
            Some("work-group")
        );
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn profile_backup_roundtrip_preserves_groups_and_assignments() {
        let directory = temporary_directory("profile-backup-groups");
        let path = directory.to_string_lossy().to_string();
        let profiles = vec![ConfigurationItem {
            name: "Work".to_string(),
            emoji: None,
            output_device: "output-id".to_string(),
            input_device: "input-id".to_string(),
            output_device_name: None,
            input_device_name: None,
            hotkey: None,
            group_id: Some("work-group".to_string()),
        }];
        let groups = vec![ProfileGroup {
            id: "work-group".to_string(),
            name: "Work".to_string(),
        }];

        let backup = create_profile_backup_with_groups(&profiles, &groups, &path)
            .expect("group backup should be created");
        let restored =
            load_profile_backup_data(&path, &backup.id).expect("group backup should be readable");
        assert_eq!(restored.profiles, profiles);
        assert_eq!(restored.groups, groups);
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn legacy_version_one_profile_backup_loads_without_groups() {
        let directory = temporary_directory("profile-backup-legacy");
        let backup_directory = profile_backup_directory(directory.to_str().unwrap());
        fs::create_dir_all(&backup_directory).expect("backup directory should be created");
        let backup_id = "123-0";
        fs::write(
            backup_directory.join(format!("{backup_id}.json")),
            r#"{"format":"soundswap-profile-backup","version":1,"created_at":123,"profiles":[]}"#,
        )
        .expect("legacy backup fixture should be written");

        let restored = load_profile_backup_data(directory.to_str().unwrap(), backup_id)
            .expect("legacy backup should remain readable");
        assert!(restored.profiles.is_empty());
        assert!(restored.groups.is_empty());
        let listed = list_profile_backups(directory.to_str().unwrap())
            .expect("legacy backup should remain visible");
        assert_eq!(listed.len(), 1);
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn profile_backup_roundtrip_lists_and_restores_only_profile_data() {
        let directory = temporary_directory("profile-backup-roundtrip");
        let path = directory.to_string_lossy().to_string();
        let profiles = vec![ConfigurationItem {
            name: "Gaming".to_string(),
            emoji: Some("🎮".to_string()),
            output_device: "output-id".to_string(),
            input_device: "input-id".to_string(),
            output_device_name: Some("Speakers".to_string()),
            input_device_name: Some("Microphone".to_string()),
            hotkey: Some("CTRL+ALT+1".to_string()),
            group_id: None,
        }];

        let backup =
            create_profile_backup(&profiles, &path).expect("profile backup should be created");
        let listed = list_profile_backups(&path).expect("backups should be listed");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, backup.id);
        assert_eq!(listed[0].profile_count, 1);

        let restored =
            load_profile_backup(&path, &backup.id).expect("profile backup should be readable");
        assert_eq!(restored, profiles);
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn profile_backup_retention_keeps_only_the_ten_newest_backups() {
        let directory = temporary_directory("profile-backup-retention");
        let path = directory.to_string_lossy().to_string();

        for index in 0..(MAX_PROFILE_BACKUPS + 2) {
            let profile = ConfigurationItem {
                name: format!("Profile {index}"),
                emoji: None,
                output_device: format!("output-{index}"),
                input_device: format!("input-{index}"),
                output_device_name: None,
                input_device_name: None,
                hotkey: None,
                group_id: None,
            };
            create_profile_backup(&[profile], &path).expect("profile backup should be created");
        }

        let listed = list_profile_backups(&path).expect("backups should be listed");
        assert_eq!(listed.len(), MAX_PROFILE_BACKUPS);
        let newest =
            load_profile_backup(&path, &listed[0].id).expect("newest backup should be readable");
        assert_eq!(
            newest[0].name,
            format!("Profile {}", MAX_PROFILE_BACKUPS + 1)
        );
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn profile_backup_rejects_path_traversal_identifiers() {
        let directory = temporary_directory("profile-backup-invalid-id");
        fs::create_dir_all(&directory).expect("temporary directory should be created");
        let path = directory.to_string_lossy().to_string();

        let error = load_profile_backup(&path, "../soundswap_config")
            .expect_err("path traversal identifier must be rejected");
        assert_eq!(error.kind(), std::io::ErrorKind::InvalidInput);
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }

    #[test]
    fn profile_backup_listing_ignores_invalid_backup_documents() {
        let directory = temporary_directory("profile-backup-invalid-document");
        let backup_directory = profile_backup_directory(directory.to_str().unwrap());
        fs::create_dir_all(&backup_directory).expect("backup directory should be created");
        fs::write(backup_directory.join("123-0.json"), "{ invalid json")
            .expect("invalid backup fixture should be written");

        let listed = list_profile_backups(directory.to_str().unwrap())
            .expect("backup listing should ignore invalid files");
        assert!(listed.is_empty());
        fs::remove_dir_all(directory).expect("temporary directory should be removed");
    }
}
