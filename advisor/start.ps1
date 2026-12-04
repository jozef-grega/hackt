<#
.SYNOPSIS
  Starts the Investment Advisor: API (uvicorn on 127.0.0.1:8000) and the background worker.
.PARAMETER Dev
  uvicorn --reload, plus the Vite dev server when a frontend/ folder exists.
.NOTES
  Set ADVISOR_SKIP_FIRST_RUN=1 to make the worker skip its start-up backfill and catch-up (no network calls).
  Ctrl+C stops everything this script started.
#>
param([switch]$Dev)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$python = Join-Path $backend '.venv/Scripts/python.exe'
if (-not (Test-Path $python)) { throw "Backend venv missing: run 'python -m venv backend/.venv' and 'pip install -e backend[dev]'." }

$hasFrontend = Test-Path $frontend

function Test-FrontendStale {
    # True when frontend/dist is missing or older than any build input.
    $built = Join-Path $frontend 'dist/index.html'
    if (-not (Test-Path $built)) { return $true }
    $builtAt = (Get-Item $built).LastWriteTimeUtc
    $inputs = @(Get-ChildItem -Path (Join-Path $frontend 'src') -Recurse -File -ErrorAction SilentlyContinue)
    $inputs += @(Get-ChildItem -Path $frontend -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -in @('index.html', 'package.json') -or $_.Name -like 'vite.config.*' })
    return [bool]($inputs | Where-Object { $_.LastWriteTimeUtc -gt $builtAt } | Select-Object -First 1)
}

if ($hasFrontend -and -not $Dev -and (Test-FrontendStale)) {
    Write-Host 'Frontend missing or older than its sources: building.'
    Push-Location $frontend
    try {
        npm ci
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }
    } finally { Pop-Location }
}

$procs = @()
try {
    $uvicornArgs = @('-m', 'uvicorn', 'app.api.main:app', '--host', '127.0.0.1', '--port', '8000')
    if ($Dev) { $uvicornArgs += '--reload' }
    $procs += Start-Process -FilePath $python -ArgumentList $uvicornArgs -WorkingDirectory $backend -NoNewWindow -PassThru
    $procs += Start-Process -FilePath $python -ArgumentList @('-m', 'app.jobs.worker') -WorkingDirectory $backend -NoNewWindow -PassThru
    if ($Dev -and $hasFrontend) {
        $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
        $procs += Start-Process -FilePath $npm -ArgumentList @('run', 'dev') -WorkingDirectory $frontend -NoNewWindow -PassThru
    }
    Write-Host 'Investment Advisor running on http://127.0.0.1:8000 - press Ctrl+C to stop.'
    while ($true) {
        Start-Sleep -Seconds 1
        if ($procs | Where-Object { $_.HasExited }) {
            Write-Warning 'A process exited; shutting down.'
            break
        }
    }
} finally {
    $ErrorActionPreference = 'Continue'  # PS 5.1 turns native stderr into terminating errors under 'Stop'
    foreach ($p in $procs) {
        try {
            if ($p -and -not $p.HasExited) {
                # /T also stops child processes (uvicorn --reload worker, npm -> node)
                & taskkill.exe /PID $p.Id /T /F 2>&1 | Out-Null
            }
        } catch {
            Write-Warning "Failed to stop process $($p.Id): $_"
        }
    }
}
