/// SoundSwap's reusable application services.
#[path = "../../src/core/lib.rs"]
pub mod core;

use crate::core::audio_service::{self, AudioDevice};
use crate::core::config::{self, Configuration};
use std::{
    collections::HashSet,
    str::FromStr,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_updater::UpdaterExt;

static CLOSE_LISTENER_READY: AtomicBool = AtomicBool::new(false);

fn is_background_launch<I, S>(arguments: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<std::ffi::OsStr>,
{
    arguments
        .into_iter()
        .any(|argument| argument.as_ref() == std::ffi::OsStr::new("--background"))
}

fn should_hide_window_on_startup(background_launch: bool) -> bool {
    background_launch
}

fn should_reset_close_listener(window_label: &str, page_load_started: bool) -> bool {
    window_label == "main" && page_load_started
}

fn should_prevent_close(listener_ready: bool, close_event_dispatched: bool) -> bool {
    listener_ready && close_event_dispatched
}

#[cfg(windows)]
use windows::core::PCWSTR;
#[cfg(windows)]
use windows::Win32::Media::Audio::{PlaySoundW, SND_ALIAS, SND_ASYNC};

/// Return the retained diagnostic history after flushing queued log entries.
#[tauri::command]
fn get_diagnostic_log() -> Result<String, String> {
    crate::core::diagnostics::read_all()
        .map_err(|_| "Could not read the diagnostic log.".to_string())
}

/// Accept only known event identifiers; never persist arbitrary frontend text.
#[tauri::command]
fn record_diagnostic_event(level: String, event: String) -> bool {
    let level = match level.as_str() {
        "INFO" => "INFO",
        "WARN" => "WARN",
        "ERROR" => "ERROR",
        _ => return false,
    };
    let event = match event.as_str() {
        "audio.devices.enumeration_failed" => "audio.devices.enumeration_failed",
        "frontend.javascript_error" => "frontend.javascript_error",
        "frontend.unhandled_rejection" => "frontend.unhandled_rejection",
        "frontend.native_event_listener_failed" => "frontend.native_event_listener_failed",
        "frontend.startup_failed" => "frontend.startup_failed",
        "frontend.audio_refresh_failed" => "frontend.audio_refresh_failed",
        "frontend.configuration_load_failed" => "frontend.configuration_load_failed",
        "frontend.configuration_save_failed" => "frontend.configuration_save_failed",
        "frontend.shortcut_save_failed" => "frontend.shortcut_save_failed",
        "frontend.update_check_failed" => "frontend.update_check_failed",
        "frontend.profile_import_failed" => "frontend.profile_import_failed",
        "frontend.profile_export_failed" => "frontend.profile_export_failed",
        "frontend.profile_backup_restore_failed" => "frontend.profile_backup_restore_failed",
        _ => return false,
    };
    crate::core::diagnostics::record(level, event);
    true
}

/// Load the user's persisted settings and audio profiles.
#[tauri::command]
fn load_configuration(app: tauri::AppHandle) -> Result<Configuration, String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the application config directory: {error}"))?;
    let directory = directory.to_string_lossy().to_string();
    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create the application config directory: {error}"))?;
    config::load_config_checked(&directory)
        .map_err(|error| format!("Could not load Soundswap configuration: {error}"))
}

/// Keep the active marker only when the restored profile still targets the same devices.
fn active_profile_after_restore(
    active_profile: Option<&str>,
    current_profiles: &[config::ConfigurationItem],
    restored_profiles: &[config::ConfigurationItem],
) -> Option<String> {
    let active_name = active_profile?;
    let previous = current_profiles
        .iter()
        .find(|profile| profile.name == active_name)?;
    let restored = restored_profiles
        .iter()
        .find(|profile| profile.name == active_name)?;

    (previous.output_device == restored.output_device
        && previous.input_device == restored.input_device)
        .then(|| active_name.to_string())
}

/// List the available automatic profile backups, newest first.
#[tauri::command]
fn list_profile_backups(app: tauri::AppHandle) -> Result<Vec<config::ProfileBackupInfo>, String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the application config directory: {error}"))?;
    let directory = directory.to_string_lossy().to_string();
    config::list_profile_backups(&directory)
        .map_err(|error| format!("Could not list profile backups: {error}"))
}

/// Restore profiles from a backup while preserving the current application preferences.
#[tauri::command]
fn restore_profile_backup(
    app: tauri::AppHandle,
    backup_id: String,
) -> Result<Configuration, String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the application config directory: {error}"))?;
    let directory = directory.to_string_lossy().to_string();
    let restored_backup = config::load_profile_backup_data(&directory, &backup_id)
        .map_err(|error| format!("Could not read the selected profile backup: {error}"))?;
    validate_profile_names(&restored_backup.profiles)?;
    validate_profile_groups(&restored_backup.profiles, &restored_backup.groups)?;

    let (mut current, had_invalid_configuration) = match config::load_config_checked(&directory) {
        Ok(configuration) => (configuration, false),
        Err(
            config::ConfigLoadError::InvalidJson(_) | config::ConfigLoadError::InvalidEncoding(_),
        ) => {
            config::preserve_invalid_config(&directory).map_err(|error| {
                format!("Could not preserve the damaged configuration before recovery: {error}")
            })?;
            (
                Configuration {
                    data_path: directory.clone(),
                    ..Configuration::default()
                },
                true,
            )
        }
        Err(error) => {
            return Err(format!(
                "Could not load the current configuration before restoring: {error}"
            ));
        }
    };
    if !had_invalid_configuration {
        config::create_profile_backup_with_groups(
            &current.configurations,
            &current.profile_groups,
            &directory,
        )
        .map_err(|error| {
            format!("Could not back up the current audio profiles before restoring: {error}")
        })?;
    }

    let previous = current.clone();
    current.active_profile = active_profile_after_restore(
        current.active_profile.as_deref(),
        &current.configurations,
        &restored_backup.profiles,
    );
    current.configurations = restored_backup.profiles;
    current.profile_groups = restored_backup.groups;
    current.data_path = directory.clone();
    config::save_config_to_path(&current, &directory)
        .map_err(|error| format!("Could not restore the selected profile backup: {error}"))?;

    if let Err(error) = register_configured_shortcuts(&app, &current) {
        let rollback = config::save_config_to_path(&previous, &directory);
        let shortcut_rollback = register_configured_shortcuts(&app, &previous);
        let rollback_message = rollback
            .err()
            .map(|value| format!(" Configuration rollback failed: {value}."))
            .unwrap_or_default();
        let shortcut_message = shortcut_rollback
            .err()
            .map(|value| format!(" Shortcut rollback failed: {value}."))
            .unwrap_or_default();
        return Err(format!("{error}{rollback_message}{shortcut_message}"));
    }
    if let Err(error) = refresh_tray_menu(&app) {
        let rollback = config::save_config_to_path(&previous, &directory);
        let shortcut_rollback = register_configured_shortcuts(&app, &previous);
        let tray_rollback = refresh_tray_menu(&app);
        let rollback_message = rollback
            .err()
            .map(|value| format!(" Configuration rollback failed: {value}."))
            .unwrap_or_default();
        let shortcut_message = shortcut_rollback
            .err()
            .map(|value| format!(" Shortcut rollback failed: {value}."))
            .unwrap_or_default();
        let tray_message = tray_rollback
            .err()
            .map(|value| format!(" Tray rollback failed: {value}."))
            .unwrap_or_default();
        return Err(format!(
            "Could not refresh the tray menu after restoring profiles: {error}.{rollback_message}{shortcut_message}{tray_message}"
        ));
    }
    crate::core::diagnostics::record("INFO", "profile_backup.restored");
    Ok(current)
}

/// Restore persisted settings and runtime integrations after a configuration save fails.
fn rollback_configuration_save(
    app: &tauri::AppHandle,
    directory: &str,
    previous: &Configuration,
    restore_shortcuts: bool,
    restore_tray: bool,
) -> String {
    let mut failures = Vec::new();

    if let Err(error) = config::save_config_to_path(previous, directory) {
        failures.push(format!("Configuration rollback failed: {error}"));
    }
    if restore_shortcuts {
        if let Err(error) = register_configured_shortcuts(app, previous) {
            failures.push(format!("Shortcut rollback failed: {error}"));
        }
    }
    if restore_tray {
        if let Err(error) = refresh_tray_menu(app) {
            failures.push(format!("Tray rollback failed: {error}"));
        }
    }

    if failures.is_empty() {
        String::new()
    } else {
        format!(" Rollback issues: {}.", failures.join(" "))
    }
}

/// Compare the effective OS shortcut registrations, independent of profile ordering.
fn shortcut_configuration_changed(previous: &Configuration, next: &Configuration) -> bool {
    let signature = |configuration: &Configuration| {
        configured_shortcuts(configuration).map(|shortcuts| {
            let mut values = shortcuts
                .into_iter()
                .map(|shortcut| shortcut.to_string())
                .collect::<Vec<_>>();
            values.sort_unstable();
            values
        })
    };

    match (signature(previous), signature(next)) {
        (Ok(previous), Ok(next)) => previous != next,
        // Re-register when the persisted configuration contains invalid shortcuts so a valid
        // replacement can repair the runtime registration state.
        _ => true,
    }
}

/// Compare only the configuration fields represented in the native tray menu.
fn tray_menu_configuration_changed(previous: &Configuration, next: &Configuration) -> bool {
    previous.language != next.language
        || previous.active_profile != next.active_profile
        || previous
            .configurations
            .iter()
            .map(|profile| (&profile.name, &profile.emoji))
            .collect::<Vec<_>>()
            != next
                .configurations
                .iter()
                .map(|profile| (&profile.name, &profile.emoji))
                .collect::<Vec<_>>()
}

/// Persist settings and profiles in the user's application config directory.
#[tauri::command]
fn save_configuration(
    app: tauri::AppHandle,
    mut configuration: Configuration,
) -> Result<(), String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the application config directory: {error}"))?;
    let directory = directory.to_string_lossy().to_string();
    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create the application config directory: {error}"))?;
    configuration.data_path = directory.clone();
    validate_shortcut_settings(&configuration)?;
    validate_profile_names(&configuration.configurations)?;
    validate_profile_groups(&configuration.configurations, &configuration.profile_groups)?;
    let previous = config::load_config_checked(&directory)
        .map_err(|error| format!("Could not load the existing configuration safely: {error}"))?;
    if previous.configurations != configuration.configurations
        || previous.profile_groups != configuration.profile_groups
    {
        config::create_profile_backup_with_groups(
            &previous.configurations,
            &previous.profile_groups,
            &directory,
        )
        .map_err(|error| format!("Could not back up the current audio profiles: {error}"))?;
    }
    let shortcuts_changed = shortcut_configuration_changed(&previous, &configuration);
    let tray_changed = tray_menu_configuration_changed(&previous, &configuration);

    config::save_config_to_path(&configuration, &directory)
        .map_err(|error| format!("Could not save Soundswap settings: {error}"))?;
    if shortcuts_changed {
        if let Err(error) = register_configured_shortcuts(&app, &configuration) {
            let rollback_message = rollback_configuration_save(
                &app,
                &directory,
                &previous,
                true,
                false,
            );
            return Err(format!("{error}{rollback_message}"));
        }
    }
    if tray_changed {
        if let Err(error) = refresh_tray_menu(&app) {
            let rollback_message = rollback_configuration_save(
                &app,
                &directory,
                &previous,
                shortcuts_changed,
                true,
            );
            return Err(format!(
                "Could not refresh the tray menu after saving configuration: {error}.{rollback_message}"
            ));
        }
    }
    if previous.configurations != configuration.configurations
        || previous.profile_groups != configuration.profile_groups
    {
        crate::core::diagnostics::record("INFO", "configuration.saved");
    }
    Ok(())
}

#[derive(serde::Serialize)]
struct UpdateCheckResult {
    current_version: String,
    latest_version: String,
    update_available: bool,
    release_url: String,
}

fn build_update_check_result(
    current_version: String,
    release: crate::core::updater::ReleaseInfo,
    options: &crate::core::updater::UpdateOptions,
) -> UpdateCheckResult {
    let latest_version = if release.tag_name.is_empty() {
        release.version
    } else {
        release.tag_name
    };
    let update_available = crate::core::updater::is_outdated(&current_version, &latest_version);
    let release_url = if release.url.is_empty() {
        options.releases_page_url()
    } else {
        release.url
    };

    UpdateCheckResult {
        current_version,
        latest_version,
        update_available,
        release_url,
    }
}

/// Check the latest published GitHub release against the running application version.
#[tauri::command]
async fn check_for_updates(app: tauri::AppHandle) -> Result<UpdateCheckResult, String> {
    let options = crate::core::updater::UpdateOptions::default();
    let current_version = app.package_info().version.to_string();
    let client = reqwest::Client::builder()
        .user_agent("Soundswap")
        .build()
        .map_err(|error| format!("Could not create update checker: {error}"))?;

    let release = match crate::core::updater::check_for_updates(&options, client).await {
        Ok(release) => release,
        Err(error) if error.status() == Some(reqwest::StatusCode::NOT_FOUND) => {
            return Err("No published GitHub release is available yet.".to_string());
        }
        Err(error) => return Err(format!("Could not check for updates: {error}")),
    };

    Ok(build_update_check_result(
        current_version,
        release,
        &options,
    ))
}

/// Download and install the currently available signed update.
/// The updater verifies the artifact signature against the public key in tauri.conf.json.
#[tauri::command]
async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    let update = app
        .updater()
        .map_err(|error| format!("Could not initialize updater: {error}"))?
        .check()
        .await
        .map_err(|error| format!("Could not check for an update: {error}"))?;

    let Some(update) = update else {
        return Err("No update is currently available.".to_string());
    };

    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|error| format!("Could not download or install the update: {error}"))
}

/// Return the version embedded in the running Tauri application package.
#[tauri::command]
fn get_app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Mark the frontend close-dialog listener as registered.
#[tauri::command]
fn set_close_listener_ready() {
    CLOSE_LISTENER_READY.store(true, Ordering::Release);
}

/// Minimize the main application window.
#[tauri::command]
fn minimize_main_window(app: tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "The main window is unavailable.".to_string())?;
    window
        .minimize()
        .map_err(|error| format!("Could not minimize the window: {error}"))
}

/// Toggle the maximized state of the main application window.
#[tauri::command]
fn toggle_main_window_maximize(app: tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "The main window is unavailable.".to_string())?;
    let maximized = window
        .is_maximized()
        .map_err(|error| format!("Could not read the window state: {error}"))?;
    if maximized {
        window
            .unmaximize()
            .map_err(|error| format!("Could not restore the window: {error}"))
    } else {
        window
            .maximize()
            .map_err(|error| format!("Could not maximize the window: {error}"))
    }
}

/// Start dragging the undecorated main application window.
#[tauri::command]
fn start_window_dragging(window: tauri::Window) -> Result<(), String> {
    window
        .start_dragging()
        .map_err(|error| format!("Could not move the application window: {error}"))
}

/// Hide the main window without stopping the tray application.
#[tauri::command]
fn hide_to_tray(app: tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "The main window is unavailable.".to_string())?;
    window.hide().map_err(|error| {
        format!("Could not hide the main window to the notification area: {error}")
    })
}

/// Exit the application completely.
#[tauri::command]
fn quit_application(app: tauri::AppHandle) {
    app.exit(0);
}

/// Return whether Soundswap is registered to start when the user signs in to Windows.
#[tauri::command]
fn get_start_with_windows(app: tauri::AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|error| format!("Could not read Windows startup registration: {error}"))
}

/// Enable or disable Windows startup and persist the resulting preference.
#[tauri::command]
fn set_start_with_windows(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the application config directory: {error}"))?;
    let directory = directory.to_string_lossy().to_string();
    let mut configuration = config::load_config_checked(&directory)
        .map_err(|error| format!("Could not load the existing configuration safely: {error}"))?;

    let previous = app
        .autolaunch()
        .is_enabled()
        .map_err(|error| format!("Could not read Windows startup registration: {error}"))?;
    if previous != enabled {
        let manager = app.autolaunch();
        let result = if enabled {
            manager.enable()
        } else {
            manager.disable()
        };
        result
            .map_err(|error| format!("Could not update Windows startup registration: {error}"))?;
    }

    configuration.start_with_windows = enabled;
    configuration.data_path = directory.clone();
    if let Err(error) = config::save_config_to_path(&configuration, &directory) {
        let manager = app.autolaunch();
        let rollback = if previous {
            manager.enable()
        } else {
            manager.disable()
        };
        let rollback_message = rollback
            .err()
            .map(|e| format!(" Startup rollback also failed: {e}"))
            .unwrap_or_default();
        return Err(format!(
            "Could not save Windows startup preference: {error}.{rollback_message}"
        ));
    }
    Ok(())
}

/// Validate profile names before persisting a configuration.
fn validate_profile_names(
    profiles: &[crate::core::config::ConfigurationItem],
) -> Result<(), String> {
    let mut profile_names = HashSet::new();
    for profile in profiles {
        if profile.name.trim().is_empty() {
            return Err("Profile names cannot be empty.".to_string());
        }
        if !profile_names.insert(profile.name.trim().to_lowercase()) {
            return Err(format!(
                "A profile named '{}' already exists.",
                profile.name
            ));
        }
    }
    Ok(())
}

/// Validate group identifiers, names, and profile references before persisting.
fn validate_profile_groups(
    profiles: &[crate::core::config::ConfigurationItem],
    groups: &[crate::core::config::ProfileGroup],
) -> Result<(), String> {
    let mut group_ids = HashSet::new();
    let mut group_names = HashSet::new();
    for group in groups {
        if group.id.trim().is_empty() || group.id.len() > 100 {
            return Err(
                "Profile group identifiers must contain between 1 and 100 characters.".to_string(),
            );
        }
        if group.name.trim().is_empty() || group.name.trim().chars().count() > 40 {
            return Err(
                "Profile group names must contain between 1 and 40 characters.".to_string(),
            );
        }
        if !group_ids.insert(group.id.as_str()) {
            return Err("Profile group identifiers must be unique.".to_string());
        }
        if !group_names.insert(group.name.trim().to_lowercase()) {
            return Err(format!(
                "A profile group named '{}' already exists.",
                group.name
            ));
        }
    }
    for profile in profiles {
        if profile
            .group_id
            .as_ref()
            .is_some_and(|id| !group_ids.contains(id.as_str()))
        {
            return Err(format!(
                "Profile '{}' refers to an unknown group.",
                profile.name
            ));
        }
    }
    Ok(())
}

/// Parse and validate every configured global and per-profile shortcut.
fn configured_shortcuts(configuration: &Configuration) -> Result<Vec<Shortcut>, String> {
    let mut shortcuts = Vec::new();
    let mut seen = HashSet::new();
    let values = [
        configuration.shortcuts.show_window.as_str(),
        configuration.shortcuts.next_profile.as_str(),
        configuration.shortcuts.previous_profile.as_str(),
    ]
    .into_iter()
    .chain(
        configuration
            .configurations
            .iter()
            .filter_map(|profile| profile.hotkey.as_deref()),
    );

    for value in values {
        if value.trim().is_empty() {
            continue;
        }
        let shortcut = Shortcut::from_str(value)
            .map_err(|error| format!("Invalid shortcut '{value}': {error}"))?;
        let canonical = shortcut.to_string();
        if !seen.insert(canonical.clone()) {
            return Err(format!(
                "The shortcut '{canonical}' is assigned more than once."
            ));
        }
        shortcuts.push(shortcut);
    }
    Ok(shortcuts)
}

fn validate_shortcut_settings(configuration: &Configuration) -> Result<(), String> {
    let _ = configured_shortcuts(configuration)?;
    Ok(())
}

/// Replace registered shortcuts after a configuration change.
fn register_configured_shortcuts(
    app: &tauri::AppHandle,
    configuration: &Configuration,
) -> Result<(), String> {
    let shortcuts = configured_shortcuts(configuration)?;
    replace_registered_shortcuts(
        shortcuts,
        || {
            app.global_shortcut()
                .unregister_all()
                .map_err(|error| format!("Could not clear previous shortcuts: {error}"))
        },
        |shortcut| {
            app.global_shortcut()
                .register(shortcut)
                .map_err(|error| error.to_string())
        },
    )
}

/// Apply a shortcut set and clear any partially registered set if registration fails.
fn replace_registered_shortcuts(
    shortcuts: Vec<Shortcut>,
    mut clear: impl FnMut() -> Result<(), String>,
    mut register: impl FnMut(Shortcut) -> Result<(), String>,
) -> Result<(), String> {
    clear()?;

    for shortcut in shortcuts {
        let label = shortcut.to_string();
        if let Err(error) = register(shortcut) {
            let cleanup_error = clear()
                .err()
                .map(|cleanup| format!(" Cleanup also failed: {cleanup}"))
                .unwrap_or_default();
            return Err(format!(
                "Could not register shortcut '{label}': {error}.{cleanup_error}"
            ));
        }
    }

    Ok(())
}

/// Play the Windows system notification sound independently of toast settings.
#[cfg(windows)]
fn play_profile_change_sound() {
    let alias: Vec<u16> = "SystemAsterisk\0".encode_utf16().collect();
    unsafe {
        let _ = PlaySoundW(PCWSTR(alias.as_ptr()), None, SND_ALIAS | SND_ASYNC);
    }
}

#[cfg(not(windows))]
fn play_profile_change_sound() {}

/// Find a saved profile by its exact name before attempting audio-device changes.
fn find_profile<'a>(
    profiles: &'a [crate::core::config::ConfigurationItem],
    profile_name: &str,
) -> Result<&'a crate::core::config::ConfigurationItem, String> {
    profiles
        .iter()
        .find(|profile| profile.name == profile_name)
        .ok_or_else(|| format!("Audio profile '{profile_name}' was not found"))
}

/// Restore the previous audio endpoints after a failed profile activation.
fn rollback_profile_devices(
    previous_output: &str,
    previous_input: &str,
    set_output: &mut impl FnMut(&str) -> Result<(), String>,
    set_input: &mut impl FnMut(&str) -> Result<(), String>,
) -> Vec<String> {
    let mut errors = Vec::new();

    if let Err(error) = set_input(previous_input) {
        errors.push(format!(
            "Could not restore the previous input device: {error}"
        ));
    }
    if let Err(error) = set_output(previous_output) {
        errors.push(format!(
            "Could not restore the previous output device: {error}"
        ));
    }

    errors
}

/// Apply both endpoints and persist the active profile as one recoverable operation.
fn apply_profile_devices_transactionally<P, O, I>(
    previous_output: &str,
    previous_input: &str,
    next_output: &str,
    next_input: &str,
    mut set_output: O,
    mut set_input: I,
    persist: P,
) -> Result<(), String>
where
    P: FnOnce() -> Result<(), String>,
    O: FnMut(&str) -> Result<(), String>,
    I: FnMut(&str) -> Result<(), String>,
{
    if let Err(error) = set_output(next_output) {
        let rollback_error = set_output(previous_output)
            .err()
            .map(|rollback| format!(" Audio rollback also failed: {rollback}."))
            .unwrap_or_default();
        return Err(format!(
            "Could not apply output device: {error}.{rollback_error}"
        ));
    }

    if let Err(error) = set_input(next_input) {
        let rollback_errors = rollback_profile_devices(
            previous_output,
            previous_input,
            &mut set_output,
            &mut set_input,
        );
        let rollback_message = if rollback_errors.is_empty() {
            String::new()
        } else {
            format!(" Audio rollback errors: {}.", rollback_errors.join("; "))
        };
        return Err(format!(
            "Could not apply input device: {error}.{rollback_message}"
        ));
    }

    if let Err(error) = persist() {
        let rollback_errors = rollback_profile_devices(
            previous_output,
            previous_input,
            &mut set_output,
            &mut set_input,
        );
        let rollback_message = if rollback_errors.is_empty() {
            String::new()
        } else {
            format!(" Audio rollback errors: {}.", rollback_errors.join("; "))
        };
        return Err(format!(
            "Could not persist active profile: {error}.{rollback_message}"
        ));
    }

    Ok(())
}

/// Build the localized title and device details for a profile-change notification.
fn profile_notification_content(
    language: &str,
    profile: &crate::core::config::ConfigurationItem,
) -> (String, String) {
    let input_name = profile
        .input_device_name
        .as_deref()
        .filter(|name| !name.trim().is_empty())
        .unwrap_or(&profile.input_device);
    let output_name = profile
        .output_device_name
        .as_deref()
        .filter(|name| !name.trim().is_empty())
        .unwrap_or(&profile.output_device);

    let (title, input_label, output_label) = match language {
        "fr" => (
            format!("Le profil \"{}\" est activé.", profile.name),
            "Entrée",
            "Sortie",
        ),
        "es" => (
            format!("El perfil \"{}\" está activado.", profile.name),
            "Entrada",
            "Salida",
        ),
        "de" => (
            format!("Profil \"{}\" ist jetzt aktiv.", profile.name),
            "Eingang",
            "Ausgang",
        ),
        "it" => (
            format!("Il profilo \"{}\" è attivo.", profile.name),
            "Ingresso",
            "Uscita",
        ),
        _ => (
            format!("Profile \"{}\" is now active.", profile.name),
            "Input",
            "Output",
        ),
    };

    (
        title,
        format!("{input_label}: {input_name}\n{output_label}: {output_name}"),
    )
}

/// Apply a named profile and persist its active state.
fn activate_profile(app: &tauri::AppHandle, profile_name: &str) -> Result<(), String> {
    let result = activate_profile_inner(app, profile_name);
    let (level, event) = if result.is_ok() {
        ("INFO", "profile.activation.succeeded")
    } else {
        ("ERROR", "profile.activation.failed")
    };
    crate::core::diagnostics::record(level, event);
    result
}

/// Run post-commit UI integrations without turning a successful audio activation into a failure.
fn run_post_activation_tasks(
    refresh_tray: impl FnOnce() -> Result<(), String>,
    notify_ui: impl FnOnce() -> Result<(), String>,
) -> Vec<(&'static str, String)> {
    let mut failures = Vec::new();

    if let Err(error) = refresh_tray() {
        failures.push(("profile.activation.tray_refresh_failed", error));
    }
    if let Err(error) = notify_ui() {
        failures.push(("profile.activation.ui_sync_failed", error));
    }

    failures
}

fn activate_profile_inner(app: &tauri::AppHandle, profile_name: &str) -> Result<(), String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the application config directory: {error}"))?;
    let directory = directory.to_string_lossy().to_string();
    let mut configuration = config::load_config_checked(&directory)
        .map_err(|error| format!("Could not load Soundswap configuration: {error}"))?;
    let profile = find_profile(&configuration.configurations, profile_name)?.clone();

    let previous_output = audio_service::try_get_default_output_device()?;
    let previous_input = audio_service::try_get_default_input_device()?;

    configuration.active_profile = Some(profile.name.clone());
    configuration.data_path = directory.clone();
    apply_profile_devices_transactionally(
        &previous_output.hardware_id,
        &previous_input.hardware_id,
        &profile.output_device,
        &profile.input_device,
        audio_service::set_default_output_device,
        audio_service::set_default_input_device,
        || {
            config::save_config_to_path(&configuration, &directory)
                .map_err(|error| error.to_string())
        },
    )?;

    let post_activation_failures = run_post_activation_tasks(
        || refresh_tray_menu(app),
        || {
            app.emit("soundswap://profile-activated", profile.name.clone())
                .map_err(|error| error.to_string())
        },
    );
    for (event, _) in post_activation_failures {
        crate::core::diagnostics::record("WARN", event);
    }

    if configuration.notify_on_profile_change {
        // Windows toast sound settings are not reliable across installations.
        // Play the configured Windows system alert sound as an explicit audio cue.
        play_profile_change_sound();
        let (title, body) = profile_notification_content(&configuration.language, &profile);
        if let Err(error) = app.notification().builder().title(title).body(body).show() {
            let _ = app.emit(
                "soundswap://shortcut-error",
                format!("Windows notification failed: {error}"),
            );
        }
        // The native Windows toast is responsible for its own notification sound.
    }
    Ok(())
}

/// Find the saved profile that matches the persisted active profile name.
fn active_profile_index(
    profiles: &[crate::core::config::ConfigurationItem],
    active_profile: Option<&str>,
) -> Option<usize> {
    let active_profile = active_profile?;
    profiles
        .iter()
        .position(|profile| profile.name == active_profile)
}

/// Return the index selected when cycling forward or backward through saved profiles.
fn cycled_profile_index(
    profiles: &[crate::core::config::ConfigurationItem],
    active_profile: Option<&str>,
    forward: bool,
) -> Option<usize> {
    if profiles.is_empty() {
        return None;
    }

    let current = active_profile_index(profiles, active_profile);
    let next = match (current, forward) {
        (Some(index), true) => (index + 1) % profiles.len(),
        (Some(index), false) => (index + profiles.len() - 1) % profiles.len(),
        (None, true) => 0,
        (None, false) => profiles.len() - 1,
    };
    Some(next)
}

/// Move to the next or previous saved profile.
fn cycle_profile(app: &tauri::AppHandle, forward: bool) -> Result<(), String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the application config directory: {error}"))?;
    let directory = directory.to_string_lossy().to_string();
    let configuration = config::load_config_checked(&directory)
        .map_err(|error| format!("Could not load Soundswap configuration: {error}"))?;
    let next = cycled_profile_index(
        &configuration.configurations,
        configuration.active_profile.as_deref(),
        forward,
    )
    .ok_or_else(|| "No audio profiles have been created yet.".to_string())?;

    activate_profile(app, &configuration.configurations[next].name)
}

#[derive(Debug, PartialEq, Eq)]
enum ShortcutAction {
    ToggleWindow,
    NextProfile,
    PreviousProfile,
    ActivateProfile(String),
}

/// Resolve a pressed shortcut against the latest persisted configuration.
fn resolve_shortcut_action(
    configuration: &Configuration,
    shortcut: &Shortcut,
) -> Option<ShortcutAction> {
    let matches = |value: &str| {
        Shortcut::from_str(value)
            .map(|configured| &configured == shortcut)
            .unwrap_or(false)
    };

    if matches(&configuration.shortcuts.show_window) {
        Some(ShortcutAction::ToggleWindow)
    } else if matches(&configuration.shortcuts.next_profile) {
        Some(ShortcutAction::NextProfile)
    } else if matches(&configuration.shortcuts.previous_profile) {
        Some(ShortcutAction::PreviousProfile)
    } else {
        configuration
            .configurations
            .iter()
            .find(|profile| profile.hotkey.as_deref().map(matches).unwrap_or(false))
            .map(|profile| ShortcutAction::ActivateProfile(profile.name.clone()))
    }
}

/// Dispatch a pressed shortcut using the latest persisted settings.
fn handle_global_shortcut(app: &tauri::AppHandle, shortcut: &Shortcut) {
    let directory = match app.path().app_config_dir() {
        Ok(path) => path.to_string_lossy().to_string(),
        Err(error) => {
            let _ = app.emit("soundswap://shortcut-error", error.to_string());
            return;
        }
    };
    let configuration = match config::load_config_checked(&directory) {
        Ok(configuration) => configuration,
        Err(error) => {
            let _ = app.emit(
                "soundswap://shortcut-error",
                format!("Could not load Soundswap configuration: {error}"),
            );
            return;
        }
    };
    let Some(action) = resolve_shortcut_action(&configuration, shortcut) else {
        return;
    };

    let result = match action {
        ShortcutAction::ToggleWindow => toggle_main_window_visibility(app),
        ShortcutAction::NextProfile => cycle_profile(app, true),
        ShortcutAction::PreviousProfile => cycle_profile(app, false),
        ShortcutAction::ActivateProfile(profile_name) => activate_profile(app, &profile_name),
    };

    if let Err(error) = result {
        let _ = app.emit("soundswap://shortcut-error", error);
    }
}

/// Activate a profile from the application UI.
#[tauri::command]
fn activate_audio_profile(app: tauri::AppHandle, profile_name: String) -> Result<(), String> {
    activate_profile(&app, &profile_name)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AudioDeviceType {
    Input,
    Output,
}

fn parse_audio_device_type(device_type: &str) -> Result<AudioDeviceType, String> {
    match device_type {
        "input" => Ok(AudioDeviceType::Input),
        "output" => Ok(AudioDeviceType::Output),
        _ => Err("Audio device type must be 'input' or 'output'".to_string()),
    }
}

/// Return active endpoints for the requested direction ("input" or "output").
#[tauri::command]
fn get_audio_devices(device_type: String) -> Result<Vec<AudioDevice>, String> {
    parse_audio_device_type(&device_type)?;
    audio_service::try_get_audio_devices_by_type(&device_type)
}

/// Return the current default endpoint for the requested direction.
#[tauri::command]
fn get_default_audio_device(device_type: String) -> Result<AudioDevice, String> {
    match parse_audio_device_type(&device_type)? {
        AudioDeviceType::Input => audio_service::try_get_default_input_device(),
        AudioDeviceType::Output => audio_service::try_get_default_output_device(),
    }
}

/// Change the default endpoint for the requested direction.
#[tauri::command]
fn set_default_audio_device(device_type: String, device_id: String) -> Result<(), String> {
    let result = match parse_audio_device_type(&device_type)? {
        AudioDeviceType::Input => audio_service::set_default_input_device(&device_id),
        AudioDeviceType::Output => audio_service::set_default_output_device(&device_id),
    };
    if result.is_err() {
        crate::core::diagnostics::record("ERROR", "audio.default_device.change_failed");
    } else {
        crate::core::diagnostics::record("INFO", "audio.default_device.changed");
    }
    result
}

#[derive(Debug, PartialEq, Eq)]
enum WindowVisibilityAction {
    Hide,
    Show,
}

fn window_visibility_action(is_visible: bool, is_minimized: bool) -> WindowVisibilityAction {
    if is_visible && !is_minimized {
        WindowVisibilityAction::Hide
    } else {
        WindowVisibilityAction::Show
    }
}

fn show_main_window(app: &tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "The main window is unavailable.".to_string())?;
    window
        .show()
        .map_err(|error| format!("Could not show the main window: {error}"))?;
    window
        .unminimize()
        .map_err(|error| format!("Could not restore the main window: {error}"))?;
    window
        .set_focus()
        .map_err(|error| format!("Could not focus the main window: {error}"))
}

fn toggle_main_window_visibility(app: &tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "The main window is unavailable.".to_string())?;
    let is_visible = window
        .is_visible()
        .map_err(|error| format!("Could not read main window visibility: {error}"))?;
    let is_minimized = window
        .is_minimized()
        .map_err(|error| format!("Could not read main window minimized state: {error}"))?;

    match window_visibility_action(is_visible, is_minimized) {
        WindowVisibilityAction::Hide => window
            .hide()
            .map_err(|error| format!("Could not hide the main window: {error}")),
        WindowVisibilityAction::Show => {
            window
                .show()
                .map_err(|error| format!("Could not show the main window: {error}"))?;
            window
                .unminimize()
                .map_err(|error| format!("Could not restore the main window: {error}"))?;
            window
                .set_focus()
                .map_err(|error| format!("Could not focus the main window: {error}"))
        }
    }
}

#[derive(serde::Deserialize)]
struct TrayTranslations {
    open_app: String,
    quit_app: String,
    no_profiles: String,
    profiles_header: String,
}

fn load_tray_translations(language: &str) -> TrayTranslations {
    let source = match language {
        "fr" => include_str!("../i18n/fr.json"),
        "es" => include_str!("../i18n/es.json"),
        "de" => include_str!("../i18n/de.json"),
        "it" => include_str!("../i18n/it.json"),
        _ => include_str!("../i18n/en.json"),
    };
    serde_json::from_str(source).expect("bundled tray translations must be valid JSON")
}

fn tray_profile_label(name: &str, emoji: Option<&str>, active: bool) -> String {
    let label = if active {
        format!("✓  {name}")
    } else {
        name.to_string()
    };

    match emoji.filter(|emoji| !emoji.trim().is_empty()) {
        Some(emoji) => format!("{label}\t{emoji}"),
        None => label,
    }
}

fn build_tray_menu(
    app: &tauri::AppHandle,
    configuration: &Configuration,
) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;
    let translations = load_tray_translations(&configuration.language);

    // Keep the native Windows menu focused on actions rather than a redundant brand header.
    let show = MenuItem::with_id(app, "show", translations.open_app, true, None::<&str>)?;
    menu.append(&show)?;

    let separator = PredefinedMenuItem::separator(app)?;
    menu.append(&separator)?;
    let profiles_header = MenuItem::with_id(
        app,
        "profiles-header",
        translations.profiles_header,
        false,
        None::<&str>,
    )?;
    menu.append(&profiles_header)?;

    if configuration.configurations.is_empty() {
        let empty = MenuItem::with_id(
            app,
            "profiles-empty",
            translations.no_profiles,
            false,
            None::<&str>,
        )?;
        menu.append(&empty)?;
    }
    for profile in &configuration.configurations {
        let active = configuration.active_profile.as_deref() == Some(profile.name.as_str());
        // A tab places the profile emoji in the native menu's right-hand column on Windows.
        let label = tray_profile_label(&profile.name, profile.emoji.as_deref(), active);
        let item = MenuItem::with_id(
            app,
            format!("profile:{}", profile.name),
            label,
            true,
            None::<&str>,
        )?;
        menu.append(&item)?;
    }

    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", translations.quit_app, true, None::<&str>)?;
    menu.append(&separator)?;
    menu.append(&quit)?;
    Ok(menu)
}
fn refresh_tray_menu(app: &tauri::AppHandle) -> Result<(), String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the application config directory: {error}"))?;
    let directory = directory.to_string_lossy().to_string();
    let configuration = config::load_config(&directory);
    let menu = build_tray_menu(app, &configuration)
        .map_err(|error| format!("Could not build the notification-area menu: {error}"))?;
    if let Some(tray) = app.tray_by_id("main") {
        tray.set_menu(Some(menu))
            .map_err(|error| format!("Could not update the notification-area menu: {error}"))?;
    }
    Ok(())
}

fn install_tray(app: &tauri::App) -> tauri::Result<()> {
    let directory = app.path().app_config_dir()?;
    let directory = directory.to_string_lossy().to_string();
    let configuration = config::load_config(&directory);
    let menu = build_tray_menu(app.handle(), &configuration)?;

    let icon_bytes = include_bytes!("../../assets/icons/icon.png");
    let icon = tauri::image::Image::from_bytes(icon_bytes)?;

    TrayIconBuilder::with_id("main")
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == "show" {
                if let Err(error) = show_main_window(app) {
                    let _ = app.emit("soundswap://shortcut-error", error);
                }
            } else if id == "quit" {
                app.exit(0);
            } else if let Some(profile_name) = id.strip_prefix("profile:") {
                if let Err(error) = activate_profile(app, profile_name) {
                    let _ = app.emit("soundswap://shortcut-error", error);
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if let Err(error) = show_main_window(tray.app_handle()) {
                    let _ = tray.app_handle().emit("soundswap://shortcut-error", error);
                }
            }
        })
        .build(app)?;

    Ok(())
}

/// Run the SoundSwap desktop application.
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--background"])
                // Preserve the existing Run registry value so current autostart settings are not orphaned.
                .app_name("SoundSwaper")
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        handle_global_shortcut(app, shortcut);
                    }
                })
                .build(),
        )
        .on_page_load(|webview, payload| {
            if should_reset_close_listener(
                webview.label(),
                payload.event() == tauri::webview::PageLoadEvent::Started,
            ) {
                // A navigation/reload replaces the JavaScript context and its event listeners.
                CLOSE_LISTENER_READY.store(false, Ordering::Release);
            }
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    // Fail open until the frontend confirms that its close dialog listener is ready.
                    let listener_ready = CLOSE_LISTENER_READY.load(Ordering::Acquire);
                    if listener_ready {
                        let close_event_dispatched = match window.app_handle().emit_to(
                            "main",
                            "soundswap://close-requested",
                            (),
                        ) {
                            Ok(()) => true,
                            Err(error) => {
                                eprintln!("Could not dispatch the close dialog event: {error}");
                                false
                            }
                        };
                        if should_prevent_close(listener_ready, close_event_dispatched) {
                            api.prevent_close();
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_configuration,
            save_configuration,
            get_diagnostic_log,
            record_diagnostic_event,
            list_profile_backups,
            restore_profile_backup,
            check_for_updates,
            get_app_version,
            set_close_listener_ready,
            minimize_main_window,
            toggle_main_window_maximize,
            start_window_dragging,
            install_update,
            get_start_with_windows,
            set_start_with_windows,
            get_audio_devices,
            get_default_audio_device,
            activate_audio_profile,
            hide_to_tray,
            quit_application,
            set_default_audio_device
        ])
        .setup(move |app| {
            let diagnostics_directory = app.path().app_config_dir()?;
            if crate::core::diagnostics::initialize(&diagnostics_directory).is_ok() {
                crate::core::diagnostics::record("INFO", "app.started");
            }

            let launch_in_background = is_background_launch(std::env::args_os().skip(1));
            install_tray(app)?;
            if !should_hide_window_on_startup(launch_in_background) {
                if let Some(window) = app.get_webview_window("main") {
                    window.show()?;
                }
            }

            let directory = app.path().app_config_dir()?;
            let directory = directory.to_string_lossy().to_string();
            let configuration = config::load_config(&directory);
            register_configured_shortcuts(app.handle(), &configuration)
                .map_err(std::io::Error::other)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Soundswap");

    app.run(|_app_handle, _event| {});
}

#[cfg(test)]
mod audio_device_type_tests {
    use super::{parse_audio_device_type, AudioDeviceType};

    #[test]
    fn parses_input_device_type() {
        assert_eq!(parse_audio_device_type("input"), Ok(AudioDeviceType::Input));
    }

    #[test]
    fn parses_output_device_type() {
        assert_eq!(
            parse_audio_device_type("output"),
            Ok(AudioDeviceType::Output)
        );
    }

    #[test]
    fn rejects_unknown_device_types() {
        for value in ["", "Input", "microphone", "speaker"] {
            assert_eq!(
                parse_audio_device_type(value),
                Err("Audio device type must be 'input' or 'output'".to_string()),
                "value: {value}"
            );
        }
    }
}

#[cfg(test)]
mod shortcut_validation_tests {
    use super::*;
    use crate::core::config::{ConfigurationItem, ShortcutSettings};

    fn profile(name: &str, hotkey: Option<&str>) -> ConfigurationItem {
        ConfigurationItem {
            name: name.to_string(),
            emoji: None,
            output_device: "output-id".to_string(),
            input_device: "input-id".to_string(),
            output_device_name: None,
            input_device_name: None,
            hotkey: hotkey.map(str::to_string),
            group_id: None,
        }
    }

    #[test]
    fn accepts_default_global_shortcuts() {
        let configuration = Configuration::default();

        let shortcuts =
            configured_shortcuts(&configuration).expect("default shortcuts should be valid");

        assert_eq!(shortcuts.len(), 3);
    }

    #[test]
    fn accepts_unique_profile_shortcuts_alongside_global_shortcuts() {
        let configuration = Configuration {
            configurations: vec![profile("Gaming", Some("CTRL+ALT+1"))],
            ..Configuration::default()
        };

        let shortcuts =
            configured_shortcuts(&configuration).expect("unique profile shortcut should be valid");

        assert_eq!(shortcuts.len(), 4);
    }

    #[test]
    fn ignores_empty_shortcuts_so_users_can_remove_bindings() {
        let configuration = Configuration {
            shortcuts: ShortcutSettings {
                show_window: String::new(),
                next_profile: "   ".to_string(),
                previous_profile: "control+alt+KeyP".to_string(),
            },
            configurations: vec![profile("Gaming", Some(""))],
            ..Configuration::default()
        };

        let shortcuts =
            configured_shortcuts(&configuration).expect("empty shortcuts should be ignored");

        assert_eq!(shortcuts.len(), 1);
    }

    #[test]
    fn rejects_invalid_shortcut_syntax() {
        let configuration = Configuration {
            shortcuts: ShortcutSettings {
                show_window: "not a shortcut".to_string(),
                ..ShortcutSettings::default()
            },
            ..Configuration::default()
        };

        let error = configured_shortcuts(&configuration)
            .expect_err("invalid shortcut syntax should be rejected");

        assert!(error.contains("Invalid shortcut"));
    }

    #[test]
    fn rejects_duplicate_global_shortcuts() {
        let configuration = Configuration {
            shortcuts: ShortcutSettings {
                show_window: "control+alt+KeyS".to_string(),
                next_profile: "control+alt+KeyS".to_string(),
                previous_profile: "control+alt+KeyP".to_string(),
            },
            ..Configuration::default()
        };

        let error = validate_shortcut_settings(&configuration)
            .expect_err("duplicate global shortcuts should be rejected");

        assert!(error.contains("assigned more than once"));
    }

    #[test]
    fn rejects_profile_shortcut_that_duplicates_a_global_shortcut() {
        let configuration = Configuration {
            configurations: vec![profile("Gaming", Some("CTRL+ALT+S"))],
            ..Configuration::default()
        };

        let error = configured_shortcuts(&configuration)
            .expect_err("profile/global shortcut conflicts should be rejected");

        assert!(error.contains("assigned more than once"));
    }
}

#[cfg(test)]
mod profile_validation_tests {
    use super::*;
    use crate::core::config::ConfigurationItem;

    fn profile(name: &str) -> ConfigurationItem {
        ConfigurationItem {
            name: name.to_string(),
            emoji: None,
            output_device: "output-id".to_string(),
            input_device: "input-id".to_string(),
            output_device_name: None,
            input_device_name: None,
            hotkey: None,
            group_id: None,
        }
    }

    #[test]
    fn rejects_empty_profile_names() {
        let error = validate_profile_names(&[profile("")])
            .expect_err("empty profile names should be rejected");

        assert_eq!(error, "Profile names cannot be empty.");
    }

    #[test]
    fn rejects_whitespace_only_profile_names() {
        let error = validate_profile_names(&[profile("   ")])
            .expect_err("whitespace-only profile names should be rejected");

        assert_eq!(error, "Profile names cannot be empty.");
    }

    #[test]
    fn rejects_duplicate_profile_names_case_insensitively() {
        let error = validate_profile_names(&[profile("Gaming"), profile("gAMING")])
            .expect_err("profile names differing only by case should be duplicates");

        assert_eq!(error, "A profile named 'gAMING' already exists.");
    }

    #[test]
    fn rejects_duplicate_names_after_trimming_surrounding_whitespace() {
        let error = validate_profile_names(&[profile("Gaming"), profile(" Gaming ")])
            .expect_err("trimmed profile names should be considered duplicates");

        assert_eq!(error, "A profile named ' Gaming ' already exists.");
    }

    #[test]
    fn accepts_distinct_profile_names() {
        validate_profile_names(&[profile("Gaming"), profile("Work")])
            .expect("distinct profile names should be accepted");
    }
}

#[cfg(test)]
mod profile_activation_selection_tests {
    use super::*;
    use crate::core::config::ConfigurationItem;

    fn profile(name: &str) -> ConfigurationItem {
        ConfigurationItem {
            name: name.to_string(),
            emoji: None,
            output_device: "output-id".to_string(),
            input_device: "input-id".to_string(),
            output_device_name: None,
            input_device_name: None,
            hotkey: None,
            group_id: None,
        }
    }

    fn profiles() -> Vec<ConfigurationItem> {
        vec![profile("Gaming"), profile("Work"), profile("Streaming")]
    }

    #[test]
    fn finds_the_index_of_the_active_profile() {
        let profiles = profiles();

        assert_eq!(active_profile_index(&profiles, Some("Work")), Some(1));
    }

    #[test]
    fn returns_no_active_index_when_no_profile_is_active() {
        assert_eq!(active_profile_index(&profiles(), None), None);
    }

    #[test]
    fn returns_no_active_index_when_persisted_profile_does_not_exist() {
        assert_eq!(active_profile_index(&profiles(), Some("Missing")), None);
    }

    #[test]
    fn cycles_forward_to_the_next_profile() {
        assert_eq!(
            cycled_profile_index(&profiles(), Some("Gaming"), true),
            Some(1)
        );
    }

    #[test]
    fn cycles_backward_to_the_previous_profile() {
        assert_eq!(
            cycled_profile_index(&profiles(), Some("Streaming"), false),
            Some(1)
        );
    }

    #[test]
    fn wraps_forward_and_backward_at_the_list_boundaries() {
        let profiles = profiles();

        assert_eq!(
            cycled_profile_index(&profiles, Some("Streaming"), true),
            Some(0)
        );
        assert_eq!(
            cycled_profile_index(&profiles, Some("Gaming"), false),
            Some(2)
        );
    }

    #[test]
    fn selects_first_or_last_profile_when_active_profile_is_missing_or_invalid() {
        let profiles = profiles();

        assert_eq!(cycled_profile_index(&profiles, None, true), Some(0));
        assert_eq!(cycled_profile_index(&profiles, None, false), Some(2));
        assert_eq!(
            cycled_profile_index(&profiles, Some("Missing"), true),
            Some(0)
        );
        assert_eq!(
            cycled_profile_index(&profiles, Some("Missing"), false),
            Some(2)
        );
    }

    #[test]
    fn returns_no_selection_when_there_are_no_profiles() {
        assert_eq!(cycled_profile_index(&[], None, true), None);
        assert_eq!(cycled_profile_index(&[], None, false), None);
    }

    #[test]
    fn keeps_the_only_profile_selected_in_both_directions() {
        let profiles = vec![profile("Gaming")];

        assert_eq!(
            cycled_profile_index(&profiles, Some("Gaming"), true),
            Some(0)
        );
        assert_eq!(
            cycled_profile_index(&profiles, Some("Gaming"), false),
            Some(0)
        );
    }
}

#[cfg(test)]
mod close_request_decision_tests {
    use super::should_prevent_close;

    #[test]
    fn prevents_close_when_listener_is_ready_and_dialog_event_is_dispatched() {
        assert!(should_prevent_close(true, true));
    }

    #[test]
    fn allows_close_when_listener_is_not_ready() {
        assert!(!should_prevent_close(false, false));
        assert!(!should_prevent_close(false, true));
    }

    #[test]
    fn allows_close_when_dialog_event_dispatch_fails() {
        assert!(!should_prevent_close(true, false));
    }
}

#[cfg(test)]
mod window_lifecycle_tests {
    use super::should_reset_close_listener;

    #[test]
    fn resets_close_listener_when_main_webview_starts_loading() {
        assert!(should_reset_close_listener("main", true));
    }

    #[test]
    fn does_not_reset_close_listener_when_main_webview_finishes_loading() {
        assert!(!should_reset_close_listener("main", false));
    }

    #[test]
    fn does_not_reset_close_listener_for_other_webviews() {
        assert!(!should_reset_close_listener("settings", true));
    }
}

#[cfg(test)]
mod window_visibility_tests {
    use super::{window_visibility_action, WindowVisibilityAction};

    #[test]
    fn hides_a_visible_non_minimized_window() {
        assert_eq!(
            window_visibility_action(true, false),
            WindowVisibilityAction::Hide
        );
    }

    #[test]
    fn shows_a_hidden_window() {
        assert_eq!(
            window_visibility_action(false, false),
            WindowVisibilityAction::Show
        );
    }

    #[test]
    fn restores_a_minimized_window_even_when_it_is_visible() {
        assert_eq!(
            window_visibility_action(true, true),
            WindowVisibilityAction::Show
        );
    }

    #[test]
    fn shows_a_hidden_minimized_window() {
        assert_eq!(
            window_visibility_action(false, true),
            WindowVisibilityAction::Show
        );
    }
}

#[cfg(test)]
mod startup_lifecycle_tests {
    use super::{is_background_launch, should_hide_window_on_startup};

    #[test]
    fn detects_background_launch_argument() {
        assert!(is_background_launch(["soundswap.exe", "--background"]));
    }

    #[test]
    fn detects_background_argument_among_other_arguments() {
        assert!(is_background_launch([
            "soundswap.exe",
            "--some-other-argument",
            "--background",
        ]));
    }

    #[test]
    fn treats_normal_launch_as_foreground() {
        assert!(!is_background_launch(["soundswap.exe"]));
        assert!(!should_hide_window_on_startup(false));
    }

    #[test]
    fn hides_window_only_for_background_launch() {
        assert!(should_hide_window_on_startup(true));
    }

    #[test]
    fn does_not_match_similar_but_different_arguments() {
        assert!(!is_background_launch([
            "soundswap.exe",
            "--background=true",
        ]));
    }
}

#[cfg(test)]
mod shortcut_registration_tests {
    use super::*;
    use std::{cell::RefCell, collections::HashSet};

    fn shortcuts(values: &[&str]) -> Vec<Shortcut> {
        values
            .iter()
            .map(|value| Shortcut::from_str(value).expect("test shortcut should parse"))
            .collect()
    }

    #[test]
    fn initial_registration_clears_then_registers_every_configured_shortcut() {
        let operations = RefCell::new(Vec::new());

        replace_registered_shortcuts(
            shortcuts(&["CTRL+ALT+S", "CTRL+ALT+N"]),
            || {
                operations.borrow_mut().push("clear".to_string());
                Ok(())
            },
            |shortcut| {
                operations.borrow_mut().push(format!("register:{shortcut}"));
                Ok(())
            },
        )
        .expect("initial shortcut registration should succeed");

        assert_eq!(
            *operations.borrow(),
            vec![
                "clear",
                "register:control+alt+KeyS",
                "register:control+alt+KeyN",
            ]
        );
    }

    #[test]
    fn replacing_shortcuts_removes_old_bindings_before_registering_new_ones() {
        let registered = RefCell::new(HashSet::from([
            "control+alt+KeyS".to_string(),
            "control+alt+KeyN".to_string(),
        ]));

        replace_registered_shortcuts(
            shortcuts(&["CTRL+ALT+P"]),
            || {
                registered.borrow_mut().clear();
                Ok(())
            },
            |shortcut| {
                registered.borrow_mut().insert(shortcut.to_string());
                Ok(())
            },
        )
        .expect("replacement should succeed");

        assert_eq!(
            *registered.borrow(),
            HashSet::from(["control+alt+KeyP".to_string()])
        );
    }

    #[test]
    fn failed_registration_clears_partially_registered_shortcuts() {
        let registered = RefCell::new(HashSet::new());
        let operations = RefCell::new(Vec::new());

        let error = replace_registered_shortcuts(
            shortcuts(&["CTRL+ALT+S", "CTRL+ALT+N"]),
            || {
                operations.borrow_mut().push("clear".to_string());
                registered.borrow_mut().clear();
                Ok(())
            },
            |shortcut| {
                let label = shortcut.to_string();
                operations.borrow_mut().push(format!("register:{label}"));
                if label == "control+alt+KeyN" {
                    return Err("simulated registration failure".to_string());
                }
                registered.borrow_mut().insert(label);
                Ok(())
            },
        )
        .expect_err("the simulated registration failure should be returned");

        assert!(error.contains("Could not register shortcut 'control+alt+KeyN'"));
        assert!(error.contains("simulated registration failure"));
        assert!(registered.borrow().is_empty());
        assert_eq!(
            *operations.borrow(),
            vec![
                "clear",
                "register:control+alt+KeyS",
                "register:control+alt+KeyN",
                "clear",
            ]
        );
    }

    #[test]
    fn failed_initial_clear_does_not_attempt_registration() {
        let registration_attempted = RefCell::new(false);

        let error = replace_registered_shortcuts(
            shortcuts(&["CTRL+ALT+S"]),
            || Err("simulated clear failure".to_string()),
            |_| {
                *registration_attempted.borrow_mut() = true;
                Ok(())
            },
        )
        .expect_err("a clear failure should stop replacement");

        assert_eq!(error, "simulated clear failure");
        assert!(!*registration_attempted.borrow());
    }
}

#[cfg(test)]
mod update_check_result_tests {
    use super::*;
    use crate::core::updater::{ReleaseInfo, UpdateOptions};

    #[test]
    fn uses_release_tag_and_url_when_present() {
        let options = UpdateOptions::default();
        let release = ReleaseInfo {
            tag_name: "v1.5.0".to_string(),
            version: "ignored-version".to_string(),
            url: "https://example.com/releases/v1.5.0".to_string(),
            ..ReleaseInfo::default()
        };

        let result = build_update_check_result("1.4.0".to_string(), release, &options);

        assert_eq!(result.current_version, "1.4.0");
        assert_eq!(result.latest_version, "v1.5.0");
        assert!(result.update_available);
        assert_eq!(result.release_url, "https://example.com/releases/v1.5.0");
    }

    #[test]
    fn falls_back_to_release_version_and_repository_page_when_metadata_is_missing() {
        let options = UpdateOptions::default();
        let release = ReleaseInfo {
            version: "1.5.0".to_string(),
            ..ReleaseInfo::default()
        };

        let result = build_update_check_result("1.5.0".to_string(), release, &options);

        assert_eq!(result.latest_version, "1.5.0");
        assert!(!result.update_available);
        assert_eq!(
            result.release_url,
            "https://github.com/Stevehunn/soundswap/releases"
        );
    }

    #[test]
    fn reports_no_update_when_release_is_not_newer() {
        let options = UpdateOptions::default();
        let release = ReleaseInfo {
            tag_name: "v1.3.0".to_string(),
            ..ReleaseInfo::default()
        };

        let result = build_update_check_result("1.4.0".to_string(), release, &options);

        assert!(!result.update_available);
    }
}

#[cfg(test)]
mod tray_profile_label_tests {
    use super::tray_profile_label;

    #[test]
    fn marks_the_active_profile_and_places_emoji_in_the_right_column() {
        assert_eq!(
            tray_profile_label("Gaming", Some("🎮"), true),
            "✓  Gaming\t🎮"
        );
    }

    #[test]
    fn leaves_inactive_profile_unmarked_and_keeps_emoji() {
        assert_eq!(tray_profile_label("Work", Some("💼"), false), "Work\t💼");
    }

    #[test]
    fn omits_missing_or_blank_emoji() {
        assert_eq!(tray_profile_label("Gaming", None, false), "Gaming");
        assert_eq!(tray_profile_label("Gaming", Some("  "), true), "✓  Gaming");
    }
}

#[cfg(test)]
mod tray_translation_tests {
    use super::*;

    #[test]
    fn loads_tray_translations_for_all_supported_languages() {
        let cases = [
            (
                "en",
                "Open Soundswap",
                "Quit Soundswap",
                "No audio profiles",
                "AUDIO PROFILES",
            ),
            (
                "fr",
                "Ouvrir Soundswap",
                "Quitter Soundswap",
                "Aucun profil audio",
                "PROFILS AUDIO",
            ),
            (
                "es",
                "Abrir Soundswap",
                "Salir de Soundswap",
                "No hay perfiles de audio",
                "PERFILES DE AUDIO",
            ),
            (
                "de",
                "Soundswap öffnen",
                "Soundswap beenden",
                "Keine Audioprofile",
                "AUDIOPROFILE",
            ),
            (
                "it",
                "Apri Soundswap",
                "Esci da Soundswap",
                "Nessun profilo audio",
                "PROFILI AUDIO",
            ),
        ];

        for (language, open_app, quit_app, no_profiles, profiles_header) in cases {
            let translations = load_tray_translations(language);

            assert_eq!(translations.open_app, open_app, "language: {language}");
            assert_eq!(translations.quit_app, quit_app, "language: {language}");
            assert_eq!(
                translations.no_profiles, no_profiles,
                "language: {language}"
            );
            assert_eq!(
                translations.profiles_header, profiles_header,
                "language: {language}"
            );
        }
    }

    #[test]
    fn falls_back_to_english_for_unsupported_languages() {
        let translations = load_tray_translations("nl");

        assert_eq!(translations.open_app, "Open Soundswap");
        assert_eq!(translations.quit_app, "Quit Soundswap");
        assert_eq!(translations.no_profiles, "No audio profiles");
        assert_eq!(translations.profiles_header, "AUDIO PROFILES");
    }
}

#[cfg(test)]
mod profile_activation_lookup_tests {
    use super::*;
    use crate::core::config::ConfigurationItem;

    fn profile(name: &str, output_device: &str, input_device: &str) -> ConfigurationItem {
        ConfigurationItem {
            name: name.to_string(),
            emoji: None,
            output_device: output_device.to_string(),
            input_device: input_device.to_string(),
            output_device_name: None,
            input_device_name: None,
            hotkey: None,
            group_id: None,
        }
    }

    #[test]
    fn finds_profile_by_exact_name_and_preserves_device_ids() {
        let profiles = vec![
            profile("Gaming", "gaming-output", "gaming-input"),
            profile("Work", "work-output", "work-input"),
        ];

        let found = find_profile(&profiles, "Work").expect("saved profile should be found");

        assert_eq!(found.name, "Work");
        assert_eq!(found.output_device, "work-output");
        assert_eq!(found.input_device, "work-input");
    }

    #[test]
    fn rejects_profile_name_with_different_case() {
        let profiles = vec![profile("Gaming", "output", "input")];

        let error = find_profile(&profiles, "gaming")
            .expect_err("profile lookup should preserve exact-name matching");

        assert_eq!(error, "Audio profile 'gaming' was not found");
    }

    #[test]
    fn reports_missing_profile_without_selecting_another_profile() {
        let profiles = vec![profile("Gaming", "output", "input")];

        let error = find_profile(&profiles, "Streaming")
            .expect_err("missing profile should return an error");

        assert_eq!(error, "Audio profile 'Streaming' was not found");
    }

    #[test]
    fn reports_missing_profile_for_an_empty_profile_list() {
        let error =
            find_profile(&[], "Gaming").expect_err("empty profile list should return an error");

        assert_eq!(error, "Audio profile 'Gaming' was not found");
    }
}

#[cfg(test)]
mod global_shortcut_dispatch_tests {
    use super::*;
    use crate::core::config::{ConfigurationItem, ShortcutSettings};

    fn shortcut(value: &str) -> Shortcut {
        Shortcut::from_str(value).expect("test shortcut should parse")
    }

    fn profile(name: &str, hotkey: Option<&str>) -> ConfigurationItem {
        ConfigurationItem {
            name: name.to_string(),
            emoji: None,
            output_device: "output-id".to_string(),
            input_device: "input-id".to_string(),
            output_device_name: None,
            input_device_name: None,
            hotkey: hotkey.map(str::to_string),
            group_id: None,
        }
    }

    fn configuration() -> Configuration {
        Configuration {
            shortcuts: ShortcutSettings {
                show_window: "CTRL+ALT+S".to_string(),
                next_profile: "CTRL+ALT+N".to_string(),
                previous_profile: "CTRL+ALT+P".to_string(),
            },
            configurations: vec![
                profile("Gaming", Some("CTRL+ALT+1")),
                profile("Work", Some("CTRL+ALT+2")),
            ],
            ..Configuration::default()
        }
    }

    #[test]
    fn resolves_each_global_shortcut_to_its_action() {
        let configuration = configuration();

        assert_eq!(
            resolve_shortcut_action(&configuration, &shortcut("CTRL+ALT+S")),
            Some(ShortcutAction::ToggleWindow)
        );
        assert_eq!(
            resolve_shortcut_action(&configuration, &shortcut("CTRL+ALT+N")),
            Some(ShortcutAction::NextProfile)
        );
        assert_eq!(
            resolve_shortcut_action(&configuration, &shortcut("CTRL+ALT+P")),
            Some(ShortcutAction::PreviousProfile)
        );
    }

    #[test]
    fn resolves_profile_hotkeys_to_the_matching_profile_name() {
        let configuration = configuration();

        assert_eq!(
            resolve_shortcut_action(&configuration, &shortcut("CTRL+ALT+2")),
            Some(ShortcutAction::ActivateProfile("Work".to_string()))
        );
    }

    #[test]
    fn returns_no_action_for_an_unassigned_shortcut() {
        assert_eq!(
            resolve_shortcut_action(&configuration(), &shortcut("CTRL+ALT+9")),
            None
        );
    }

    #[test]
    fn ignores_invalid_persisted_shortcut_values() {
        let mut configuration = configuration();
        configuration.shortcuts.next_profile = "not a shortcut".to_string();
        configuration.configurations[0].hotkey = Some("also invalid".to_string());

        assert_eq!(
            resolve_shortcut_action(&configuration, &shortcut("CTRL+ALT+9")),
            None
        );
    }

    #[test]
    fn preserves_global_shortcut_priority_over_profile_hotkeys() {
        let mut configuration = configuration();
        configuration.configurations[0].hotkey = Some("CTRL+ALT+S".to_string());

        assert_eq!(
            resolve_shortcut_action(&configuration, &shortcut("CTRL+ALT+S")),
            Some(ShortcutAction::ToggleWindow)
        );
    }
}

#[cfg(test)]
mod profile_activation_transaction_tests {
    use super::apply_profile_devices_transactionally;
    use std::cell::RefCell;

    #[test]
    fn applies_output_then_input_and_persists_only_after_both_succeed() {
        let operations = RefCell::new(Vec::new());

        apply_profile_devices_transactionally(
            "old-output",
            "old-input",
            "new-output",
            "new-input",
            |device| {
                operations.borrow_mut().push(format!("output:{device}"));
                Ok(())
            },
            |device| {
                operations.borrow_mut().push(format!("input:{device}"));
                Ok(())
            },
            || {
                operations.borrow_mut().push("persist".to_string());
                Ok(())
            },
        )
        .expect("complete profile activation should succeed");

        assert_eq!(
            *operations.borrow(),
            vec!["output:new-output", "input:new-input", "persist"]
        );
    }

    #[test]
    fn restores_previous_output_when_applying_new_output_fails() {
        let operations = RefCell::new(Vec::new());

        let error = apply_profile_devices_transactionally(
            "old-output",
            "old-input",
            "new-output",
            "new-input",
            |device| {
                operations.borrow_mut().push(format!("output:{device}"));
                if device == "new-output" {
                    Err("simulated output failure".to_string())
                } else {
                    Ok(())
                }
            },
            |device| {
                operations.borrow_mut().push(format!("input:{device}"));
                Ok(())
            },
            || {
                operations.borrow_mut().push("persist".to_string());
                Ok(())
            },
        )
        .expect_err("output failure should abort activation");

        assert!(error.contains("simulated output failure"));
        assert_eq!(
            *operations.borrow(),
            vec!["output:new-output", "output:old-output"]
        );
    }

    #[test]
    fn restores_both_previous_devices_when_applying_new_input_fails() {
        let operations = RefCell::new(Vec::new());

        let error = apply_profile_devices_transactionally(
            "old-output",
            "old-input",
            "new-output",
            "new-input",
            |device| {
                operations.borrow_mut().push(format!("output:{device}"));
                Ok(())
            },
            |device| {
                operations.borrow_mut().push(format!("input:{device}"));
                if device == "new-input" {
                    Err("simulated input failure".to_string())
                } else {
                    Ok(())
                }
            },
            || {
                operations.borrow_mut().push("persist".to_string());
                Ok(())
            },
        )
        .expect_err("input failure should abort activation");

        assert!(error.contains("simulated input failure"));
        assert_eq!(
            *operations.borrow(),
            vec![
                "output:new-output",
                "input:new-input",
                "input:old-input",
                "output:old-output",
            ]
        );
    }

    #[test]
    fn restores_both_previous_devices_when_persisting_active_profile_fails() {
        let operations = RefCell::new(Vec::new());

        let error = apply_profile_devices_transactionally(
            "old-output",
            "old-input",
            "new-output",
            "new-input",
            |device| {
                operations.borrow_mut().push(format!("output:{device}"));
                Ok(())
            },
            |device| {
                operations.borrow_mut().push(format!("input:{device}"));
                Ok(())
            },
            || {
                operations.borrow_mut().push("persist".to_string());
                Err("simulated disk failure".to_string())
            },
        )
        .expect_err("persistence failure should abort activation");

        assert!(error.contains("simulated disk failure"));
        assert_eq!(
            *operations.borrow(),
            vec![
                "output:new-output",
                "input:new-input",
                "persist",
                "input:old-input",
                "output:old-output",
            ]
        );
    }

    #[test]
    fn reports_rollback_failures_in_the_returned_error() {
        let error = apply_profile_devices_transactionally(
            "old-output",
            "old-input",
            "new-output",
            "new-input",
            |device| {
                if device == "new-output" {
                    Ok(())
                } else {
                    Err("simulated output rollback failure".to_string())
                }
            },
            |device| {
                if device == "new-input" {
                    Err("simulated input failure".to_string())
                } else {
                    Err("simulated input rollback failure".to_string())
                }
            },
            || Ok(()),
        )
        .expect_err("input and rollback failures should be reported");

        assert!(error.contains("simulated input failure"));
        assert!(error.contains("simulated input rollback failure"));
        assert!(error.contains("simulated output rollback failure"));
    }
}

#[cfg(test)]
mod post_profile_activation_tests {
    use super::run_post_activation_tasks;
    use std::cell::Cell;

    #[test]
    fn runs_both_post_activation_tasks_when_they_succeed() {
        let tray_called = Cell::new(false);
        let ui_called = Cell::new(false);

        let failures = run_post_activation_tasks(
            || {
                tray_called.set(true);
                Ok(())
            },
            || {
                ui_called.set(true);
                Ok(())
            },
        );

        assert!(failures.is_empty());
        assert!(tray_called.get());
        assert!(ui_called.get());
    }

    #[test]
    fn reports_tray_failure_without_skipping_ui_synchronization() {
        let ui_called = Cell::new(false);

        let failures = run_post_activation_tasks(
            || Err("simulated tray failure".to_string()),
            || {
                ui_called.set(true);
                Ok(())
            },
        );

        assert_eq!(
            failures,
            vec![(
                "profile.activation.tray_refresh_failed",
                "simulated tray failure".to_string()
            )]
        );
        assert!(ui_called.get());
    }

    #[test]
    fn reports_ui_failure_without_reclassifying_the_committed_activation() {
        let failures =
            run_post_activation_tasks(|| Ok(()), || Err("simulated UI event failure".to_string()));

        assert_eq!(
            failures,
            vec![(
                "profile.activation.ui_sync_failed",
                "simulated UI event failure".to_string()
            )]
        );
    }
}

#[cfg(test)]
mod profile_notification_content_tests {
    use super::profile_notification_content;
    use crate::core::config::ConfigurationItem;

    fn profile() -> ConfigurationItem {
        ConfigurationItem {
            name: "Gaming".to_string(),
            emoji: None,
            output_device: "output-id".to_string(),
            input_device: "input-id".to_string(),
            output_device_name: Some("Speakers".to_string()),
            input_device_name: Some("Microphone".to_string()),
            hotkey: None,
            group_id: None,
        }
    }

    #[test]
    fn french_notification_uses_profile_title_and_input_output_details() {
        let (title, body) = profile_notification_content("fr", &profile());

        assert_eq!(title, "Le profil \"Gaming\" est activé.");
        assert_eq!(body, "Entrée: Microphone\nSortie: Speakers");
    }

    #[test]
    fn english_notification_uses_localized_labels() {
        let (title, body) = profile_notification_content("en", &profile());

        assert_eq!(title, "Profile \"Gaming\" is now active.");
        assert_eq!(body, "Input: Microphone\nOutput: Speakers");
    }

    #[test]
    fn missing_device_names_fall_back_to_saved_device_identifiers() {
        let mut profile = profile();
        profile.input_device_name = None;
        profile.output_device_name = Some("  ".to_string());

        let (_, body) = profile_notification_content("fr", &profile);

        assert_eq!(body, "Entrée: input-id\nSortie: output-id");
    }
}

#[cfg(test)]
mod profile_backup_active_state_tests {
    use super::active_profile_after_restore;
    use crate::core::config::ConfigurationItem;

    fn profile(name: &str, output_device: &str, input_device: &str) -> ConfigurationItem {
        ConfigurationItem {
            name: name.to_string(),
            emoji: None,
            output_device: output_device.to_string(),
            input_device: input_device.to_string(),
            output_device_name: None,
            input_device_name: None,
            hotkey: None,
            group_id: None,
        }
    }

    #[test]
    fn keeps_active_profile_when_restored_device_ids_are_unchanged() {
        let current = vec![profile("Gaming", "output-a", "input-a")];
        let restored = vec![profile("Gaming", "output-a", "input-a")];

        assert_eq!(
            active_profile_after_restore(Some("Gaming"), &current, &restored).as_deref(),
            Some("Gaming")
        );
    }

    #[test]
    fn clears_active_profile_when_restored_output_device_changes() {
        let current = vec![profile("Gaming", "output-a", "input-a")];
        let restored = vec![profile("Gaming", "output-b", "input-a")];

        assert_eq!(
            active_profile_after_restore(Some("Gaming"), &current, &restored),
            None
        );
    }

    #[test]
    fn clears_active_profile_when_restored_input_device_changes() {
        let current = vec![profile("Gaming", "output-a", "input-a")];
        let restored = vec![profile("Gaming", "output-a", "input-b")];

        assert_eq!(
            active_profile_after_restore(Some("Gaming"), &current, &restored),
            None
        );
    }

    #[test]
    fn clears_active_profile_when_restored_profile_is_missing_or_renamed() {
        let current = vec![profile("Gaming", "output-a", "input-a")];
        let restored = vec![profile("Streaming", "output-a", "input-a")];

        assert_eq!(
            active_profile_after_restore(Some("Gaming"), &current, &restored),
            None
        );
    }

    #[test]
    fn keeps_no_active_profile_as_none() {
        let current = vec![profile("Gaming", "output-a", "input-a")];
        let restored = current.clone();

        assert_eq!(
            active_profile_after_restore(None, &current, &restored),
            None
        );
    }
}


#[cfg(test)]
mod configuration_integration_diff_tests {
    use super::*;
    use crate::core::config::{ConfigurationItem, ProfileGroup, ShortcutSettings};

    fn profile(name: &str, emoji: Option<&str>, hotkey: Option<&str>) -> ConfigurationItem {
        ConfigurationItem {
            name: name.to_string(),
            emoji: emoji.map(str::to_string),
            output_device: "output-id".to_string(),
            input_device: "input-id".to_string(),
            output_device_name: None,
            input_device_name: None,
            hotkey: hotkey.map(str::to_string),
            group_id: None,
        }
    }

    #[test]
    fn cosmetic_preferences_do_not_change_shortcut_or_tray_integrations() {
        let previous = Configuration::default();
        let next = Configuration {
            theme: "dark".to_string(),
            custom_theme_colors: Some(crate::core::config::CustomThemeColors {
                bg: "#101010".to_string(),
                card: "#202020".to_string(),
                text: "#eeeeee".to_string(),
                accent: "#aabbcc".to_string(),
                icon_color: "#ffffff".to_string(),
            }),
            check_for_updates: false,
            notify_on_profile_change: false,
            start_with_windows: false,
            ..Configuration::default()
        };

        assert!(!shortcut_configuration_changed(&previous, &next));
        assert!(!tray_menu_configuration_changed(&previous, &next));
    }

    #[test]
    fn profile_device_and_group_changes_do_not_refresh_tray_or_shortcuts() {
        let previous = Configuration {
            configurations: vec![profile("Gaming", Some("🎮"), Some("CTRL+ALT+1"))],
            profile_groups: vec![ProfileGroup {
                id: "group-a".to_string(),
                name: "Group A".to_string(),
            }],
            ..Configuration::default()
        };
        let mut next = previous.clone();
        next.configurations[0].output_device = "different-output".to_string();
        next.configurations[0].input_device = "different-input".to_string();
        next.configurations[0].group_id = Some("group-b".to_string());
        next.profile_groups = vec![ProfileGroup {
            id: "group-b".to_string(),
            name: "Group B".to_string(),
        }];

        assert!(!shortcut_configuration_changed(&previous, &next));
        assert!(!tray_menu_configuration_changed(&previous, &next));
    }

    #[test]
    fn shortcut_changes_are_detected_but_profile_reordering_is_not() {
        let previous = Configuration {
            configurations: vec![
                profile("Gaming", None, Some("CTRL+ALT+1")),
                profile("Work", None, Some("CTRL+ALT+2")),
            ],
            ..Configuration::default()
        };
        let mut reordered = previous.clone();
        reordered.configurations.reverse();
        assert!(!shortcut_configuration_changed(&previous, &reordered));

        let mut changed = previous.clone();
        changed.shortcuts = ShortcutSettings {
            show_window: "CTRL+SHIFT+S".to_string(),
            ..ShortcutSettings::default()
        };
        assert!(shortcut_configuration_changed(&previous, &changed));
    }

    #[test]
    fn tray_refresh_tracks_language_active_profile_and_visible_profile_details() {
        let previous = Configuration {
            configurations: vec![profile("Gaming", Some("🎮"), None)],
            ..Configuration::default()
        };

        let mut language_changed = previous.clone();
        language_changed.language = "fr".to_string();
        assert!(tray_menu_configuration_changed(&previous, &language_changed));

        let mut active_changed = previous.clone();
        active_changed.active_profile = Some("Gaming".to_string());
        assert!(tray_menu_configuration_changed(&previous, &active_changed));

        let mut label_changed = previous.clone();
        label_changed.configurations[0].emoji = Some("🕹️".to_string());
        assert!(tray_menu_configuration_changed(&previous, &label_changed));

        let mut order_changed = previous.clone();
        order_changed.configurations.push(profile("Work", None, None));
        assert!(tray_menu_configuration_changed(&previous, &order_changed));
    }
}
