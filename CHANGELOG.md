# Changelog

## [Unreleased]

All notable user-facing changes to Soundswap are documented here.

- Expanded profile management with duplication, drag-and-drop ordering, customizable collapsible groups, and versioned JSON import/export with merge support.
- Added automatic profile backups (up to 10 retained) and backup restoration.
- Added continuous detection and clear warnings for disconnected audio devices used by saved profiles.
- Added a local, bounded diagnostic log that can be reviewed and exported.
- Persisted the selected language and custom theme colors reliably across application restarts.
- Improved configuration recovery: invalid configuration files are preserved, and profile backups can be restored when the main configuration is damaged.
- Improved profile activation and configuration-save rollback behavior to avoid misleading errors and partial state changes.
- Made update checks time-bounded and prevented overlapping checks; clarified localized update-check errors.
- Improved background startup, profile-group deletion feedback, and the main content scrolling experience.

This project uses version tags in the `vMAJOR.MINOR.PATCH` format. Release installers and signed updater manifests are published on [GitHub Releases](https://github.com/Stevehunn/soundswap/releases).

## [1.4.3] - 2026-12-07

- Renamed the application to Soundswap across the desktop UI, installer metadata, notifications, tray labels, updater metadata, and documentation.
- Refined profile-change notification placement, navigation and refresh icons, primary-button hover feedback, and the notification-area menu.
- Profile activation now attempts to restore the previous default devices if applying a profile fails partway through.
- Configuration files are saved atomically to reduce the risk of partially written settings.
- Update checks use semantic-version precedence when comparing available releases.
- Centralized release version synchronization across `Cargo.toml`, `Cargo.lock`, and `tauri.conf.json`, with a CI consistency check.
- Profile-change notifications now display the activated profile and the input/output device names.
- Added periodic automatic update checks when the automatic update option is enabled.

## [1.4.2] - 2026-12-05

- Maintenance release. No separate user-facing changes were documented for this release.

## [1.4.1] - 2026-12-05

- Maintenance release. No separate user-facing changes were documented for this release.

## [1.4.0] - 2026-12-01

- Updated application branding and Windows icon assets.
- Unified close controls across the title bar, dialogs, and shortcut settings, including theme-aware icon colors.

## [1.3.7] - 2026-11-30

- Maintenance release focused on internal cleanup and documentation updates; no intentional user-facing behavior changes.

## [1.3.6] - 2026-11-29

- Fixed the main-window close flow so the close dialog is registered before native close requests are intercepted.
- Corrected the Tauri event-listener capability configuration.
- Synchronized the active-profile indicator when a profile is activated through a global or profile shortcut.
- Moved the Options page return action into the page heading.

## [1.3.5] - 2026-11-29

- Improved application startup and profile loading resilience.
- Restored independent loading of the application version.
- Improved language persistence and fallback behavior.
- Added the missing event-listener permission required by the frontend.

## [1.3.4] - 2026-11-29

- Added the Options page update-check action.
- Moved language selection into Options and added operating-system locale detection with English fallback.
- Added a Windows system alert sound when profile-change notifications are enabled.
- Improved profile activation UI refresh and close-event listener registration.

## [1.3.3] - 2026-11-29

- Repaired the Windows release build after removing an unavailable Windows API import.

## [1.3.2] - 2026-11-29

- Improved window behavior, shortcut configuration, and Options navigation.
- Added the native Windows window frame for reliable dragging and system controls.

## [1.3.1] - 2026-11-28

- Polished profile dialogs and keyboard shortcut controls.
- Added profile activation status feedback and refined the Options layout.
- Improved close-to-tray and application navigation behavior.

## [1.3.0] - 2026-11-28

- Refreshed the application interface and profile management experience.
- Added appearance and preference controls.

## [1.2.1] - 2026-11-28

- Published the updated Tauri desktop interface and initial profile-management refinements.

## [1.1.0] - 2026-11-28

- Added persistent audio profiles and tray-based profile access.
- Expanded application preferences and shortcut integration.

## [1.0.0] - 2026-11-28

- First signed Windows MSI release with the Tauri updater manifest.
- Included Windows audio device discovery and switching, persistent configuration, system tray integration, global shortcuts, and signed in-app updates.