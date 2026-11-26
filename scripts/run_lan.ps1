[CmdletBinding()]
param([string]$LanIp = '127.0.0.1', [ValidateRange(1,65535)][int]$Port = 5173)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
$pythonExe = Join-Path $repoRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'frontend\dist\index.html'))) {
    throw 'Ejecute scripts/setup.ps1 para compilar la consola antes del arranque.'
}
function Get-ListeningSockets {
    # netstat también está disponible en equipos sin acceso al proveedor CIM.
    $connections = & netstat.exe -ano
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron consultar los puertos TCP del equipo.' }
    foreach ($line in $connections) {
        if ($line -match '^\s*TCP\s+\S+:(?<port>\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s+.+?\s+(?<owner>\d+)\s*$') {
            [PSCustomObject]@{ LocalPort = [int]$Matches.port; OwningProcess = [int]$Matches.owner }
        }
    }
}
$listeners = @(Get-ListeningSockets | Where-Object LocalPort -eq $Port)
foreach ($owner in @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)) {
    $process = Get-Process -Id $owner -ErrorAction SilentlyContinue
    if (-not $process) { continue }
    $bound = @(Get-ListeningSockets | Where-Object OwningProcess -eq $owner)
    if ($bound.LocalPort -notcontains $Port) { continue }
    if ($owner -le 4 -or $owner -eq $PID -or @($bound | Where-Object LocalPort -ne $Port).Count) {
        throw "El puerto $Port pertenece a un proceso compartido. Seleccione otro puerto."
    }
    Stop-Process -InputObject $process -Force -ErrorAction Stop
    Wait-Process -InputObject $process -Timeout 10 -ErrorAction SilentlyContinue
}
& "$PSScriptRoot\post_pull_sync.ps1" -LanIp $LanIp -Port $Port
Push-Location $repoRoot
try {
    Write-Output "SICOA-SSG en http://${LanIp}:$Port. Pulse Ctrl+C para detener."
    & $pythonExe -m uvicorn backend.app.main:create_app --factory --host 0.0.0.0 --port $Port
    if ($LASTEXITCODE -ne 0) { throw "La API terminó con código $LASTEXITCODE." }
} finally { Pop-Location }
