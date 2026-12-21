# Soundswap

Soundswap is a lightweight Windows desktop application for switching default audio input and output devices. It is built with Rust and Tauri 2.

[![Latest release](https://img.shields.io/github/v/release/Stevehunn/soundswap)](https://github.com/Stevehunn/soundswap/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Latest version:** [v1.4.3](https://github.com/Stevehunn/soundswap/releases/tag/v1.4.3)  
**Platform:** Windows 10 and Windows 11 (x64)

## Features

- Discover active Windows playback and recording endpoints.
- Switch the default input and output devices.
- Create, edit, activate, and delete audio profiles.
- Assign an optional global keyboard shortcut to each profile.
- Configure global shortcuts for showing/hiding the window and cycling profiles.
- Keep the application available from the Windows notification area (system tray).
- Start with Windows, optionally hidden in the background.
- Choose English, French, Spanish, German, or Italian; the initial language follows the operating-system locale when supported, with English as the fallback.
- Choose dark, light, or custom application colors.
- Receive an in-app notification and a Windows system sound when a profile is activated (when notifications are enabled).
- Check for releases manually or automatically, then install signed updates from within the application.
- Configure what happens when the window close button is pressed: hide to the tray, quit, or cancel.

## Download

Download the latest signed Windows MSI installer from the [GitHub Releases page](https://github.com/Stevehunn/soundswap/releases/latest).

The release contains:
- `<app-name>_<version>_x64_en-US.msi` — Windows installer.
- `<app-name>_<version>_x64_en-US.msi.sig` — Minisign signature used by the Tauri updater.
- `latest.json` — updater manifest.

## Development

### Requirements

- Windows 10 or Windows 11 (x64).
- Stable Rust toolchain installed with [rustup](https://rustup.rs/).
- Microsoft C++ Build Tools (MSVC toolchain).
- WebView2 Runtime.
- Tauri CLI 2.
- Node.js 22 (only for running the frontend regression tests; it is not required to launch the application).

Install the Tauri CLI:

```powershell
cargo install tauri-cli --version "^2" --locked
```

Clone the repository and run commands from its root:

```powershell
git clone https://github.com/Stevehunn/soundswap.git
cd soundswap

# Run the desktop application in development mode
cargo tauri dev

# Check all targets
cargo check --all-targets

# Run the Rust tests
cargo test --all-targets

# Run the frontend regression tests
node --test tests/frontend/*.test.cjs

# Check that application versions are synchronized
./scripts/sync-version.ps1 -Check

# Build the Windows application and MSI
cargo tauri build
```

The application frontend is a static HTML/CSS/JavaScript interface in `src-tauri/frontend`. The Tauri application and Windows integration live in `src-tauri/src`; reusable Rust services live in `src/core`.

## Architecture

- **Rust + Tauri 2** — desktop shell, commands, tray integration, notifications, global shortcuts, autostart, and updater.
- **Windows Core Audio / WASAPI** — enumerate playback and capture endpoints.
- **Windows COM policy interface** — set the default endpoint for Console, Multimedia, and Communications roles.
- **Serde JSON** — persist profiles and preferences in the operating system's application configuration directory.
- **Static frontend** — no frontend framework or Node.js build step is required by the current project.

### Frontend JavaScript modules

The frontend uses ordered classic scripts (not ES modules). Keep this order in `index.html`: shared helpers first, feature modules after them, and `events.js` last so native listeners are registered before application state is loaded.

| File | Responsibility |
| --- | --- |
| `i18n.js` | English, French, Spanish, German, and Italian translation dictionaries |
| `js/core.js` | Shared configuration state, translation lookup, Tauri bridge and status messages |
| `js/diagnostics.js` | Local diagnostic events, log display and export |
| `js/audio-devices.js` | Audio endpoint discovery, refresh and default-device selection |
| `js/theme.js` | Theme selection, custom colors and persistence |
| `js/updater.js` | Update checks and signed update installation |
| `js/window.js` | Window controls, close flow and page navigation |
| `js/shortcuts.js` | Keyboard shortcut capture and persistence |
| `js/profiles.js` | Profile list rendering, reordering, activation and feedback |
| `js/profile-groups.js` | Profile group management and collapsed-state persistence |
| `js/profile-editor.js` | Profile creation, editing, deletion and emoji selection |
| `js/profile-import-export.js` | Versioned profile JSON import, export and merge |
| `js/profile-backups.js` | Automatic profile backup listing, restoration and export |
| `js/configuration.js` | Startup preference, language, version and configuration loading |
| `js/profile-activation-sync.js` | Synchronization of profile activation events with the UI |
| `js/events.js` | Native event registration and application startup |

All scripts share the page's global scope. When adding a module, place shared helpers in `core.js`, preserve dependency order, and avoid defining application-wide helpers inside an unrelated feature module.

### Audio endpoint identifiers

Windows endpoint IDs are opaque identifiers. Profiles persist `AudioDevice.hardware_id`; do not derive an ID from the friendly device name, because names are not guaranteed to be unique.

Changing the default endpoint uses the COM `IPolicyConfig` interface through `com-policy-config`. This interface is not a documented public Windows contract and may need adjustments after Windows updates.

## Automated builds and releases

GitHub Actions runs **Build & Test** for pushes to `main` and pull requests targeting `main`. It validates version consistency with `scripts/sync-version.ps1 -Check`, runs frontend and Rust tests, and builds the application; it does not publish an installer.

To publish a signed release, push a new semantic version tag such as `vX.Y.Z`:

```bash
git checkout main
git pull --ff-only origin main
git tag vX.Y.Z
git push origin vX.Y.Z
```

The release workflow runs `scripts/sync-version.ps1 -Version <version>` using the version parsed from the tag. The script synchronizes `Cargo.toml`, `Cargo.lock`, and `tauri.conf.json` in the temporary GitHub Actions runner workspace; these edits are not committed back to `main`. The workflow then builds the MSI, signs updater artifacts, generates `latest.json`, and publishes the MSI, signature, and manifest to GitHub Releases. The current bundle target is Windows x64 MSI only. See the [release and upgrade guide](docs/RELEASING.md) for the operator checklist, version-script usage, signing-key handling, and Windows smoke tests.

The workflow requires these repository secrets under **Settings → Secrets and variables → Actions**:

- `TAURI_SIGNING_PRIVATE_KEY` — the complete Tauri updater private key.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — the key password, or an empty secret if the key has no password.

**Never commit, publish, or paste the private signing key into an issue or pull request.** Keep a secure backup: losing the key prevents future updates from being signed for existing installations.

## Validation notes

CI verifies Rust compilation and unit tests on a Windows runner. It cannot fully validate behavior with every audio driver, third-party global shortcut, Windows notification setting, or notification-area configuration. Test those interactions on a real Windows 10/11 machine before considering a release fully validated.

## Performance

See [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for the source-level review and the initial, informal Windows observations. The recorded timings and resource figures are approximate observations from one machine, not controlled benchmarks or performance guarantees.

## License

This project is distributed under the [MIT License](LICENSE).
