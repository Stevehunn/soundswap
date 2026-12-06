param(
    [string]$Version,
    [switch]$Check
)

$ErrorActionPreference = "Stop"

$cargoPath = Join-Path $PSScriptRoot "..\Cargo.toml"
$tauriPath = Join-Path $PSScriptRoot "..\tauri.conf.json"

if ($Check -and $PSBoundParameters.ContainsKey("Version")) {
    throw "Use either -Check or -Version, not both."
}
if (-not $Check -and -not $PSBoundParameters.ContainsKey("Version")) {
    throw "Specify -Version <semver> to update files, or -Check to validate them."
}

$versionPattern = '^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$'
if (-not $Check -and $Version -notmatch $versionPattern) {
    throw "Version '$Version' is not a supported semantic version."
}

if (-not (Test-Path -LiteralPath $cargoPath)) {
    throw "Cargo.toml was not found at '$cargoPath'."
}
if (-not (Test-Path -LiteralPath $tauriPath)) {
    throw "tauri.conf.json was not found at '$tauriPath'."
}

$cargoContent = [System.IO.File]::ReadAllText($cargoPath)
$tauriContent = [System.IO.File]::ReadAllText($tauriPath)

$cargoPattern = '(?ms)(^\[package\]\s*\r?\n.*?^\s*version\s*=\s*")[^"]+(")'
$cargoMatches = [regex]::Matches($cargoContent, $cargoPattern)
if ($cargoMatches.Count -ne 1) {
    throw "Expected exactly one package version in Cargo.toml; found $($cargoMatches.Count)."
}

$tauriPattern = '(?m)^([ \t]*"version"[ \t]*:[ \t]*")[^"]+(")(,?)[ \t]*
$tauriMatches = [regex]::Matches($tauriContent, $tauriPattern)
if ($tauriMatches.Count -ne 1) {
    throw "Expected exactly one top-level version property in tauri.conf.json; found $($tauriMatches.Count)."
}

$currentCargoVersion = $cargoMatches[0].Groups[0].Value
$currentCargoVersion = [regex]::Match($currentCargoVersion, '"([^"]+)"').Groups[1].Value
$currentTauriVersion = $tauriMatches[0].Groups[1].Value
$currentTauriVersion = [regex]::Match($tauriMatches[0].Value, '"([^"]+)"').Groups[1].Value

if ($Check) {
    if ($currentCargoVersion -ne $currentTauriVersion) {
        throw "Version mismatch: Cargo.toml is $currentCargoVersion but tauri.conf.json is $currentTauriVersion."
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
        return $match.Groups[1].Value + $Version + $match.Groups[2].Value
    },
    1
)
$tauriUpdated = [regex]::Replace(
    $tauriContent,
    $tauriPattern,
    [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        return $match.Groups[1].Value + $Version + $match.Groups[2].Value + $match.Groups[3].Value
    },
    1
)

[System.IO.File]::WriteAllText($cargoPath, $cargoUpdated, [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($tauriPath, $tauriUpdated, [System.Text.UTF8Encoding]::new($false))

Write-Host "Updated Cargo.toml and tauri.conf.json to version $Version."

$tauriMatches = [regex]::Matches($tauriContent, $tauriPattern)
if ($tauriMatches.Count -ne 1) {
    throw "Expected exactly one top-level version property in tauri.conf.json; found $($tauriMatches.Count)."
}

$currentCargoVersion = $cargoMatches[0].Groups[0].Value
$currentCargoVersion = [regex]::Match($currentCargoVersion, '"([^"]+)"').Groups[1].Value
$currentTauriVersion = $tauriMatches[0].Groups[1].Value
$currentTauriVersion = [regex]::Match($tauriMatches[0].Value, '"([^"]+)"').Groups[1].Value

if ($Check) {
    if ($currentCargoVersion -ne $currentTauriVersion) {
        throw "Version mismatch: Cargo.toml is $currentCargoVersion but tauri.conf.json is $currentTauriVersion."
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
        return $match.Groups[1].Value + $Version + $match.Groups[2].Value
    },
    1
)
$tauriUpdated = [regex]::Replace(
    $tauriContent,
    $tauriPattern,
    [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        return $match.Groups[1].Value + $Version + $match.Groups[2].Value
    },
    1
)

[System.IO.File]::WriteAllText($cargoPath, $cargoUpdated, [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($tauriPath, $tauriUpdated, [System.Text.UTF8Encoding]::new($false))

Write-Host "Updated Cargo.toml and tauri.conf.json to version $Version."
