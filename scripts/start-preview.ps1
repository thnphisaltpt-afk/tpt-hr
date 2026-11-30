param([switch]$Check)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtime = Join-Path $root 'preview-runtime'
$database = Join-Path $root '.pgdata'
$webPort = 3012
$dbPort = 5443
$url = "http://127.0.0.1:$webPort"
$lock = $null
$pg = $null
$web = $null
$pgCtl = Join-Path $root 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'

function Invoke-Required([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed (exit $LASTEXITCODE): $([IO.Path]::GetFileName($Program)) $($Arguments -join ' ')"
    }
}

function Assert-PortFree([int]$Port) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
    try { $listener.Start() }
    catch { throw "Cannot listen on localhost:$Port. Close the other program using that port and try again." }
    finally { $listener.Stop() }
}

function Wait-Ready([Diagnostics.Process]$Process, [scriptblock]$Probe, [string]$Log) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed.TotalSeconds -lt 150) {
        if ($Process.HasExited) { throw "Server stopped. See $Log" }
        if (& $Probe) { return }
        Start-Sleep -Seconds 1
    }
    throw "Server did not start in time. See $Log"
}

try {
    if (!(Test-Path -LiteralPath (Join-Path $root 'equipmanage-preview.marker') -PathType Leaf)) {
        throw 'Extract this package to its own folder before opening it.'
    }
    if ((Get-ChildItem -LiteralPath $root -Force -File -Filter '.env*' | Where-Object Name -ne '.env.example') -or
        ((Test-Path -LiteralPath $database) -and !(Test-Path -LiteralPath (Join-Path $runtime 'owns-database')))) {
        throw 'Existing installation detected. Extract this package to a new, empty folder.'
    }

    $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    $npm = (Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (!$node -or !$npm) { throw 'Install Node.js 20 or newer with npm before opening EquipManage.' }
    $nodeVersion = & $node --version
    if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 20) {
        throw 'Install Node.js 20 or newer before opening EquipManage.'
    }
    if ($Check) {
        Write-Host "Launcher check passed. Web port $webPort, PostgreSQL port $dbPort."
        exit 0
    }

    Set-Location -LiteralPath $root
    [void][IO.Directory]::CreateDirectory($runtime)
    try {
        $lock = [IO.File]::Open((Join-Path $runtime 'launch.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    } catch {
        throw 'This copy of EquipManage is already starting or running.'
    }
    Assert-PortFree $webPort
    Assert-PortFree $dbPort

    $env:LOCAL_PG_PORT = "$dbPort"
    $env:DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:$dbPort/equipmanage?schema=public"
    $env:UPLOAD_DIR = Join-Path $runtime 'uploads'
    $env:BACKUP_DIR = Join-Path $runtime 'backups'
    $env:BACKUP_COPY_DIR = ''
    $env:SESSION_COOKIE_NAME = 'em_preview_session'
    $env:COOKIE_SECURE = 'false'
    $env:NEXT_DIST_DIR = '.next-preview'
    $env:NODE_OPTIONS = '--require ./scripts/exfat-readlink-fix.cjs'
    Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue

    $dependencyStamp = Join-Path $runtime 'dependencies.sha256'
    $dependencyHash = (Get-FileHash -LiteralPath 'package-lock.json').Hash
    if (!(Test-Path -LiteralPath $dependencyStamp) -or
        ((Get-Content -LiteralPath $dependencyStamp -Raw).Trim() -ne $dependencyHash) -or
        !(Test-Path -LiteralPath $pgCtl) -or
        !(Test-Path -LiteralPath 'node_modules\next\dist\bin\next')) {
        Write-Host '[1/4] Installing dependencies. Internet is needed on the first run.'
        Invoke-Required $npm @('ci', '--no-audit', '--no-fund')
        Set-Content -LiteralPath $dependencyStamp -Value $dependencyHash -Encoding Ascii
    }

    Write-Host '[2/4] Starting the separate PostgreSQL database.'
    Set-Content -LiteralPath (Join-Path $runtime 'owns-database') -Value 'EquipManage preview' -Encoding Ascii
    $dbLog = Join-Path $runtime 'postgres.log'
    $dbError = Join-Path $runtime 'postgres-error.log'
    $pg = Start-Process -FilePath $node -ArgumentList @('node_modules/tsx/dist/cli.mjs', 'scripts/local-postgres.ts') `
        -WorkingDirectory $root -RedirectStandardOutput $dbLog -RedirectStandardError $dbError -PassThru -WindowStyle Hidden
    Wait-Ready $pg { [bool](Select-String -LiteralPath $dbLog -SimpleMatch 'PostgreSQL running:' -Quiet -ErrorAction SilentlyContinue) } $dbError
    Invoke-Required $npm @('run', 'db:deploy')

    $adminStamp = Join-Path $runtime 'admin-initialized'
    if (!(Test-Path -LiteralPath $adminStamp)) {
        $adminPresent = & $node 'scripts/preview-admin-present.cjs'
        if ($LASTEXITCODE -ne 0) { throw 'Could not verify the administrator account.' }
        if ($adminPresent -eq 'no') {
            $env:ADMIN_USERNAME = Read-Host 'Administrator username [admin]'
            if (!$env:ADMIN_USERNAME) { $env:ADMIN_USERNAME = 'admin' }
            $secret = Read-Host 'Administrator password (8+ characters, letters and numbers)' -AsSecureString
            $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
            try {
                $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
                Remove-Item Env:ADMIN_FULLNAME -ErrorAction SilentlyContinue
                Invoke-Required $npm @('run', 'create-admin')
            } finally {
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
                Remove-Item Env:ADMIN_PASSWORD,Env:ADMIN_USERNAME -ErrorAction SilentlyContinue
            }
        }
        Set-Content -LiteralPath $adminStamp -Value 'Initialized' -Encoding Ascii
    }

    if (!(Test-Path -LiteralPath '.next-preview\BUILD_ID')) {
        Write-Host '[3/4] Building the application. This can take a few minutes.'
        Invoke-Required $npm @('run', 'build')
    }

    Write-Host '[4/4] Starting EquipManage.'
    $webLog = Join-Path $runtime 'web.log'
    $webError = Join-Path $runtime 'web-error.log'
    $web = Start-Process -FilePath $node -ArgumentList @('node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', "$webPort") `
        -WorkingDirectory $root -RedirectStandardOutput $webLog -RedirectStandardError $webError -PassThru -WindowStyle Hidden
    Wait-Ready $web {
        try {
            (Invoke-WebRequest -Uri "$url/login" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200
        } catch { $false }
    } $webError
    Start-Process "$url/login"
    Write-Host "EquipManage preview is running at $url"
    [void](Read-Host 'Keep this window open while using the program. Press Enter here to stop')
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    if ($web -and !$web.HasExited) { Stop-Process -Id $web.Id -ErrorAction SilentlyContinue }
    if ($pg -and !$pg.HasExited) {
        if (Test-Path -LiteralPath (Join-Path $database 'postmaster.pid')) {
            & $pgCtl -D $database stop -m fast -t 15
        }
        if (!$pg.WaitForExit(3000)) { Stop-Process -Id $pg.Id -ErrorAction SilentlyContinue }
    }
    if ($lock) { $lock.Dispose() }
}
