<#
.SYNOPSIS
    Install the peak-hours badge plugin into a DeepSeek Harness profile.

.DESCRIPTION
    The plugin is browser-only: it inserts one Loader row (@local/dsh-peak-hours)
    into the profile's cordis.patch.yml and links this folder into the profile's
    node_modules as @local/dsh-peak-hours, the same layout the DSH plugin manager
    uses for a linked local bundle. No package manager runs, so nothing is
    downloaded and the plugin folder stays the source of truth.

    The profile defaults to the running one (DSH_PROFILE, else "desktop").

.PARAMETER Profile
    Profile name under the DSH home (default: DSH_PROFILE or "desktop").

.EXAMPLE
    .\install.ps1
.EXAMPLE
    .\install.ps1 -Profile web
#>
[CmdletBinding()]
param(
    [string]$Profile = $(if ([string]::IsNullOrEmpty($env:DSH_PROFILE)) { 'desktop' } else { $env:DSH_PROFILE })
)

$ErrorActionPreference = 'Stop'

$repo = $PSScriptRoot
$pluginId = 'ui-peak-hours'
$packageName = '@local/dsh-peak-hours'
$linkName = 'dsh-peak-hours'

$dshHome = $env:DSH_HOME
if ([string]::IsNullOrEmpty($dshHome)) { $dshHome = Join-Path $env:USERPROFILE '.dsh' }
$profileDir = Join-Path $dshHome (Join-Path 'profiles' $Profile)
if (-not (Test-Path $profileDir)) { throw "DSH profile not found: $profileDir" }

$clientEntry = Join-Path $repo 'lib\client.js'
$hostEntry = Join-Path $repo 'lib\index.js'
foreach ($entry in @($clientEntry, $hostEntry)) {
    if (-not (Test-Path $entry)) { throw "plugin file missing: $entry" }
}

$patchPath = Join-Path $profileDir 'cordis.patch.yml'
$packagePath = Join-Path $profileDir 'package.json'
$scopeDir = Join-Path $profileDir 'node_modules\@local'
$linkPath = Join-Path $scopeDir $linkName

# Windows PowerShell 5.1 writes a BOM for -Encoding UTF8, and a BOM makes both
# the profile's package.json and the Loader unable to parse these files.
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Utf8NoBom {
    param([string]$Path, [string]$Text)
    [System.IO.File]::WriteAllText($Path, $Text, $utf8)
}

function Set-Link {
    param([string]$Path, [string]$Target)
    New-Item -ItemType Directory -Path (Split-Path $Path) -Force | Out-Null
    if (Test-Path $Path) {
        $item = Get-Item $Path -Force
        if ($item.LinkType -eq 'Junction') {
            # Directory.Delete on a junction removes the link itself, not its target.
            [System.IO.Directory]::Delete($Path)
        } else {
            throw "$Path exists and is not a junction; remove it manually before installing"
        }
    }
    New-Item -ItemType Junction -Path $Path -Target $Target | Out-Null
    Write-Host "linked  : $Path -> $Target"
}

function Add-PatchBlock {
    param([string]$Key, [string[]]$Lines)
    $begin = "# >>> $Key (managed by install.ps1)"
    $end = "# <<< $Key"
    $text = ''
    if (Test-Path $patchPath) { $text = [System.IO.File]::ReadAllText($patchPath) }
    if ($text -match [regex]::Escape($begin)) {
        Write-Host "patched : cordis.patch.yml ($Key already present)"
        return
    }
    if ($text.Length -gt 0 -and -not $text.EndsWith("`n")) { $text += "`r`n" }
    $text += (@('', $begin) + $Lines + @($end, '')) -join "`r`n"
    Write-Utf8NoBom -Path $patchPath -Text $text
    Write-Host "patched : cordis.patch.yml (+ $Key)"
}

function Set-Dependency {
    param([string]$Name, [string]$Spec)
    $package = [System.IO.File]::ReadAllText($packagePath) | ConvertFrom-Json
    if ($null -eq $package.PSObject.Properties['dependencies']) {
        $package | Add-Member -NotePropertyName dependencies -NotePropertyValue ([pscustomobject]@{}) -Force
    }
    $package.dependencies | Add-Member -NotePropertyName $Name -NotePropertyValue $Spec -Force
    Write-Utf8NoBom -Path $packagePath -Text ($package | ConvertTo-Json -Depth 20)
    Write-Host "depends : $Name -> $Spec"
}

Write-Host "profile : $profileDir"

# Keep a copy of the two files this script rewrites, next to the plugin.
$backupDir = Join-Path $repo (Join-Path '.backup' (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
foreach ($file in @($patchPath, $packagePath)) {
    if (Test-Path $file) { Copy-Item -LiteralPath $file -Destination (Join-Path $backupDir ([System.IO.Path]::GetFileName($file))) }
}
Write-Host "backup  : $backupDir"

Set-Link -Path $linkPath -Target $repo
Add-PatchBlock -Key 'dsh-peak-hours' -Lines @(
    '- insert:',
    "    - id: $pluginId",
    "      name: `"$packageName`""
)
Set-Dependency -Name $packageName -Spec "link:$repo"

Write-Host ''
Write-Host 'Installed. The badge appears in the composer toolbar, right of the input,'
Write-Host 'once the Host has recomposed:'
Write-Host '  - the running GUI usually picks the new row up through HMR within a second;'
Write-Host '  - a page reload (Ctrl+R) shows it for sure;'
Write-Host '  - if neither works, restart DeepSeek Harness.'
Write-Host ''
Write-Host "Uninstall with: $(Join-Path $repo 'uninstall.ps1') -Profile $Profile"
