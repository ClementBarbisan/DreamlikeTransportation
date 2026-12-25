<#
Dreamlike Transportation — installer for Windows.

Sets up everything the site needs on a new machine:
  1. checks Python 3 (installs it with winget if missing)
  2. installs Ollama if missing, and makes sure it is running
  3. downloads the poem model, unless it is already on this computer
  4. writes run-server.cmd and registers a scheduled task that starts the server at logon
  5. starts the server, checks that the site answers, loads the models and checks that they are on the GPU

Usage:   powershell -ExecutionPolicy Bypass -File install.ps1 [-NoService] [-Model gemma3:4b] [-BindHost 0.0.0.0] [-Port 8765]
#>
param(
  [string]$Model = $(if ($env:POEM_MODEL) { $env:POEM_MODEL } else { "gemma3:4b" }),
  [string]$BindHost = $(if ($env:HOST) { $env:HOST } else { "0.0.0.0" }),
  [int]$Port = $(if ($env:PORT) { [int]$env:PORT } else { 8765 }),
  [string]$OllamaUrl = $(if ($env:OLLAMA_URL) { $env:OLLAMA_URL } else { "http://localhost:11434" }),
  [int]$Timeout = $(if ($env:POEM_TIMEOUT) { [int]$env:POEM_TIMEOUT } else { 90 }),
  [switch]$NoService
)
$ErrorActionPreference = "Stop"
$AppDir = $PSScriptRoot
$TaskName = "Dreamlike Transportation"

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Stop-Install($msg) { Write-Host "Error: $msg" -ForegroundColor Red; exit 1 }
function Update-PathFromRegistry {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function Test-Url($url, $sec = 3) {
  try { Invoke-WebRequest -UseBasicParsing -TimeoutSec $sec $url | Out-Null; return $true } catch { return $false }
}
function Invoke-Ollama($path, $body, $sec = 10) {
  Invoke-RestMethod -Method Post -TimeoutSec $sec -ContentType "application/json" -Uri "$OllamaUrl$path" -Body ($body | ConvertTo-Json)
}
function Test-Model($name) {
  # True if Ollama already has the model.
  try { Invoke-Ollama "/api/show" @{ model = $name } | Out-Null; return $true } catch { return $false }
}
function Set-ModelLoaded($name, $keepAlive) {
  # Load a model ("30m") or unload it ("0"). num_ctx is the one server.py uses: another would load it differently.
  try {
    Invoke-Ollama "/api/generate" @{ model = $name; stream = $false; keep_alive = $keepAlive; options = @{ num_ctx = 8192 } } 300 | Out-Null
    return $true
  } catch { return $false }
}
function Get-GpuPercent([string[]]$names) {
  # Percentage of a loaded model that is in GPU memory ($null if unknown). The poet and its base
  # share their weights, so Ollama may list them once, under either name.
  try { $loaded = @((Invoke-RestMethod -TimeoutSec 10 "$OllamaUrl/api/ps").models) } catch { return $null }
  foreach ($n in $names) {
    if (($n -split "/")[-1] -notmatch ":") { $n = "${n}:latest" }
    foreach ($m in $loaded) {
      if ($m.name -eq $n -and $m.size) { return [int][Math]::Floor(100 * [double]$m.size_vram / $m.size) }
    }
  }
  return $null
}
function Confirm-Gpu($name, $other) {
  # Ollama uses the GPU by itself. A model loaded while the GPU was busy stays partly on the
  # processor though, so if one is not fully on the GPU, unload it and load it once more.
  if (-not (Set-ModelLoaded $name "30m")) {
    Write-Host "Warning: $name did not load; the built-in generators are used until it does." -ForegroundColor Yellow
    return
  }
  $pct = Get-GpuPercent $name, $other
  if ($null -ne $pct -and $pct -lt 100) {
    Write-Host "$name is $pct% on the GPU: loading it again..."
    Set-ModelLoaded $other "0" | Out-Null
    Set-ModelLoaded $name "0" | Out-Null
    Start-Sleep -Seconds 2
    Set-ModelLoaded $name "30m" | Out-Null
    $pct = Get-GpuPercent $name, $other
  }
  if ($null -eq $pct) { Write-Host "Warning: could not tell where $name runs (see: ollama ps)." -ForegroundColor Yellow }
  elseif ($pct -ge 100) { Write-Host "${name}: 100% on the GPU." }
  elseif ($pct -eq 0) { Write-Host "Warning: $name runs on the processor, which is slow. If this computer has a GPU, update its driver, restart Ollama and run this again." -ForegroundColor Yellow }
  else { Write-Host "Warning: only $pct% of $name fits on the GPU, so it is slower. Close programs that use the GPU, or choose a smaller -Model." -ForegroundColor Yellow }
}
function Find-Python {
  # "python" can be the Microsoft Store stub, which exists but does nothing: try each candidate for real.
  foreach ($cand in @("python", "py", "python3")) {
    $cmd = Get-Command $cand -ErrorAction SilentlyContinue
    if (-not $cmd) { continue }
    try {
      $out = & $cmd.Source -c "import sys; print(sys.executable if sys.version_info >= (3, 8) else '')" 2>$null
      if ($LASTEXITCODE -eq 0 -and $out) { return ($out | Select-Object -Last 1).Trim() }
    } catch { }
  }
  return $null
}

# ---------- 1. Python ----------
Write-Step "Python 3"
$Python = Find-Python
if (-not $Python) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Stop-Install "Python 3.8+ not found and winget is missing. Install Python from https://www.python.org and run again." }
  winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements
  Update-PathFromRegistry
  $Python = Find-Python
  if (-not $Python) { Stop-Install "Python was installed but is not on PATH yet. Open a new terminal and run the installer again." }
}
& $Python --version

# ---------- 2. Ollama ----------
Write-Step "Ollama"
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Stop-Install "Install Ollama from https://ollama.com/download and run again." }
  winget install --id Ollama.Ollama -e --accept-source-agreements --accept-package-agreements
  Update-PathFromRegistry
  if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    $guess = Join-Path $env:LOCALAPPDATA "Programs\Ollama"
    if (Test-Path (Join-Path $guess "ollama.exe")) { $env:Path += ";$guess" } else { Stop-Install "Ollama was installed but is not on PATH yet. Open a new terminal and run the installer again." }
  }
}
if (-not (Test-Url "$OllamaUrl/api/tags")) {
  Start-Process -WindowStyle Hidden -FilePath (Get-Command ollama).Source -ArgumentList "serve"
  for ($i = 0; $i -lt 30 -and -not (Test-Url "$OllamaUrl/api/tags"); $i++) { Start-Sleep -Seconds 1 }
}
if (-not (Test-Url "$OllamaUrl/api/tags")) { Stop-Install "Ollama does not answer at $OllamaUrl." }
Write-Host "Ollama is running at $OllamaUrl"

# ---------- 3. Model ----------
Write-Step "Model $Model"
$env:OLLAMA_HOST = $OllamaUrl
if (Test-Model $Model) {
  Write-Host "$Model is already on this computer: no download. (To update it: ollama pull $Model)"
} else {
  Write-Host "$Model is not on this computer: downloading it (several GB)."
  & ollama pull $Model
  if ($LASTEXITCODE -ne 0) { Stop-Install "Could not download the model $Model." }
}
# The poem model: the base model with the site's voice (poet.Modelfile, built by tools/build-poet.js).
$Poet = $(if ($env:POET_MODEL) { $env:POET_MODEL } else { "dreamlike-poet" })
# Always rebuilt, even if present: it takes a second, downloads nothing, and follows poet.Modelfile and -Model.
if (Test-Model $Poet) { Write-Host "$Poet is already on this computer: updating it from $Model." }
else { Write-Host "Creating $Poet from $Model." }
$poetFile = Join-Path $AppDir ".poet.Modelfile"
$modelfile = [IO.File]::ReadAllText((Join-Path $AppDir "poet.Modelfile")) -replace '(?m)^FROM .*$', "FROM $Model"
[IO.File]::WriteAllText($poetFile, $modelfile, (New-Object Text.UTF8Encoding $false))  # no BOM: Ollama reads it as text
& ollama create $Poet -f $poetFile
$created = $LASTEXITCODE
Remove-Item $poetFile -ErrorAction SilentlyContinue
if ($created -ne 0) { Stop-Install "Could not create the poem model $Poet." }

# ---------- 4. Start script and scheduled task ----------
Write-Step "Start script"
$runner = Join-Path $AppDir "run-server.cmd"
@"
@echo off
rem Written by install.ps1: starts the Dreamlike Transportation server with its settings.
set HOST=$BindHost
set PORT=$Port
set OLLAMA_URL=$OllamaUrl
set POEM_MODEL=$Model
set POET_MODEL=$Poet
set POEM_TIMEOUT=$Timeout
cd /d "$AppDir"
"$Python" "$AppDir\server.py" >> "$AppDir\server.log" 2>&1
"@ | Set-Content -Encoding ascii $runner
Write-Host "Wrote $runner"

if (-not $NoService) {
  Write-Step "Scheduled task '$TaskName' (starts the server at logon)"
  # conhost --headless: no console window, so closing a window or Ctrl+C cannot stop the server.
  $action = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless cmd.exe /c `"$runner`"" -WorkingDirectory $AppDir
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
}

# ---------- 5. Start and check ----------
Write-Step "Starting the server"
if (Test-Url "http://127.0.0.1:$Port/api/health") {
  Write-Host "A server already answers on port ${Port}: leaving it running."
} elseif (-not $NoService) {
  Start-ScheduledTask -TaskName $TaskName
} else {
  Start-Process -WindowStyle Hidden -FilePath "cmd.exe" -ArgumentList "/c `"$runner`""
}
for ($i = 0; $i -lt 15 -and -not (Test-Url "http://127.0.0.1:$Port/api/health"); $i++) { Start-Sleep -Seconds 1 }
if (-not (Test-Url "http://127.0.0.1:$Port/api/health")) { Stop-Install "The server does not answer on port $Port. See $AppDir\server.log." }

Write-Step "Loading the models on the GPU"
Confirm-Gpu $Model $Poet
Confirm-Gpu $Poet $Model

if ($BindHost -eq "0.0.0.0") { Write-Host "`nOther machines can reach it once Windows Firewall allows port $Port (Windows may ask the first time)." }
Write-Host "`nDone. Dreamlike Transportation runs on http://localhost:$Port (model $Model)." -ForegroundColor Green
