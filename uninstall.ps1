<#
.SYNOPSIS
    Remove the peak-hours badge plugin from a DeepSeek Harness profile.

.DESCRIPTION
    Reverses install.ps1: drops the plugin's patch block from cordis.patch.yml,
    removes the @local/dsh-peak-hours dependency from the profile package.json,
    and deletes the profile's node_modules link. The plugin folder itself is not
    touched.

.PARAMETER Profile
    Profile name under the DSH home (default: DSH_PROFILE or "desktop").
#>
[CmdletBinding()]
param(
    [string]$Profile = $(if ([string]::IsNullOrEmpty($env:DSH_PROFILE)) { 'desktop' } else { $env:DSH_PROFILE })
)

$ErrorActionPreference = 'Stop'

$packageName = '@local/dsh-peak-hours'
$linkName = 'dsh-peak-hours'

$dshHome = $env:DSH_HOME
if ([string]::IsNullOrEmpty($dshHome)) { $dshHome = Join-Path $env:USERPROFILE '.dsh' }
$profileDir = Join-Path $dshHome (Join-Path 'profiles' $Profile)
if (-not (Test-Path $profileDir)) { throw "DSH profile not found: $profileDir" }

$patchPath = Join-Path $profileDir 'cordis.patch.yml'
$packagePath = Join-Path $profileDir 'package.json'
$linkPath = Join-Path (Join-Path $profileDir 'node_modules\@local') $linkName

$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Utf8NoBom {
    param([string]$Path, [string]$Text)
    [System.IO.File]::WriteAllText($Path, $Text, $utf8)
}

Write-Host "profile : $profileDir"

# ---- patch block -----------------------------------------------------------
if (Test-Path $patchPath) {
    $text = [System.IO.File]::ReadAllText($patchPath)
    $block = '(?ms)^[ \t]*# >>> dsh-peak-hours \(managed by install\.ps1\)\r?\n.*?^[ \t]*# <<< dsh-peak-hours\r?\n?'
    $updated = [regex]::Replace($text, $block, '')
    if ($updated -ne $text) {
        Write-Utf8NoBom -Path $patchPath -Text $updated
        Write-Host 'patched : cordis.patch.yml (- dsh-peak-hours)'
    } else {
        Write-Host 'patched : cordis.patch.yml (block not present)'
    }
}

# ---- dependency entry ------------------------------------------------------
if (Test-Path $packagePath) {
    $package = [System.IO.File]::ReadAllText($packagePath) | ConvertFrom-Json
    $deps = $package.PSObject.Properties['dependencies']
    if ($null -ne $deps -and $null -ne $deps.Value.PSObject.Properties[$packageName]) {
        $deps.Value.PSObject.Properties.Remove($packageName)
        Write-Utf8NoBom -Path $packagePath -Text ($package | ConvertTo-Json -Depth 20)
        Write-Host "depends : removed $packageName"
    } else {
        Write-Host "depends : $packageName not declared"
    }
}

# ---- profile link ----------------------------------------------------------
if (Test-Path $linkPath) {
    $item = Get-Item $linkPath -Force
    if ($item.LinkType -eq 'Junction') {
        # Directory.Delete on a junction removes the link itself, not its target.
        [System.IO.Directory]::Delete($linkPath)
    } else {
        throw "$linkPath is not a junction; remove it manually"
    }
    Write-Host "unlinked: $linkPath"
} else {
    Write-Host "unlinked: $linkPath (not present)"
}

Write-Host ''
Write-Host 'Removed. Reload the GUI (Ctrl+R) or restart DeepSeek Harness to drop the badge.'
