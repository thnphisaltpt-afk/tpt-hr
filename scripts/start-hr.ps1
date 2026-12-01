# TPT HR launcher for the main Windows machine.
#   First run: installs packages, creates the database, offers to import C:\HR\hr-data.json from the old system,
#   creates the administrator if there is none, builds the app, puts icons on the desktop.
#   Every run: starts the database and the web server in the background (the window may be closed) and opens
#   the browser. Already running: just opens the browser.
#   -Quiet: no questions and no browser (used by the auto-start task at logon).
param([switch]$Quiet)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtime = Join-Path $root 'hr-runtime'
$webPort = 3020
$dbPort = 5453
$url = "http://localhost:$webPort"
$pgCtl = Join-Path $root 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'
$startBat = Join-Path $root 'เปิดระบบ.bat'
$stopBat = Join-Path $root 'ปิดระบบ.bat'
Set-Location -LiteralPath $root
[void][IO.Directory]::CreateDirectory($runtime)
$log = Join-Path $runtime 'launcher.log'
function Say([string]$t, [string]$c = 'Gray') { if (!$Quiet) { Write-Host $t -ForegroundColor $c }; Add-Content -LiteralPath $log -Value "$(Get-Date -Format s)  $t" -Encoding UTF8 }

function Invoke-Required([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "คำสั่งไม่สำเร็จ (exit $LASTEXITCODE): $([IO.Path]::GetFileName($Program)) $($Arguments -join ' ')" }
}
function Test-Web { try { (Invoke-WebRequest -Uri "$url/login" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { $false } }
function Test-Port([int]$p) { $c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', $p); $true } catch { $false } finally { $c.Close() } }
function Get-Tail([string]$Path) { if (Test-Path $Path) { ((Get-Content -LiteralPath $Path -Tail 15 -ErrorAction SilentlyContinue) -join "`n") } else { '' } }
function Wait-Until([scriptblock]$Probe, [int]$Seconds, [string]$What, [string]$ErrLog, $Process = $null, [string]$OutLog = '') {
    $t = [Diagnostics.Stopwatch]::StartNew()
    while ($t.Elapsed.TotalSeconds -lt $Seconds) {
        if (& $Probe) { return }
        # The process died: stop waiting and show why.
        if ($Process -and $Process.HasExited) { throw "$What หยุดทำงาน (exit $($Process.ExitCode))`n$(Get-Tail $ErrLog)`n$(Get-Tail $OutLog)`nรายละเอียด: $ErrLog" }
        Start-Sleep -Seconds 1
    }
    throw "$What ไม่เริ่มทำงานภายในเวลาที่กำหนด`n$(Get-Tail $ErrLog)`n$(Get-Tail $OutLog)`nรายละเอียด: $ErrLog"
}
# hr-data.json inside a zip of the old program: extracted to hr-runtime, path returned (null when the zip has none).
function Get-JsonFromZip([string]$Zip) {
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $z = [IO.Compression.ZipFile]::OpenRead($Zip)
        try {
            $e = $z.Entries | Where-Object { $_.Name -eq 'hr-data.json' -and $_.Length -gt 1000 } | Select-Object -First 1
            if (!$e) { return $null }
            $out = Join-Path $runtime ('hr-data-from-zip-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json')
            [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $out, $true)
            Say "      พบ hr-data.json ในไฟล์ $Zip" 'Cyan'
            return $out
        } finally { $z.Dispose() }
    } catch { return $null }
}
# Stop the system (ปิดระบบ.bat: web, clean database shutdown, both windows) before files under node_modules are replaced.
function Stop-FromFolder {
    & cmd.exe /c "`"$stopBat`" /quiet" | Out-Null
    if (Test-Port $dbPort) { throw 'ปิดฐานข้อมูลไม่สำเร็จ — กดไอคอน "ปิดระบบ HR TPT" แล้วลองใหม่ หรือรีสตาร์ทเครื่อง' }
    # The database is shut down cleanly by now; anything still running from node_modules is a leftover.
    $nm = (Join-Path $root 'node_modules') + '\'
    Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -and $_.Path.StartsWith($nm, [StringComparison]::OrdinalIgnoreCase) } catch { $false } } | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}
function Get-LanIps { try { [Net.Dns]::GetHostAddresses([Net.Dns]::GetHostName()) | Where-Object { $_.AddressFamily -eq 'InterNetwork' -and -not $_.ToString().StartsWith('127.') -and -not $_.ToString().StartsWith('169.254.') } | ForEach-Object { $_.ToString() } } catch { @() } }

try {
    # OneDrive/Google Drive/Dropbox lock files while they sync (npm fails with EPERM) and would copy the live
    # database files back and forth, which can corrupt them. The system must live in a plain local folder.
    if ($root -match '\\(OneDrive|Google Drive|GoogleDrive|Dropbox|iCloudDrive)( - [^\\]+)?\\') {
        # Move the program to a plain local folder by itself and carry on from there (packages, database and
        # runtime files are left behind: they are made fresh in the new place).
        $target = 'C:\TPT-HR'
        Say "โฟลเดอร์นี้อยู่ใน OneDrive/Cloud ซึ่งล็อกไฟล์ระหว่างซิงก์และอาจทำให้ฐานข้อมูลเสียหาย — กำลังย้ายโปรแกรมไปที่ $target ให้อัตโนมัติ" 'Yellow'
        [void][IO.Directory]::CreateDirectory($target)
        & robocopy.exe $root $target /E /NFL /NDL /NJH /NJS /NP /XD node_modules .pgdata hr-runtime .next .next-hr .next-verify | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "ย้ายไปที่ $target ไม่สำเร็จ (robocopy $LASTEXITCODE) — ลองคัดลอกโฟลเดอร์ TPT-HR ไปไว้ที่ C:\ เอง" }
        Say "ย้ายแล้ว ต่อจากนี้ระบบอยู่ที่ $target — ลบโฟลเดอร์เดิมใน OneDrive ทิ้งได้ภายหลัง" 'Green'
        $args2 = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $target 'scripts\start-hr.ps1'))
        if ($Quiet) { $args2 += '-Quiet' }
        Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList $args2 -WorkingDirectory $target
        exit 0
    }
    if (Test-Web) {
        # Running already. If the files here are a newer version (a zip extracted over the folder while the old one
        # was still running), stop the old one and carry on so the new version is installed and started.
        $want = if ((Get-Content -LiteralPath (Join-Path $root 'src\lib\version.ts') -Raw -Encoding UTF8) -match 'version:\s*"([^"]+)"') { $Matches[1] } else { '' }
        $have = try { (Invoke-RestMethod -Uri "$url/api/version" -TimeoutSec 5).version } catch { '' }
        if ($want -and $have -ne $want) {
            Say "ระบบที่เปิดอยู่เป็นรุ่น $(if ($have) { $have } else { 'เก่า' }) แต่ไฟล์ในโฟลเดอร์เป็นรุ่น $want — กำลังปิดรุ่นเก่าเพื่อเปิดรุ่นใหม่" 'Yellow'
            Stop-FromFolder
        } else {
            Say "ระบบ HR ทำงานอยู่แล้ว (รุ่น $have): $url" 'Green'
            if (!$Quiet) { Start-Process "$url/login" }
            exit 0
        }
    }

    $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    $npm = (Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    # No Node.js yet: install the LTS with winget (built into Windows 10/11), then read PATH again.
    if ((!$node -or !$npm) -and !$Quiet -and (Get-Command winget.exe -ErrorAction SilentlyContinue)) {
        Say 'เครื่องนี้ยังไม่มี Node.js ซึ่งระบบ HR ต้องใช้' 'Yellow'
        $a = Read-Host 'ติดตั้ง Node.js ให้อัตโนมัติเลยไหม? (y = ใช่ / n = ไม่)'
        if ($a -match '^[yYใ]') {
            Say '[0/5] กำลังติดตั้ง Node.js (อาจมีหน้าต่างขออนุญาต ให้กด Yes)' 'Cyan'
            & winget.exe install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
            $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
            foreach ($d in @("$env:ProgramFiles\nodejs", "$env:LOCALAPPDATA\Programs\nodejs")) { if (Test-Path (Join-Path $d 'node.exe')) { $env:Path = "$d;$env:Path" } }
            $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
            $npm = (Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
        }
    }
    if (!$node -or !$npm) { throw 'ยังไม่ได้ติดตั้ง Node.js — ดาวน์โหลดรุ่น LTS (20 ขึ้นไป) จาก https://nodejs.org ติดตั้ง แล้วเปิดไฟล์นี้ใหม่' }
    $nv = & $node --version
    if ($nv -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 20) { throw "Node.js รุ่น $nv เก่าเกินไป ต้องเป็นรุ่น 20 ขึ้นไป (ดาวน์โหลดจาก https://nodejs.org)" }

    $env:LOCAL_PG_PORT = "$dbPort"
    $env:LOCAL_PG_DB = 'tpthr'
    $env:DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:$dbPort/tpthr?schema=public"
    $env:UPLOAD_DIR = Join-Path $runtime 'uploads'
    $env:BACKUP_DIR = Join-Path $runtime 'backups'
    $env:COOKIE_SECURE = 'false'
    $env:NEXT_DIST_DIR = '.next-hr'
    # Not while packages install: their own scripts run from other folders. Set after step 1, with a full path.
    Remove-Item Env:NODE_OPTIONS, Env:NODE_ENV -ErrorAction SilentlyContinue

    # 1. Packages (again only when package-lock.json changes).
    $stamp = Join-Path $runtime 'dependencies.sha256'
    $hash = (Get-FileHash -LiteralPath 'package-lock.json').Hash
    if (!(Test-Path $stamp) -or ((Get-Content $stamp -Raw).Trim() -ne $hash) -or !(Test-Path $pgCtl) -or !(Test-Path 'node_modules\next\dist\bin\next')) {
        Say '[1/5] กำลังติดตั้งแพ็กเกจ (ครั้งแรกต้องต่ออินเทอร์เน็ต ใช้เวลาหลายนาที)' 'Cyan'
        # npm ci replaces node_modules: nothing may still run from it (the database's postgres.exe locks its DLLs).
        Stop-FromFolder
        try { Invoke-Required $npm @('ci', '--no-audit', '--no-fund') }
        catch {
            # Antivirus or a slow-to-exit process can still hold a file: wait, stop everything again, retry once.
            Say '      ไฟล์บางไฟล์ยังถูกใช้งานอยู่ กำลังลองใหม่อีกครั้ง' 'Yellow'
            Start-Sleep -Seconds 8
            Stop-FromFolder
            Invoke-Required $npm @('ci', '--no-audit', '--no-fund')
        }
        Set-Content -LiteralPath $stamp -Value $hash -Encoding Ascii
    }
    # exFAT drives: newer Node reports EISDIR from readlink() on plain files, which stops Next; this remaps it.
    # Forward slashes: inside NODE_OPTIONS a backslash is an escape character (C:\TPT-HR would become C:TPT-HR).
    $env:NODE_OPTIONS = '--require "' + ((Join-Path $root 'scripts\exfat-readlink-fix.cjs') -replace '\\', '/') + '"'

    # 2. Database (its own PostgreSQL in .pgdata, port 5453, only reachable from this machine), opened by เปิดระบบ.bat
    #    in its own minimised window, exactly as the desktop icon and the keep-alive task do.
    if (!(Test-Port $dbPort)) {
        Say '[2/5] กำลังเปิดฐานข้อมูล' 'Cyan'
        & cmd.exe /c "`"$startBat`" /auto /dbonly"
        if ($LASTEXITCODE -ne 0) { throw "ฐานข้อมูลไม่เริ่มทำงาน`n$(Get-Tail (Join-Path $runtime 'autostart.log'))" }
    }
    # The database client is generated from prisma\schema.prisma; packages are reinstalled only when the lock file
    # changes, so an update that changes only the schema must regenerate it here (else the build fails on new fields).
    $schemaStamp = Join-Path $runtime 'prisma-schema.sha256'
    $schemaHash = (Get-FileHash -LiteralPath 'prisma\schema.prisma').Hash
    if (!(Test-Path $schemaStamp) -or ((Get-Content $schemaStamp -Raw).Trim() -ne $schemaHash)) {
        Say '      กำลังเตรียมตัวเชื่อมฐานข้อมูล (prisma generate)' 'Cyan'
        Invoke-Required $node @('node_modules/prisma/build/index.js', 'generate')
        Set-Content -LiteralPath $schemaStamp -Value $schemaHash -Encoding Ascii
    }
    Invoke-Required $npm @('run', 'db:deploy')

    # 3. First run: bring the old system's data over, and make sure someone can sign in.
    $state = "$(& $node 'scripts/hr-status.cjs' | Select-Object -Last 1)".Trim().Split(' ')
    if ($LASTEXITCODE -ne 0 -or $state.Count -lt 2) { throw 'อ่านสถานะฐานข้อมูลไม่ได้' }
    $old = $null
    if ([int]$state[0] -eq 0 -and !$Quiet) {
        # Where the old single-file HR app keeps its data: C:\HR by its own guide, else look in the usual places
        # (Desktop, OneDrive, Documents, D:\) up to two folders deep, newest first.
        $downloads = Join-Path $env:USERPROFILE 'Downloads'
        $roots = @('C:\HR', 'D:\HR', [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('MyDocuments'), $downloads, (Join-Path $env:USERPROFILE 'OneDrive'), (Join-Path $env:USERPROFILE 'Desktop'), 'C:\', 'D:\') | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique
        $found = foreach ($r in $roots) { Get-ChildItem -LiteralPath $r -Filter 'hr-data.json' -File -Recurse -Depth 2 -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notlike "$root*" -and $_.Length -gt 1000 } }
        $old = ($found | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
        # Simplest of all: hr-data.json put next to this installer wins over anything found elsewhere.
        $here = Join-Path $root 'hr-data.json'
        if (Test-Path -LiteralPath $here) { $old = $here }
        if (!$old) {
            # Only a zip of the old program (e.g. HR-program-*.zip in Downloads)? Take hr-data.json out of the newest one.
            $zips = foreach ($r in $roots | Where-Object { $_ -notmatch '^[A-Z]:\\$' }) { Get-ChildItem -LiteralPath $r -Filter '*.zip' -File -Recurse -Depth 2 -ErrorAction SilentlyContinue }
            foreach ($z in ($zips | Sort-Object LastWriteTime -Descending)) { $x = Get-JsonFromZip $z.FullName; if ($x) { $old = $x; break } }
        }
        if (!$old) {
            Write-Host ''
            Write-Host '      ไม่พบไฟล์ hr-data.json ของระบบ HR เดิม' -ForegroundColor Yellow
            $p = (Read-Host '      ลากไฟล์ hr-data.json (หรือไฟล์ zip ของระบบเดิม) มาวางในหน้าต่างนี้แล้วกด Enter (หรือกด Enter เฉย ๆ เพื่อข้าม)').Trim().Trim('"')
            if ($p -and (Test-Path -LiteralPath $p)) { $old = if ($p -like '*.zip') { Get-JsonFromZip $p } else { $p } }
            if ($p -and !$old) { Write-Host '      ไม่พบ hr-data.json ในไฟล์นั้น' -ForegroundColor Yellow }
        }
    }
    if ($old -and !$Quiet) {
        Say "[3/5] พบข้อมูลระบบ HR เดิมที่ $old (แก้ไขล่าสุด $((Get-Item -LiteralPath $old).LastWriteTime))" 'Cyan'
        Write-Host '      ควรปิดหน้าต่างเซิร์ฟเวอร์ HR เดิม (START-HR-SERVER) ก่อน เพื่อไม่ให้มีใครบันทึกระหว่างคัดลอก' -ForegroundColor Yellow
        $a = Read-Host '      นำเข้าข้อมูลเดิมทั้งหมด (พนักงาน เวลา ลา บัญชีผู้ใช้ บัตร QR) เลยไหม? (y = ใช่ / n = ไม่)'
        if ($a -match '^[yYใ]') {
            $copy = Join-Path $runtime ("hr-data-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json')
            Copy-Item -LiteralPath $old -Destination $copy
            Invoke-Required $node @('node_modules/tsx/dist/cli.mjs', 'scripts/import-legacy.ts', $copy)
            Say '      นำเข้าเรียบร้อย — ทุกคนเข้าระบบด้วยชื่อผู้ใช้และรหัสผ่านเดิมได้' 'Green'
            $state = "$(& $node 'scripts/hr-status.cjs' | Select-Object -Last 1)".Trim().Split(' ')
        }
    }
    if ($state[1] -eq 'no') {
        if ($Quiet) { throw 'ยังไม่มีผู้ดูแลระบบ — เปิดจากไอคอนบนเดสก์ท็อปหนึ่งครั้งเพื่อสร้างบัญชี' }
        Say '[3/5] สร้างบัญชีผู้ดูแลระบบ' 'Cyan'
        $env:ADMIN_USERNAME = Read-Host '      ชื่อผู้ใช้ [admin]'
        if (!$env:ADMIN_USERNAME) { $env:ADMIN_USERNAME = 'admin' }
        while ($true) {
            $secret = Read-Host '      รหัสผ่าน (อย่างน้อย 8 ตัว มีทั้งตัวอักษร a-z และตัวเลข 0-9)' -AsSecureString
            $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
            try { $pw = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
            if ($pw.Length -ge 8 -and $pw -match '[A-Za-z]' -and $pw -match '\d') { break }
            Write-Host '      รหัสผ่านต้องยาวอย่างน้อย 8 ตัว และมีทั้งตัวอักษรภาษาอังกฤษและตัวเลข เช่น Hr2569tpt — ลองใหม่' -ForegroundColor Yellow
        }
        try { $env:ADMIN_PASSWORD = $pw; Invoke-Required $npm @('run', 'create-admin') }
        finally { $pw = $null; Remove-Item Env:ADMIN_PASSWORD, Env:ADMIN_USERNAME -ErrorAction SilentlyContinue }
    }

    # 4. Build again whenever the program files changed (after an update).
    $src = (Get-ChildItem -LiteralPath (Join-Path $root 'src'), (Join-Path $root 'prisma') -Recurse -File | Measure-Object -Property LastWriteTimeUtc -Maximum).Maximum.Ticks
    $buildStamp = Join-Path $runtime 'build.stamp'
    if (!(Test-Path '.next-hr\BUILD_ID') -or !(Test-Path $buildStamp) -or ((Get-Content $buildStamp -Raw).Trim() -ne "$src")) {
        Say '[4/5] กำลังเตรียมโปรแกรม (build) ใช้เวลาสักครู่' 'Cyan'
        Invoke-Required $npm @('run', 'build')
        Set-Content -LiteralPath $buildStamp -Value "$src" -Encoding Ascii
    }

    # 5. Web server (all network cards, so other PCs and phones on the LAN can open it), by เปิดระบบ.bat.
    Say '[5/5] กำลังเปิดระบบ HR' 'Cyan'
    # Prepared: เปิดระบบ.bat starts this version directly from now on (until the files change again).
    Set-Content -LiteralPath (Join-Path $runtime 'prepared-version.txt') -Value "$(& $node 'scripts/hr-version.cjs')" -Encoding Ascii -NoNewline
    & cmd.exe /c "`"$startBat`" /auto"
    if ($LASTEXITCODE -ne 0 -or !(Test-Web)) { throw "เว็บของระบบ HR ไม่เริ่มทำงาน`n$(Get-Tail (Join-Path $runtime 'autostart.log'))" }
    # Older installs registered a logon task that ran this script; switch them to the start/keep-alive tasks.
    if ((Get-ScheduledTask -TaskName 'TPT HR AutoStart' -ErrorAction SilentlyContinue) -and !(Get-ScheduledTask -TaskName 'TPT HR KeepAlive' -ErrorAction SilentlyContinue)) {
        try { & (Join-Path $PSScriptRoot 'autostart.ps1') | Out-Null } catch { Say "ตั้งงานเปิดอัตโนมัติใหม่ไม่ได้: $($_.Exception.Message)" 'Yellow' }
    }

    $desk = [Environment]::GetFolderPath('Desktop')
    if (!(Test-Path (Join-Path $desk 'ระบบ HR TPT.lnk')) -or !(Test-Path (Join-Path $desk 'ปิดระบบ HR TPT.lnk')) -or !(Test-Path (Join-Path $desk 'อัปเดตระบบ HR.lnk')) -or (Test-Path (Join-Path $desk 'ปิดระบบ HR.lnk'))) { & (Join-Path $PSScriptRoot 'create-shortcuts.ps1') | Out-Null }
    if (!$Quiet) {
        Write-Host ''
        Write-Host '=============================================' -ForegroundColor Green
        Write-Host '  ระบบ HR TPT เปิดแล้ว' -ForegroundColor Green
        Write-Host "  เครื่องนี้:            $url"
        foreach ($ip in (Get-LanIps)) { Write-Host "  เครื่องอื่น/มือถือ:   http://${ip}:$webPort" -ForegroundColor Green }
        if (Test-Path (Join-Path $runtime 'https.pfx')) { foreach ($ip in (Get-LanIps)) { Write-Host "  มือถือ (กล้อง/GPS):   https://${ip}:3443" -ForegroundColor Green } }
        else { Write-Host '  ให้มือถือใช้กล้องสแกน QR/GPS ได้: ดับเบิลคลิก "เปิดใช้ https ในวงแลน (ทำครั้งเดียว).bat"' }
        Write-Host '  ปิดหน้าต่างนี้ได้ ระบบยังทำงานต่อ (ปิดระบบด้วยไอคอน "ปิดระบบ HR TPT")'
        Write-Host '=============================================' -ForegroundColor Green
        if (!(Test-Path (Join-Path $runtime 'autostart-asked'))) {
            $a = Read-Host 'ให้เปิดระบบ HR อัตโนมัติทุกครั้งที่เข้าเครื่องนี้ไหม? (y = ใช่ / n = ไม่)'
            if ($a -match '^[yYใ]') { & (Join-Path $PSScriptRoot 'autostart.ps1') }
            Set-Content -LiteralPath (Join-Path $runtime 'autostart-asked') -Value 'asked' -Encoding Ascii
        }
        Start-Process "$url/login"
        Start-Sleep -Seconds 3
    }
    Say "running $url"
} catch {
    Say $_.Exception.Message 'Red'
    if (!$Quiet) { Read-Host 'กด Enter เพื่อปิดหน้าต่างนี้' }
    exit 1
}
