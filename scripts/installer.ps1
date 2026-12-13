param(
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$InstallDir = Join-Path $env:LOCALAPPDATA "ClearCell"
$ExeTarget = Join-Path $InstallDir "clearcell.exe"
$SourceExe = Join-Path $PSScriptRoot "..\release\clearcell.exe"

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
$PathEntries = if ($UserPath) { $UserPath -split ";" | Where-Object { $_ -ne "" } } else { @() }

if ($Uninstall) {
  if (Test-Path $InstallDir) {
    Remove-Item -Path $InstallDir -Recurse -Force
    Write-Host "Removed $InstallDir" -ForegroundColor Yellow
  }
  $NewPath = ($PathEntries | Where-Object { $_ -ne $InstallDir }) -join ";"
  [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
  Write-Host "Uninstalled ClearCell successfully." -ForegroundColor Green
  exit 0
}

if (-not (Test-Path $SourceExe)) {
  Write-Host "Building release\clearcell.exe first..." -ForegroundColor Cyan
  Push-Location (Join-Path $PSScriptRoot "..")
  bun run compile:win
  Pop-Location
}

if (-not (Test-Path $InstallDir)) {
  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
}

Copy-Item -Path $SourceExe -Destination $ExeTarget -Force
Write-Host "Installed binary to: $ExeTarget" -ForegroundColor Green

if ($PathEntries -notcontains $InstallDir) {
  $NewPath = ($PathEntries + $InstallDir) -join ";"
  [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
  Write-Host "Added $InstallDir to User PATH." -ForegroundColor Green
} else {
  Write-Host "$InstallDir is already in User PATH." -ForegroundColor DarkGray
}

Write-Host "`nDone! Open a new terminal and run: clearcell myproject.db" -ForegroundColor Cyan