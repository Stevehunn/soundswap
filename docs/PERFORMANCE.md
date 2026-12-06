# Performance review

**Review date:** 2026-12-06  
**Scope:** Static source review plus an initial, informal runtime check on one Windows machine.  
**Important:** The runtime figures below are user-observed approximations, not controlled benchmarks. The machine model, CPU, RAM, Windows build, audio driver, and exact measurement method were not recorded. Do not treat these values as universal performance guarantees.

## Runtime observations (Windows)

The following observations were reported during a manual check on 2026-12-06:

| Scenario | Observation | Notes |
| --- | ---: | --- |
| Application startup | About 1 second | The window appeared almost immediately and the interface was fully loaded in approximately one second. |
| Profile activation | Less than 1 second | The user observed the Windows audio devices changing after activating a different profile. |
| Idle CPU | 0% displayed | Task Manager showed 0% for the Soundswap application and its WebView2 process group at the time of the screenshot. |
| Idle memory | About 99 MB displayed | Task Manager showed 4.8 MB for Soundswap and 94.3 MB for the WebView2 process group. The nested WebView2 child row showed 25.1 MB and is not added again. |

These observations are encouraging for the tested machine and usage scenario. They do not establish cold-start performance across machines, sustained memory behavior, worst-case audio enumeration latency, or performance under load. No optimization is recommended based on this small sample alone.

### How to make the measurements reproducible

For a future comparison, record the Windows version/build, CPU, installed RAM, audio device/driver, Soundswap version, whether the launch is cold or warm, and the measurement method. Repeat each timed operation several times and report the range or median rather than a single estimate. For memory, record the same Task Manager process grouping and wait for startup activity to settle.

## Summary

Soundswap has a relatively small native application stack: Rust/Tauri, a static HTML/CSS/JavaScript frontend, and Windows Core Audio integration. There is no large JavaScript framework or frontend package-install/build pipeline in the current repository.

The main frontend cleanup items identified in the original source review are complete: utility CSS is local, and application JavaScript is split into focused scripts. The initial Windows observations above did not identify an obvious performance problem. Remaining performance questions should be investigated with repeatable measurements before further optimization.

## Findings

### 1. Frontend utility CSS is local

**Location:** `src-tauri/frontend/index.html`, `src-tauri/frontend/utilities.css`

The frontend now loads its utility styles from the local `utilities.css` file. The Tailwind CDN runtime script has been removed; the application no longer needs a network request to load its utility CSS.

**Impact:** This removes a remote startup dependency and makes the utility styling available offline.

**Status:** Completed in the frontend cleanup.

**Maintenance:** Keep `utilities.css` synchronized with utility classes used by the HTML. If new utility classes are introduced, add their styles locally and verify both themes and narrow window sizes.

### 2. Frontend JavaScript is split into focused scripts

**Location:** `src-tauri/frontend/index.html`, `src-tauri/frontend/js/`

Application JavaScript has been extracted from the HTML document into focused local scripts. The page loads shared helpers first, then feature modules, and `events.js` last. There are no inline application script blocks in `index.html`.

**Impact:** This improves maintainability and reduces the risk of unrelated changes interfering with one another. It is not, by itself, evidence of faster runtime execution.

**Status:** Completed as an incremental refactor.

**Maintenance:** These are classic scripts sharing a global scope, not ES modules. Preserve their order in `index.html`. Keep shared helpers such as translation lookup in `core.js`; register native event listeners before loading configuration and profiles.

### Frontend event and shortcut review

The final source review confirms the following dependency and startup rules:

- `events.js` is the last application script in `index.html`, after every function it calls has been declared.
- The close-request listener is registered before the other native listeners. Rust is told that the listener is ready only after Tauri successfully registers it; if registration fails, the application reports the error and does not ask the native window handler to intercept closing.
- Native event registration completes before `loadAppVersion()` and `loadAppConfiguration()` are started.
- A profile-activation event updates the active-profile marker immediately, then reloads persisted configuration to reconcile the UI with native state.
- Shared translation lookup now lives in `core.js`. Shortcut capture and persistence stay in `shortcuts.js`; profile emoji selection belongs to `profile-editor.js`; custom color controls belong to `theme.js`.

These checks are static source review, not Windows runtime tests. The close dialog, global shortcut delivery while hidden, and profile indicator should still be exercised in the packaged application.

### 3. Embedded application icon

**Location:** `src-tauri/frontend/index.html`

The application logo is embedded as a Base64 data URI in the HTML.

**Impact:** This increases the HTML document size and makes asset replacement awkward. The current payload is not large enough to justify a risky change on its own.

**Priority:** Low.

**Recommended follow-up:** Serve a local optimized PNG/ICO asset from the frontend directory and verify that the same asset is available in development and packaged builds before removing the data URI.

### 4. COM worker thread per audio operation

**Location:** `src/core/audio_service.rs`

Each WASAPI operation initializes a dedicated MTA worker thread, executes the COM operation, then joins the thread. This intentionally avoids COM apartment conflicts when Tauri invokes audio code from threads with a different apartment model.

**Impact:** Thread creation and joining add overhead to each operation. Profile activation also applies output and input defaults sequentially, so it performs separate COM worker operations.

**Priority:** Medium, pending controlled measurement.

**Recommended follow-up:** The initial manual profile-activation observation was under one second, so there is no evidence that this overhead currently harms the user experience. If repeatable profiling shows material overhead on representative Windows machines, consider a persistent audio worker that owns its MTA apartment and processes requests serially. Do not share COM objects across arbitrary Tauri threads or remove the apartment isolation without tests.

### 5. Startup work and update checks

**Location:** `src-tauri/frontend/index.html`, `src-tauri/src/lib.rs`

Startup loads the saved configuration, queries the Windows autostart state, registers event listeners, and optionally checks GitHub for updates. The update request is asynchronous, which avoids intentionally blocking the UI while waiting for GitHub.

**Impact:** Startup still performs several backend calls and can trigger a network request when automatic update checks are enabled.

**Priority:** Low to medium.

**Recommended follow-up:** The initial manual check observed a fully loaded window in about one second. Keep update checks asynchronous and non-blocking. If repeatable cold-start profiling shows a delay, defer nonessential settings checks until after the first profile render. Preserve the current ordering that registers native listeners before loading the UI state.

### 6. Re-rendering the profile list

**Location:** `src-tauri/frontend/index.html`

The profile list is rebuilt with DOM nodes when profiles or the active profile change.

**Impact:** This is simple and safe for the expected small number of user-created profiles. There is no evidence that it is currently a bottleneck.

**Priority:** Low.

**Recommended follow-up:** Keep the implementation unless profiling with a large profile collection demonstrates measurable rendering cost. Avoid premature virtual-list or framework adoption.

## Cleanup completed in this review

- Removed obsolete Tauri configuration generators that could overwrite the active configuration with pre-Tauri-2 settings.
- Removed abandoned batch test scripts that referenced an old local path and outdated project structure.
- Removed the unused tray-plugin prototype, including its backup and unimplemented handlers. The running application uses Tauri's tray API directly.
- Removed stale project-planning/status documents that described the current implementation inaccurately.
- Removed the unused placeholder Rust theme module; theme selection is currently implemented by the frontend and persisted configuration.
- Replaced the Tailwind CDN runtime dependency with local utility CSS.
- Split frontend application code into focused scripts and documented their responsibilities and loading order.
- Updated the project documentation to describe the current architecture and release process.

## Validation still required

The repository's GitHub Actions workflow verifies frontend regression tests, Rust formatting, Clippy, Rust checks/tests, and a release-mode Cargo build on Windows, with a separate Rust dependency audit on Ubuntu. Runtime measurements remain separate from CI.

Suggested future measurements, if a performance regression is reported or an optimization is proposed:

1. Cold launch to first rendered profile list, with network connected and disconnected.
2. Idle working-set memory after startup settles.
3. Time to enumerate input/output endpoints.
4. Time to activate a profile with both input and output changes.
5. UI responsiveness while automatic update checking is in progress.

Record Windows version, CPU, memory, audio driver, build type, and measurement method with every result. Avoid comparing results from different machines as if they were controlled benchmarks.
