param(
  [Parameter(Mandatory = $true)]
  [string]$PendingPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:Version = ''
$script:DataDir = ''
$script:ExtensionDir = ''
$script:UpdateDir = ''
$script:Mutex = $null
$script:CreatedNew = $false
$script:BackupPath = ''
$script:Switched = $false

function Write-UpdateStatus {
  param(
    [string]$State,
    [string]$Message,
    [bool]$Restarted = $false
  )
  if (-not $script:DataDir) { return }
  try {
    $dir = Join-Path $script:DataDir 'updates'
    [void][System.IO.Directory]::CreateDirectory($dir)
    $target = Join-Path $dir 'update-status.json'
    $temp = "$target.$PID.tmp"
    $payload = [ordered]@{
      schema_version = 1
      state = $State
      version = $script:Version
      message = $Message
      at = (Get-Date).ToString('o')
      restarted = $Restarted
    }
    $json = $payload | ConvertTo-Json -Depth 4
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($temp, $json, $encoding)
    Move-Item -LiteralPath $temp -Destination $target -Force
  } catch {
    # Status is diagnostic only and must not interrupt installation.
  }
}

function Get-NormalizedPath {
  param([string]$Path)
  if (-not $Path) { return '' }
  return [System.IO.Path]::GetFullPath($Path).TrimEnd('\')
}

function Test-UnderPath {
  param([string]$Child, [string]$Root)
  $childPath = Get-NormalizedPath $Child
  $rootPath = Get-NormalizedPath $Root
  if (-not $childPath -or -not $rootPath) { return $false }
  return $childPath.StartsWith($rootPath + '\', [System.StringComparison]::OrdinalIgnoreCase)
}

function Test-ZipEntryName {
  param([string]$Name)
  if (-not $Name) { return $false }
  if ($Name.Contains('\') -or $Name.StartsWith('/') -or $Name.Contains(':')) { return $false }
  if ($Name -match '[\x00-\x1f\x7f]') { return $false }
  $trimmed = $Name.TrimEnd('/')
  if (-not $trimmed) { return $false }
  $segments = $trimmed.Split('/')
  $reserved = @('CON','PRN','AUX','NUL','COM1','COM2','COM3','COM4','COM5','COM6','COM7','COM8','COM9','LPT1','LPT2','LPT3','LPT4','LPT5','LPT6','LPT7','LPT8','LPT9')
  foreach ($segment in $segments) {
    if (-not $segment -or $segment -eq '.' -or $segment -eq '..') { return $false }
    if ($segment.EndsWith('.') -or $segment.EndsWith(' ')) { return $false }
    $base = $segment.Split('.')[0].ToUpperInvariant()
    if ($reserved -contains $base) { return $false }
  }
  return $true
}

function Assert-PackageDigest {
  param([string]$ZipPath)
  if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) { throw 'Update ZIP is missing.' }
  $info = Get-Item -LiteralPath $ZipPath
  if ($info.Length -ne [int64]$script:Pending.size) { throw 'Update ZIP size no longer matches pending.json.' }
  $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $ZipPath).Hash.ToLowerInvariant()
  if ($hash -ne ([string]$script:Pending.expected_sha256).ToLowerInvariant()) {
    throw 'Update ZIP SHA-256 no longer matches.'
  }
}

function Test-InstalledExtension {
  param([string]$Root, [string]$Version)
  $manifestPath = Join-Path $Root 'CSXS\manifest.xml'
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { return $false }
  try {
    [xml]$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8
    $envelope = $manifest.ExtensionManifest
    if ([string]$envelope.ExtensionBundleId -ne 'local.bae.localizer') { return $false }
    if ([string]$envelope.ExtensionBundleVersion -ne $Version) { return $false }
    foreach ($extension in @($envelope.ExtensionList.Extension)) {
      if ([string]$extension.Version -ne $Version) { return $false }
    }
  } catch {
    return $false
  }
  $required = @(
    'index.html','editor.html','editor.js','editor-core.js','editor.css',
    'panel.js','shortcuts.html','shortcuts.js','update.ps1',
    'dictionary\builtin.json','dictionary\builtin-controls.json',
    'bin\bae_label_hook.dll','bin\bae-localizer-bridge.exe'
  )
  foreach ($relative in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $Root $relative) -PathType Leaf)) { return $false }
  }
  return $true
}

try {
  if (-not (Test-Path -LiteralPath $PendingPath -PathType Leaf)) { throw 'pending.json is missing.' }
  $pending = Get-Content -LiteralPath $PendingPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $script:Pending = $pending
  if ([int]$pending.schema_version -ne 1) { throw 'Unsupported pending.json schema.' }
  $script:Version = [string]$pending.version
  if ($script:Version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid update version.' }
  $script:DataDir = Get-NormalizedPath ([string]$pending.data_dir)
  $script:ExtensionDir = Get-NormalizedPath ([string]$pending.extension_dir)
  $script:UpdateDir = Join-Path $script:DataDir 'updates'
  $zipPath = Get-NormalizedPath ([string]$pending.zip_path)
  $pendingDir = Get-NormalizedPath (Split-Path -Parent $PendingPath)
  $updaterCopy = Join-Path $pendingDir 'update.ps1'
  if (-not $script:DataDir -or -not $script:ExtensionDir) { throw 'Missing data or extension directory.' }
  if ((Get-NormalizedPath ([string]$pending.update_dir)) -ne $script:UpdateDir) { throw 'Update directory does not match data directory.' }
  if (-not (Test-UnderPath $pendingDir $script:UpdateDir)) { throw 'Pending update is outside the update directory.' }
  if (-not (Test-UnderPath $zipPath $pendingDir)) { throw 'Update ZIP is outside the pending directory.' }
  if (-not (Test-Path -LiteralPath $updaterCopy -PathType Leaf)) { throw 'Staged update script is missing.' }
  if ([System.IO.Path]::GetFileName($script:ExtensionDir) -ine 'local.bae.localizer') { throw 'Unexpected extension directory.' }
  if (-not $script:ExtensionDir.EndsWith('\CEP\extensions\local.bae.localizer', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'Extension directory is not under a CEP extensions directory.'
  }
  if (Test-UnderPath $script:ExtensionDir $script:UpdateDir) { throw 'Extension directory overlaps the update directory.' }
  if ([System.IO.Path]::GetPathRoot($script:ExtensionDir) -ine [System.IO.Path]::GetPathRoot($script:DataDir)) {
    throw 'Extension and update staging must be on the same volume.'
  }
  $expectedHash = [string]$pending.expected_sha256
  if ($expectedHash -notmatch '^[0-9a-fA-F]{64}$') { throw 'Missing expected ZIP SHA-256.' }
  $updaterActual = (Get-FileHash -Algorithm SHA256 -LiteralPath $updaterCopy).Hash.ToLowerInvariant()
  if ([string]$pending.updater_sha256 -and $updaterActual -ne ([string]$pending.updater_sha256).ToLowerInvariant()) {
    throw 'Staged update script SHA-256 mismatch.'
  }
  $baePid = [int]$pending.bae_pid
  if ($baePid -le 0) { throw 'Invalid BAE process id.' }
  $originalArgumentString = ''
  try {
    $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$baePid" -ErrorAction SilentlyContinue
    if ($processInfo -and $processInfo.CommandLine) {
      $originalCommandLine = ([string]$processInfo.CommandLine).TrimStart()
      if ($originalCommandLine.StartsWith('"')) {
        $executableEnd = $originalCommandLine.IndexOf('"', 1)
        if ($executableEnd -gt 0) {
          $originalArgumentString = $originalCommandLine.Substring($executableEnd + 1).Trim()
        }
      } else {
        $executableEnd = $originalCommandLine.IndexOf(' ')
        if ($executableEnd -gt 0) {
          $originalArgumentString = $originalCommandLine.Substring($executableEnd + 1).Trim()
        }
      }
    }
  } catch {
    $originalArgumentString = ''
  }

  $mutex = New-Object System.Threading.Mutex($true, 'Local\BAELocalizerUpdate', [ref]$script:CreatedNew)
  $script:Mutex = $mutex
  if (-not $script:CreatedNew) {
    Write-UpdateStatus 'failed' 'Another update installer instance is already running.'
    exit 2
  }

  Assert-PackageDigest $zipPath
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $stageRoot = Join-Path $script:UpdateDir ("stage-{0}-{1}" -f $script:Version, [Guid]::NewGuid().ToString('N'))
  [void][System.IO.Directory]::CreateDirectory($stageRoot)
  $extensionLeaf = 'local.bae.localizer'
  $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
  $entryCount = 0
  $totalBytes = [int64]0
  $zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
  try {
    foreach ($entry in $zip.Entries) {
      $name = [string]$entry.FullName
      if (-not (Test-ZipEntryName $name)) { throw "Unsafe ZIP entry: $name" }
      if (-not $seen.Add($name)) { throw "Duplicate ZIP entry: $name" }
      $entryCount += 1
      if ($entryCount -gt 256) { throw 'Update ZIP contains too many entries.' }
      $isExtension = $name.StartsWith($extensionLeaf + '/', [System.StringComparison]::Ordinal)
      if (-not $isExtension -and $name.Contains('/')) { throw "Unexpected directory in update ZIP: $name" }
      if (-not $isExtension) { continue }
      if ($entry.Length -gt 64MB) { throw "ZIP entry is too large: $name" }
      $totalBytes += [int64]$entry.Length
      if ($totalBytes -gt 128MB) { throw 'Update ZIP expands beyond the size limit.' }
      $relative = $name.Substring($extensionLeaf.Length + 1)
      if (-not $relative) { continue }
      $destination = Join-Path $stageRoot (Join-Path $extensionLeaf ($relative.Replace('/', '\')))
      if (-not (Test-UnderPath $destination (Join-Path $stageRoot $extensionLeaf))) {
        throw "ZIP entry escapes the staging directory: $name"
      }
      if ($relative.EndsWith('/')) {
        [void][System.IO.Directory]::CreateDirectory($destination)
      } else {
        $parent = Split-Path -Parent $destination
        [void][System.IO.Directory]::CreateDirectory($parent)
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destination, $true)
      }
    }
  } finally {
    $zip.Dispose()
  }
  $stageExtension = Join-Path $stageRoot $extensionLeaf
  if (-not (Test-InstalledExtension $stageExtension $script:Version)) {
    throw 'Downloaded extension manifest or required files are invalid.'
  }
  Write-UpdateStatus 'installing' 'Update staged and verified; waiting for BAE to exit.'

  $baePath = ''
  $baeProcess = Get-Process -Id $baePid -ErrorAction SilentlyContinue
  if ($baeProcess -and $baeProcess.Path) { $baePath = [string]$baeProcess.Path }
  if (-not $baePath) { $baePath = [string]$pending.bae_exe }
  $baePath = Get-NormalizedPath $baePath
  if ([System.IO.Path]::GetFileName($baePath) -ine 'bae.exe' -or -not (Test-Path -LiteralPath $baePath -PathType Leaf)) {
    throw 'Cannot resolve the BAE executable to restart.'
  }

  $waitUntil = (Get-Date).AddMinutes(15)
  while ($true) {
    $running = @(Get-Process -Name 'bae' -ErrorAction SilentlyContinue | Where-Object {
      try { (Get-NormalizedPath $_.Path) -ieq $baePath } catch { $false }
    })
    if ($running.Count -eq 0) { break }
    if ((Get-Date) -gt $waitUntil) { throw 'Timed out waiting for BAE to exit; the installed version was not changed.' }
    Start-Sleep -Milliseconds 700
  }
  $helperPath = Join-Path $script:ExtensionDir 'bin\bae-localizer-bridge.exe'
  $helperUntil = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $helperUntil) {
    $helpers = @(Get-Process -Name 'bae-localizer-bridge' -ErrorAction SilentlyContinue | Where-Object {
      try { (Get-NormalizedPath $_.Path) -ieq $helperPath } catch { $false }
    })
    if ($helpers.Count -eq 0) { break }
    Start-Sleep -Milliseconds 500
  }

  Assert-PackageDigest $zipPath
  [void][System.IO.Directory]::CreateDirectory((Join-Path $script:UpdateDir 'backups'))
  $script:BackupPath = Join-Path (Join-Path $script:UpdateDir 'backups') (
    "{0}-{1}-{2}" -f $script:Version, (Get-Date -Format 'yyyyMMdd-HHmmss'), [Guid]::NewGuid().ToString('N').Substring(0, 6)
  )
  $moveLiveUntil = (Get-Date).AddSeconds(60)
  while ($true) {
    try {
      [System.IO.Directory]::Move($script:ExtensionDir, $script:BackupPath)
      break
    } catch {
      if ((Get-Date) -gt $moveLiveUntil) { throw "Cannot move the installed extension to backup: $($_.Exception.Message)" }
      Start-Sleep -Milliseconds 500
    }
  }
  try {
    $moveNewUntil = (Get-Date).AddSeconds(30)
    while ($true) {
      try {
        [System.IO.Directory]::Move($stageExtension, $script:ExtensionDir)
        break
      } catch {
        if ((Get-Date) -gt $moveNewUntil) { throw }
        Start-Sleep -Milliseconds 500
      }
    }
    if (-not (Test-InstalledExtension $script:ExtensionDir $script:Version)) {
      throw 'Installed extension failed its post-copy manifest check.'
    }
    $script:Switched = $true
  } catch {
    $failure = $_.Exception.Message
    try {
      if ((Test-Path -LiteralPath $script:ExtensionDir -PathType Container) -and -not $script:Switched) {
        $failedTarget = Join-Path $script:UpdateDir ("failed-{0}" -f [Guid]::NewGuid().ToString('N'))
        [System.IO.Directory]::Move($script:ExtensionDir, $failedTarget)
      }
    } catch {}
    try {
      if (Test-Path -LiteralPath $script:BackupPath -PathType Container) {
        [System.IO.Directory]::Move($script:BackupPath, $script:ExtensionDir)
      }
    } catch {
      throw "Update switch failed and rollback failed: $failure / $($_.Exception.Message). Backup: $script:BackupPath"
    }
    throw "Update switch failed and the previous extension was restored: $failure"
  }

  $restarted = $false
  $restartMessage = ''
  try {
    if ($originalArgumentString) {
      Start-Process -FilePath $baePath -ArgumentList $originalArgumentString -WorkingDirectory (Split-Path -Parent $baePath) | Out-Null
    } else {
      Start-Process -FilePath $baePath -WorkingDirectory (Split-Path -Parent $baePath) | Out-Null
    }
    $restarted = $true
    $restartMessage = 'Update installed and BAE restarted.'
  } catch {
    $restartMessage = "Update installed, but automatic restart failed: $($_.Exception.Message)"
  }
  Write-UpdateStatus 'done' "$restartMessage Backup: $script:BackupPath" $restarted
  exit 0
} catch {
  $message = $_.Exception.Message
  if ($script:Switched) {
    $message = "Update reported an error after switching: $message"
  }
  Write-UpdateStatus 'failed' $message
  exit 1
} finally {
  if ($script:Mutex) {
    try { $script:Mutex.ReleaseMutex() } catch {}
    try { $script:Mutex.Dispose() } catch {}
  }
}
