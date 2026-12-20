<#
Dreamlike Transportation — installer for Windows.

Sets up everything the site needs on a new machine:
  1. checks Python 3 (installs it with winget if missing)
  2. installs Ollama if missing, and makes sure it is running
  3. downloads the poem model
  4. writes run-server.cmd and registers a scheduled task that starts the server at logon
  5. starts the server and checks that the site answers

Usage:   powershell -ExecutionPolicy Bypass -File install.ps1 [-NoService] [-Model gemma3:4b] [-BindHost 0.0.0.0] [-Port 8765]
#>
param(
  [string]$Model = $(if ($env:POEM_MODEL) { $env:POEM_MODEL } else { "gemma3:12b" }),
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
Write-Step "Model $Model (several GB on first install)"
$env:OLLAMA_HOST = $OllamaUrl
& ollama pull $Model
if ($LASTEXITCODE -ne 0) { Stop-Install "Could not download the model $Model." }
# The poem model: the base model with the site's voice (poet.Modelfile, built by tools/build-poet.js).
$Poet = $(if ($env:POET_MODEL) { $env:POET_MODEL } else { "dreamlike-poet" })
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

Write-Host "Warming up the model..."
try {
  $body = @{ model = $Model; prompt = "hi"; stream = $false; keep_alive = "30m"; options = @{ num_predict = 1 } } | ConvertTo-Json
  Invoke-RestMethod -Method Post -TimeoutSec 300 -ContentType "application/json" -Uri "$OllamaUrl/api/generate" -Body $body | Out-Null
} catch { Write-Host "Warning: the model did not answer; poems will use the built-in generators until it does." -ForegroundColor Yellow }

if ($BindHost -eq "0.0.0.0") { Write-Host "`nOther machines can reach it once Windows Firewall allows port $Port (Windows may ask the first time)." }
Write-Host "`nDone. Dreamlike Transportation runs on http://localhost:$Port (model $Model)." -ForegroundColor Green
