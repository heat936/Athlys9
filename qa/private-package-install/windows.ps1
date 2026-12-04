$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Join-Path $env:RUNNER_TEMP 'athlys-install-check'
$install = Join-Path $root 'app'
$stage = 'installer'
$application = $null
try {
    $spec = Get-Content -Raw (Join-Path $root 'local.json') | ConvertFrom-Json
    $installer = Start-Process (Join-Path $root 'setup.exe') -ArgumentList @('/S', "/D=$install") -PassThru
    if (-not $installer.WaitForExit(180000) -or $installer.ExitCode -ne 0) { throw 'installer' }
    $stage = 'installed application files'
    $exe = Join-Path $install $spec.executable
    if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'executable' }
    if (-not (Test-Path -LiteralPath (Join-Path $install 'resources/app.asar') -PathType Leaf)) { throw 'bundle' }
    Write-Output 'Silent installation and installed bundle passed.'
    $stage = 'desktop launch'
    $application = Start-Process $exe -WorkingDirectory $install -PassThru
    $url = 'http://127.0.0.1:{0}/' -f $spec.port
    $ready = $false
    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Seconds 2
        $application.Refresh()
        if ($application.HasExited) { throw 'application exited' }
        try {
            $socket = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort $spec.port -State Listen -ErrorAction Stop
            if ($socket.OwningProcess -notcontains $application.Id) { continue }
            $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 3
            if ($response.StatusCode -eq 200 -and $response.Content -match '(?i)<(?:!doctype\s+html|html\b)') {
                $ready = $true
                break
            }
        } catch { continue }
    }
    if (-not $ready) { throw 'local page' }
    Write-Output 'Installed application started and served its bundled HTML from its own process.'
} catch {
    Write-Output "Windows check failed during $stage."
    exit 1
} finally {
    if ($application -and -not $application.HasExited) { Stop-Process -Id $application.Id -Force -ErrorAction SilentlyContinue }
}
