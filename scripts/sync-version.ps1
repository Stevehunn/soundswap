param(
    [string]$Version,
    [switch]$Check
)

$ErrorActionPreference = "Stop"

$cargoPath = Join-Path $PSScriptRoot "..\Cargo.toml"
$lockPath = Join-Path $PSScriptRoot "..\Cargo.lock"
$tauriPath = Join-Path $PSScriptRoot "..\tauri.conf.json"

if ($Check -and $PSBoundParameters.ContainsKey("Version")) {
    throw "Use either -Check or -Version, not both."
}
if (-not $Check -and -not $PSBoundParameters.ContainsKey("Version")) {
    throw "Specify -Version <semver> to update files, or -Check to validate them."
}

$versionPattern = '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?
if (-not $Check -and $Version -notmatch $versionPattern) {
    throw "Version '$Version' is not a supported semantic version."
}

foreach ($path in @($cargoPath, $lockPath, $tauriPath)) {
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Required version file was not found: '$path'."
    }
}

$cargoContent = [System.IO.File]::ReadAllText($cargoPath)
$lockContent = [System.IO.File]::ReadAllText($lockPath)
$tauriContent = [System.IO.File]::ReadAllText($tauriPath)

$cargoPattern = '(?ms)(^\[package\]\s*\r?\n.*?^\s*version\s*=\s*")([^"]+)(")'
$lockPattern = '(?ms)(^\[\[package\]\]\s*\r?\n(?:(?!^\[\[package\]\]).)*?^name\s*=\s*"soundswap"\s*\r?\nversion\s*=\s*")([^"]+)(")'
$tauriPattern = '(?m)^([ \t]*"version"[ \t]*:[ \t]*")([^"]+)(")(,?)[ \t]*\r?$'

$cargoMatches = [regex]::Matches($cargoContent, $cargoPattern)
$lockMatches = [regex]::Matches($lockContent, $lockPattern)
$tauriMatches = [regex]::Matches($tauriContent, $tauriPattern)

if ($cargoMatches.Count -ne 1) {
    throw "Expected exactly one package version in Cargo.toml; found $($cargoMatches.Count)."
}
if ($lockMatches.Count -ne 1) {
    throw "Expected exactly one soundswap package version in Cargo.lock; found $($lockMatches.Count)."
}
if ($tauriMatches.Count -ne 1) {
    throw "Expected exactly one top-level version property in tauri.conf.json; found $($tauriMatches.Count)."
}

$currentCargoVersion = $cargoMatches[0].Groups[2].Value
$currentLockVersion = $lockMatches[0].Groups[2].Value
$currentTauriVersion = $tauriMatches[0].Groups[2].Value

if ($Check) {
    if (($currentCargoVersion -ne $currentLockVersion) -or
        ($currentCargoVersion -ne $currentTauriVersion)) {
        throw "Version mismatch: Cargo.toml=$currentCargoVersion, Cargo.lock=$currentLockVersion, tauri.conf.json=$currentTauriVersion."
    }
    if ($currentCargoVersion -notmatch $versionPattern) {
        throw "The synchronized version '$currentCargoVersion' is not a supported semantic version."
    }
    Write-Host "Version files are synchronized: $currentCargoVersion"
    exit 0
}

$cargoUpdated = [regex]::Replace(
    $cargoContent,
    $cargoPattern,
    [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        return $match.Groups[1].Value + $Version + $match.Groups[3].Value
    },
    1
)
$lockUpdated = [regex]::Replace(
    $lockContent,
    $lockPattern,
    [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        return $match.Groups[1].Value + $Version + $match.Groups[3].Value
    },
    1
)
$tauriUpdated = [regex]::Replace(
    $tauriContent,
    $tauriPattern,
    [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        return $match.Groups[1].Value + $Version + $match.Groups[3].Value + $match.Groups[4].Value
    },
    1
)

[System.IO.File]::WriteAllText($cargoPath, $cargoUpdated, [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($lockPath, $lockUpdated, [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($tauriPath, $tauriUpdated, [System.Text.UTF8Encoding]::new($false))

Write-Host "Updated Cargo.toml, Cargo.lock and tauri.conf.json to version $Version."

if (-not $Check -and $Version -notmatch $versionPattern) {
    throw "Version '$Version' is not a supported semantic version."
}

foreach ($path in @($cargoPath, $lockPath, $tauriPath)) {
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Required version file was not found: '$path'."
    }
}

$cargoContent = [System.IO.File]::ReadAllText($cargoPath)
$lockContent = [System.IO.File]::ReadAllText($lockPath)
$tauriContent = [System.IO.File]::ReadAllText($tauriPath)

$cargoPattern = '(?ms)(^\[package\]\s*\r?\n.*?^\s*version\s*=\s*")([^"]+)(")'
$lockPattern = '(?ms)(^\[\[package\]\]\s*\r?\n(?:(?!^\[\[package\]\]).)*?^name\s*=\s*"soundswap"\s*\r?\nversion\s*=\s*")([^"]+)(")'
$tauriPattern = '(?m)^([ \t]*"version"[ \t]*:[ \t]*")([^"]+)(")(,?)[ \t]*\r?$'

$cargoMatches = [regex]::Matches($cargoContent, $cargoPattern)
$lockMatches = [regex]::Matches($lockContent, $lockPattern)
$tauriMatches = [regex]::Matches($tauriContent, $tauriPattern)

if ($cargoMatches.Count -ne 1) {
    throw "Expected exactly one package version in Cargo.toml; found $($cargoMatches.Count)."
}
if ($lockMatches.Count -ne 1) {
    throw "Expected exactly one soundswap package version in Cargo.lock; found $($lockMatches.Count)."
}
if ($tauriMatches.Count -ne 1) {
    throw "Expected exactly one top-level version property in tauri.conf.json; found $($tauriMatches.Count)."
}

$currentCargoVersion = $cargoMatches[0].Groups[2].Value
$currentLockVersion = $lockMatches[0].Groups[2].Value
$currentTauriVersion = $tauriMatches[0].Groups[2].Value

if ($Check) {
    if (($currentCargoVersion -ne $currentLockVersion) -or
        ($currentCargoVersion -ne $currentTauriVersion)) {
        throw "Version mismatch: Cargo.toml=$currentCargoVersion, Cargo.lock=$currentLockVersion, tauri.conf.json=$currentTauriVersion."
    }
    if ($currentCargoVersion -notmatch $versionPattern) {
        throw "The synchronized version '$currentCargoVersion' is not a supported semantic version."
    }
    Write-Host "Version files are synchronized: $currentCargoVersion"
    exit 0
}

$cargoUpdated = [regex]::Replace(
    $cargoContent,
    $cargoPattern,
    [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        return $match.Groups[1].Value + $Version + $match.Groups[3].Value
    },
    1
)
$lockUpdated = [regex]::Replace(
    $lockContent,
    $lockPattern,
    [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        return $match.Groups[1].Value + $Version + $match.Groups[3].Value
    },
    1
)
$tauriUpdated = [regex]::Replace(
    $tauriContent,
    $tauriPattern,
    [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        return $match.Groups[1].Value + $Version + $match.Groups[3].Value + $match.Groups[4].Value
    },
    1
)

[System.IO.File]::WriteAllText($cargoPath, $cargoUpdated, [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($lockPath, $lockUpdated, [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($tauriPath, $tauriUpdated, [System.Text.UTF8Encoding]::new($false))

Write-Host "Updated Cargo.toml, Cargo.lock and tauri.conf.json to version $Version."
