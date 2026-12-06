# Windows release and upgrade guide

This guide describes the release process implemented by `.github/workflows/release.yml` and the checks that still require a real Windows machine.

## What the workflows do

| Workflow | Trigger | What it verifies or produces |
| --- | --- | --- |
| **Build & Test** | Push to `main`, or pull request targeting `main` | Frontend regression tests, Rust formatting, Clippy, Rust checks/tests, and a Windows release-mode Cargo build. A passing run does **not** create an MSI or publish an artifact. |
| **Build & Release** | Push a tag matching `v*` | Validates the updater private-key secret, synchronizes the Cargo and Tauri versions from the tag in the runner workspace, builds the signed MSI updater artifacts, creates `latest.json`, and publishes the MSI, signature, and manifest to GitHub Releases. |

The Tauri bundle is currently configured for **Windows x64 MSI only**. Do not expect an NSIS installer or a CI artifact from Build & Test.

## Before creating a release tag

1. Merge the intended changes into `main`.
2. Confirm the latest **Build & Test** run on `main` is successful.
3. Review the user-facing changes and update `CHANGELOG.md`.
4. Choose a new semantic version tag (for example, `vX.Y.Z`). Do not reuse an existing tag or release.
5. Confirm the two Actions secrets exist under **Settings → Secrets and variables → Actions**:
   - `TAURI_SIGNING_PRIVATE_KEY`: the Tauri updater private key.
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password; it may be an empty secret only if the key was created without a password.
6. Confirm the public updater key in `tauri.conf.json` still corresponds to the private key stored in GitHub Actions. The private key must never be committed or shared.

The release workflow extracts the version from the tag and runs `scripts/sync-version.ps1 -Version <version>`. The script synchronizes `Cargo.toml`, `Cargo.lock`, and `tauri.conf.json` only in the temporary runner workspace. It does not commit those version edits back to `main`.

To check the current checkout locally, run:

```powershell
./scripts/sync-version.ps1 -Check
```

To deliberately change all three version files in a development branch, run the script with the desired numeric version, then commit the resulting changes:

```powershell
./scripts/sync-version.ps1 -Version 1.4.3
./scripts/sync-version.ps1 -Check
```

Replace `1.4.3` with the intended version. This manual update is optional for the normal tag-based release: the release workflow performs the synchronization in its runner automatically.

## Publish

Run these commands from a clean, up-to-date checkout after selecting the new version:

```bash
git checkout main
git pull --ff-only origin main
git tag vX.Y.Z
git push origin vX.Y.Z
```

Replace both occurrences of `vX.Y.Z` with the same intended semantic version, for example `v1.4.3`. Pushing the tag starts **Build & Release**. Do not create another tag to retry a failed run; inspect and correct the failed workflow first, then use the repository's approved tag/release recovery procedure.

## Verify the published release

Wait for **Build & Release** to complete successfully, then open the corresponding GitHub Release and verify all of the following:

- The release tag and displayed version are the intended version.
- Exactly the expected x64 MSI installer is attached.
- The matching `.msi.sig` file is attached.
- `latest.json` is attached.
- The manifest version matches the tag without the leading `v`.
- The manifest's Windows x64 entry points to the MSI asset for that same tag and includes the generated signature.

The workflow itself checks that the MSI and its signature exist before publishing. The checks above are a release-operator verification of the published assets; a green Build & Test run alone is not evidence that a release was published.

## Windows installation and upgrade smoke test

Perform this test on a Windows 10/11 x64 machine or, preferably, a disposable VM. Keep a separate backup of user data before testing.

1. Install the currently published MSI and launch Soundswap.
2. Create at least one audio profile and change a preference. Confirm that both survive closing and reopening the application.
3. Check that the application can enumerate the machine's audio devices and activate a profile.
4. With the application running, use **Check for updates** when a newer signed release is available. Confirm that the update installs and the new version launches.
5. Also test the direct MSI upgrade path when appropriate: close Soundswap, run the newer MSI, then launch the application.
6. After either upgrade path, confirm the expected version is shown and that existing profiles and preferences remain available.
7. Record the Windows version, previous version, new version, installation path, and any errors. Do not report the upgrade as verified if it was not tested on Windows.

Soundswap stores its configuration in the application configuration directory resolved by Tauri; the configuration file is named `soundswap_config.json`. Back up that file (or the containing application configuration directory) before an upgrade test. Do not delete the configuration directory as part of routine upgrade troubleshooting.

## Signing-key continuity and recovery

- Keep the updater private key and its password in GitHub Actions secrets only.
- Keep a secure offline backup under the project's key-management policy.
- Keep the public key in `tauri.conf.json` aligned with the private key used to sign releases.
- Do not rotate or replace the signing key casually: already-installed clients trust the configured public key and will reject updates signed by an unrelated key.
- If the private key is lost or the public/private pair no longer matches, stop release publication and resolve the signing-key recovery plan before publishing another updater release.

## Scope and limitations

- The current release workflow publishes an MSI, its updater signature, and `latest.json`; it does not publish an NSIS installer.
- Build & Test compiles the application but does not package or retain an installer artifact.
- Automated CI does not exercise installation, in-place upgrade, Windows audio drivers, notifications, or the updater end-to-end on a user's machine.
- A successful workflow is necessary but does not replace the Windows smoke test above.
