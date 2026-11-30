# Performance review

**Review date:** 2026-11-30  
**Scope:** Static source review of the current `main` branch.  
**Important:** This is not a runtime benchmark. No startup-time, memory, CPU, or frame-rate measurements were collected.

## Summary

SoundSwaper already has a relatively small native application stack: Rust/Tauri, a static HTML/CSS/JavaScript frontend, and Windows Core Audio integration. There is no large JavaScript framework or frontend package-install/build pipeline in the current repository.

The main opportunities are reducing external frontend dependencies, separating UI code into maintainable modules, and avoiding unnecessary work during audio operations. None of these should be changed without preserving the current Windows behavior.

## Findings

### 1. External Tailwind CDN dependency

**Location:** `src-tauri/frontend/index.html`

The document loads `https://cdn.tailwindcss.com` from the page head. This creates a network dependency during frontend startup and means some layout utilities are supplied by a remote script rather than the application bundle.

**Impact:** Startup and rendering can depend on network availability and CDN response time. This also makes the UI less deterministic when offline.

**Priority:** High.

**Recommended follow-up:** Replace the runtime CDN script with a locally generated, version-pinned stylesheet. First inventory the Tailwind utility classes currently used by the HTML, generate only the required CSS, and verify the full interface in both themes and at narrow window sizes. Do not simply remove the script: the current markup relies on utility classes for layout.

### 2. Large monolithic frontend document

**Location:** `src-tauri/frontend/index.html`

The HTML document contains the interface markup and a substantial amount of application JavaScript. The frontend is currently small enough to work, but changes to profile management, dialogs, settings, shortcuts, and event handling all touch the same file.

**Impact:** The main cost today is maintainability and regression risk rather than proven runtime slowness. It also makes targeted testing and caching individual scripts harder.

**Priority:** Medium.

**Recommended follow-up:** Split the frontend into small local modules (for example: Tauri bridge, profile rendering, settings, dialogs, and startup). Keep a single explicit startup sequence and register native event listeners before loading state. Avoid adding a framework solely to split the file.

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

**Priority:** Medium, pending measurement.

**Recommended follow-up:** Measure device enumeration and profile activation on representative Windows machines first. If this overhead is material, consider a persistent audio worker that owns its MTA apartment and processes requests serially. Do not share COM objects across arbitrary Tauri threads or remove the apartment isolation without tests.

### 5. Startup work and update checks

**Location:** `src-tauri/frontend/index.html`, `src-tauri/src/lib.rs`

Startup loads the saved configuration, queries the Windows autostart state, registers event listeners, and optionally checks GitHub for updates. The update request is asynchronous, which avoids intentionally blocking the UI while waiting for GitHub.

**Impact:** Startup still performs several backend calls and can trigger a network request when automatic update checks are enabled.

**Priority:** Low to medium.

**Recommended follow-up:** Keep update checks asynchronous and non-blocking. If startup profiling shows a delay, defer nonessential settings checks until after the first profile render. Preserve the current ordering that registers native listeners before loading the UI state.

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

The repository's GitHub Actions workflow should verify compilation and unit tests for the cleanup. Runtime performance must be measured separately on Windows.

Suggested future measurements:

1. Cold launch to first rendered profile list, with network connected and disconnected.
2. Idle working-set memory after startup settles.
3. Time to enumerate input/output endpoints.
4. Time to activate a profile with both input and output changes.
5. UI responsiveness while automatic update checking is in progress.

Record Windows version, CPU, memory, audio driver, build type, and measurement method with every result. Avoid comparing results from different machines as if they were controlled benchmarks.
