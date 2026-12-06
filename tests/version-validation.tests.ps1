param()

$ErrorActionPreference = "Stop"

$repositoryRoot = Join-Path $PSScriptRoot ".."
$sourceScript = Join-Path $repositoryRoot "scripts/sync-version.ps1"
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("soundswap-version-tests-" + [guid]::NewGuid().ToString("N"))
$scriptsDirectory = Join-Path $tempRoot "scripts"
$testScript = Join-Path $scriptsDirectory "sync-version.ps1"

function Reset-Fixture {
    param([string]$Version)

    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }

    New-Item -ItemType Directory -Path $scriptsDirectory -Force | Out-Null
    Copy-Item -LiteralPath $sourceScript -Destination $testScript

    [System.IO.File]::WriteAllText(
        (Join-Path $tempRoot "Cargo.toml"),
        "[package]`nname = `"soundswap`"`nversion = `"$Version`"`n",
        [System.Text.UTF8Encoding]::new($false)
    )
    [System.IO.File]::WriteAllText(
        (Join-Path $tempRoot "Cargo.lock"),
        "[[package]]`nname = `"soundswap`"`nversion = `"$Version`"`n",
        [System.Text.UTF8Encoding]::new($false)
    )
    [System.IO.File]::WriteAllText(
        (Join-Path $tempRoot "tauri.conf.json"),
        "{`n  `"version`": `"$Version`"`n}`n",
        [System.Text.UTF8Encoding]::new($false)
    )
}

function Assert-Throws {
    param(
        [scriptblock]$Action,
        [string]$Description
    )

    $threw = $false
    try {
        & $Action
    }
    catch {
        $threw = $true
    }

    if (-not $threw) {
        throw "Expected failure: $Description"
    }
}

$validVersions = @(
    "0.0.0",
    "1.2.3",
    "1.2.3-alpha",
    "1.2.3-alpha.1",
    "1.2.3-0",
    "1.2.3+build.007",
    "1.2.3-alpha+build.5",
    "10.20.30-rc.1+build-42"
)

$invalidVersions = @(
    "01.2.3",
    "1.02.3",
    "1.2.03",
    "1.2",
    "1.2.3-",
    "1.2.3+",
    "1.2.3-alpha..1",
    "1.2.3-01",
    "1.2.3+build..2",
    "v1.2.3",
    "1.2.3 ",
    "1.2.3`n"
)

try {
    foreach ($version in $validVersions) {
        Reset-Fixture -Version "1.0.0"
        & $testScript -Version $version
        & $testScript -Check

        foreach ($fileName in @("Cargo.toml", "Cargo.lock", "tauri.conf.json")) {
            $fileContent = [System.IO.File]::ReadAllText((Join-Path $tempRoot $fileName))
            if ($fileContent -notmatch [regex]::Escape($version)) {
                throw "Version '$version' was not written to $fileName."
            }
        }
    }

    foreach ($version in $invalidVersions) {
        Reset-Fixture -Version "1.0.0"
        $before = @{}
        foreach ($fileName in @("Cargo.toml", "Cargo.lock", "tauri.conf.json")) {
            $before[$fileName] = [System.IO.File]::ReadAllText((Join-Path $tempRoot $fileName))
        }

        Assert-Throws -Description "reject invalid version '$version'" -Action {
            & $testScript -Version $version
        }

        foreach ($fileName in @("Cargo.toml", "Cargo.lock", "tauri.conf.json")) {
            $after = [System.IO.File]::ReadAllText((Join-Path $tempRoot $fileName))
            if ($after -ne $before[$fileName]) {
                throw "Invalid version '$version' unexpectedly modified $fileName."
            }
        }
    }

    Reset-Fixture -Version "01.2.3"
    Assert-Throws -Description "reject invalid version already present in version files" -Action {
        & $testScript -Check
    }

    Reset-Fixture -Version "1.2.3"
    [System.IO.File]::WriteAllText(
        (Join-Path $tempRoot "Cargo.lock"),
        "[[package]]`nname = `"soundswap`"`nversion = `"1.2.4`"`n",
        [System.Text.UTF8Encoding]::new($false)
    )
    Assert-Throws -Description "reject mismatched version files" -Action {
        & $testScript -Check
    }

    Write-Host "Version synchronization tests passed: $($validVersions.Count) valid, $($invalidVersions.Count) invalid, plus consistency checks."
}
finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}
