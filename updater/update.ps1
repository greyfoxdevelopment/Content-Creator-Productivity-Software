# Video Workflow Planner 2.1.2 -> Foxy Management 2.1.3 updater. Plain ASCII so Windows PowerShell 5.1 reads it correctly.
param(
  [string]$SourcePath,
  [switch]$Yes,          # answer yes to safety questions (never launches the installer)
  [switch]$SkipInstall,  # testing: do not run npm ci
  [switch]$SkipBuild     # testing: do not build the installer
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
if (-not $SourcePath) { $SourcePath = Split-Path -Parent $here }
$SourcePath = (Resolve-Path -LiteralPath $SourcePath).Path
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$log = Join-Path $here "update-$stamp.log"
$onWindows = $env:OS -eq 'Windows_NT'

function Say($text) { Write-Host $text; Add-Content -LiteralPath $log -Value $text }
function Stop-Update($text) { Say "STOPPED: $text"; exit 1 }
function Confirm-Step($question) {
  if ($Yes) { Say "$question [auto: yes]"; return $true }
  return ((Read-Host "$question (y/N)") -match '^(y|yes)$')
}
function Join-Rel($base, $rel) { return (Join-Path $base ($rel -replace '/', [IO.Path]::DirectorySeparatorChar)) }
function Get-Sha($file) { return (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower() }
# Ignores Windows/Unix line-ending differences in text files.
function Get-TextSha($file) {
  $bytes = [IO.File]::ReadAllBytes($file)
  if ($file -notmatch '\.png$') {
    $latin = [Text.Encoding]::GetEncoding(28591)
    $bytes = $latin.GetBytes($latin.GetString($bytes).Replace("`r`n", "`n"))
  }
  $sha = [Security.Cryptography.SHA256]::Create()
  return (($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString('x2') }) -join '')
}
function Invoke-Tool($command) {
  Say "> $command"
  Push-Location -LiteralPath $SourcePath
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if ($onWindows) { & cmd.exe /d /c "$command 2>&1" | ForEach-Object { Say "$_" } }
    else { & /bin/sh -c "$command 2>&1" | ForEach-Object { Say "$_" } }
    $code = $LASTEXITCODE
  } finally { $ErrorActionPreference = $previous; Pop-Location }
  if ($code -ne 0) { throw "'$command' failed with exit code $code." }
}

Say "Foxy Management 2.1.3 updater"
Say "Project folder: $SourcePath"

# ---------- 1. compatibility ----------
$pkgFile = Join-Path $SourcePath 'package.json'
if (-not (Test-Path -LiteralPath $pkgFile)) { Stop-Update "No package.json here. Put the 2.1.3 folder INSIDE your project folder." }
$pkg = Get-Content -LiteralPath $pkgFile -Raw | ConvertFrom-Json
if ($pkg.name -ne 'video-workflow-planner' -or $pkg.build.appId -ne 'com.local.videoworkflowplanner') { Stop-Update "This is not the Video Workflow Planner project (name or appId differ)." }
if ($pkg.version -ne '2.1.2' -and $pkg.version -ne '2.1.3') { Stop-Update "Unsupported source version $($pkg.version)." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Stop-Update "Node.js was not found. Install Node.js 22 LTS or newer from nodejs.org." }
$nodeVersion = (& node -v).TrimStart('v')
if ([int]($nodeVersion.Split('.')[0]) -lt 22) { Stop-Update "Node.js 22 or newer is required (found $nodeVersion)." }
if ($onWindows -and (Get-Process -Name 'Video Workflow Planner','Foxy Management' -ErrorAction SilentlyContinue)) { Stop-Update "Close the app first (also from the tray), then run this again." }

# ---------- 2. integrity of the update itself ----------
$manifest = Get-Content -LiteralPath (Join-Path $here 'manifest.json') -Raw | ConvertFrom-Json
$payload = Join-Path $here 'updated-files'
foreach ($f in $manifest.files) {
  $file = Join-Rel $payload $f.path
  if (-not (Test-Path -LiteralPath $file)) { Stop-Update "Update package is incomplete: $($f.path). Extract 2.1.3.zip again." }
  if ((Get-Sha $file) -ne $f.sha256) { Stop-Update "Update package is damaged: $($f.path). Extract 2.1.3.zip again." }
}
Say "Update package verified ($($manifest.files.Count) files)."

# ---------- 3. what is already there ----------
$pending = @()
$modified = @()
foreach ($f in $manifest.files) {
  $target = Join-Rel $SourcePath $f.path
  if (-not (Test-Path -LiteralPath $target)) { $pending += $f; continue }
  $now = Get-TextSha $target
  if ($now -eq $f.textSha256) { continue }
  $pending += $f
  if ($pkg.version -eq '2.1.3' -or ($f.originalSha256 -and $now -ne $f.originalSha256)) { $modified += $f.path }
}
if ($pending.Count -eq 0) {
  Say "Version 2.1.3 source is already applied. Nothing to copy."
  if (-not (Confirm-Step "Rebuild the installer anyway?")) { exit 0 }
}
if ($modified.Count -gt 0) {
  Say "These files differ from the original release (your own edits?):"
  $modified | ForEach-Object { Say "  $_" }
  if (-not (Confirm-Step "They will be backed up and replaced. Continue?")) { Stop-Update "Nothing was changed." }
}

# ---------- 4. back up and check the data, before touching anything ----------
$appData = $env:APPDATA
if (-not $appData) { $appData = Join-Path $HOME '.config' }
$dataFile = Join-Path (Join-Path $appData 'Video Workflow Planner') 'planner-data.json'
$dataBackup = $null
if (Test-Path -LiteralPath $dataFile) {
  $dir = Join-Path (Join-Path $here 'backup') "data-$stamp"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $dataBackup = Join-Path $dir 'planner-data.json'
  Copy-Item -LiteralPath $dataFile -Destination $dataBackup
  if ((Get-Sha $dataFile) -ne (Get-Sha $dataBackup)) { Stop-Update "The data backup did not verify. Nothing was changed." }
  Say "Data backed up to $dataBackup"
  $checker = Join-Rel $here 'validation/check-data.js'
  & node $checker $dataBackup
  if ($LASTEXITCODE -ne 0) { Stop-Update "Your data file did not pass the migration check, so nothing was changed. See the message above." }
} else {
  Say "No data file found at $dataFile (that is fine if you have not saved anything yet)."
}

# ---------- 5. back up source ----------
$sourceBackup = Join-Path (Join-Path $here 'backup') "source-$stamp"
New-Item -ItemType Directory -Force -Path $sourceBackup | Out-Null
$added = @()
$saved = @()
$toSave = @($pending | ForEach-Object { $_.path }) + @('package.json', 'package-lock.json') | Select-Object -Unique
foreach ($rel in $toSave) {
  $target = Join-Rel $SourcePath $rel
  if (Test-Path -LiteralPath $target) {
    $copy = Join-Rel $sourceBackup $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $copy) | Out-Null
    Copy-Item -LiteralPath $target -Destination $copy
    if ((Get-Sha $target) -ne (Get-Sha $copy)) { Stop-Update "Source backup did not verify for $rel." }
    $saved += $rel
  } else { $added += $rel }
}
@{ source = $SourcePath; saved = $saved; added = $added } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $sourceBackup 'record.json')
Say "Source backed up to $sourceBackup"

# ---------- 6. apply, install, test, build ----------
try {
  foreach ($f in $pending) {
    $target = Join-Rel $SourcePath $f.path
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
    Copy-Item -LiteralPath (Join-Rel $payload $f.path) -Destination $target -Force
    if ((Get-Sha $target) -ne $f.sha256) { throw "Copy check failed for $($f.path)." }
  }
  Say "Source files updated."
  if (-not $SkipInstall) {
    Invoke-Tool 'npm ci'
    Invoke-Tool 'npm test'
  }
  if (-not $SkipBuild) {
    Invoke-Tool 'npm run dist:installer'
    $built = Join-Path (Join-Path $SourcePath 'dist') 'VideoWorkflowPlanner-Setup-2.1.3.exe'
    if (-not (Test-Path -LiteralPath $built)) { throw "The build finished but the installer is missing." }
  }
} catch {
  Say "ERROR: $($_.Exception.Message)"
  Say "Restoring your original source files..."
  foreach ($rel in $saved) { Copy-Item -LiteralPath (Join-Rel $sourceBackup $rel) -Destination (Join-Rel $SourcePath $rel) -Force }
  foreach ($rel in $added) { $p = Join-Rel $SourcePath $rel; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } }
  # Remove folders the update created, only if they are now empty.
  foreach ($rel in $added) {
    $dir = Split-Path -Parent (Join-Rel $SourcePath $rel)
    while ($dir -and $dir -ne $SourcePath -and (Test-Path -LiteralPath $dir) -and -not (Get-ChildItem -LiteralPath $dir -Force)) {
      Remove-Item -LiteralPath $dir -Force
      $dir = Split-Path -Parent $dir
    }
  }
  Say "Source restored. Your data and installed app were not changed."
  Say "To restore the previous dependencies, run: npm ci"
  Stop-Update "Update failed. Details are in $log"
}
if ($SkipBuild) { Say "Source update finished (build skipped, nothing installed)."; exit 0 }

# ---------- 7. installer ----------
$dist = Join-Path $here 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$installer = Join-Path $dist 'VideoWorkflowPlanner-Setup-2.1.3.exe'
Copy-Item -LiteralPath $built -Destination $installer -Force
Say "Installer built: $installer"
Say "SHA256: $(Get-Sha $installer)"
if ($Yes -or -not (Confirm-Step "Run the installer now to upgrade the installed app?")) {
  Say "The app is NOT installed yet. Run the installer above when you are ready."
  exit 0
}
$run = Start-Process -FilePath $installer -Wait -PassThru
if ($run.ExitCode -ne 0) { Stop-Update "The installer was cancelled or failed (code $($run.ExitCode)). Your data is unchanged." }

# ---------- 8. verify ----------
$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'Foxy Management.lnk'
$public = Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) 'Foxy Management.lnk'
$problem = $false
if ((Test-Path -LiteralPath $link) -or (Test-Path -LiteralPath $public)) { Say "Desktop shortcut: OK" } else { Say "WARNING: no Desktop shortcut was found."; $problem = $true }
if ($dataBackup) {
  & node (Join-Rel $here 'validation/verify-data.js') $dataBackup $dataFile
  if ($LASTEXITCODE -ne 0) { Say "WARNING: data check failed. Your backup is at $dataBackup"; $problem = $true } else { Say "Existing data: intact" }
}
if ($problem) { Stop-Update "Installed, but verification found a problem (see warnings)." }
Say "Update complete. Open the app from the Desktop shortcut."
exit 0
