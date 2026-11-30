# Update the HR system in place from GitHub. Only program files change: the database (.pgdata), uploads/backups/logs
# (hr-runtime), packages and hr-data.json are not in git and are left alone.
#   Desktop icon "อัปเดตระบบ HR": first time installs Git if missing (winget) and asks to sign in to GitHub once.
#   -Auto: started by the "อัปเดต" button in the web page. No questions, no windows; progress goes to
#          hr-runtime\update-status.json and hr-runtime\update.log, and the system is started again quietly.
param([switch]$Auto)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtime = Join-Path $root 'hr-runtime'
$repo = 'https://github.com/thnphisaltpt-afk/tpt-hr.git'
Set-Location -LiteralPath $root
[void][IO.Directory]::CreateDirectory($runtime)
$log = Join-Path $runtime 'update.log'
$statusFile = Join-Path $runtime 'update-status.json'
function Say([string]$t, [string]$c = 'Gray') { if (!$Auto) { Write-Host $t -ForegroundColor $c }; Add-Content -LiteralPath $log -Value "$(Get-Date -Format s)  $t" -Encoding UTF8 }
function Status([string]$state, [string]$msg) {
    $o = @{ state = $state; message = $msg; at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($statusFile, $o, (New-Object Text.UTF8Encoding $false))
}
function Fail([string]$t) {
    Say $t 'Red'
    if ($Auto) {
        Status 'failed' $t
        # Never leave the company without the system: start the version that is here.
        & (Join-Path $PSScriptRoot 'start-hr.ps1') -Quiet
    } else { Read-Host 'กด Enter เพื่อปิดหน้าต่างนี้' }
    exit 1
}
if ($Auto) { $env:GIT_TERMINAL_PROMPT = '0'; $env:GCM_INTERACTIVE = 'never'; Status 'running' 'กำลังอัปเดต' }
try {
    $git = (Get-Command git.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (!$git) { foreach ($p in @("$env:ProgramFiles\Git\cmd\git.exe", "${env:ProgramFiles(x86)}\Git\cmd\git.exe")) { if (Test-Path $p) { $git = $p } } }
    if (!$git) {
        if ($Auto) { Fail 'เครื่องนี้ยังไม่มี Git — กดไอคอน "อัปเดตระบบ HR" บนเครื่องหลักหนึ่งครั้ง' }
        if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) { Fail 'ไม่พบ Git และ winget — ติดตั้ง Git จาก https://git-scm.com แล้วเปิดใหม่' }
        Say 'กำลังติดตั้ง Git (ครั้งแรกครั้งเดียว อาจมีหน้าต่างขออนุญาต ให้กด Yes)' 'Cyan'
        & winget.exe install --id Git.Git -e --silent --accept-package-agreements --accept-source-agreements
        $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
        $git = (Get-Command git.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
        if (!$git) { Fail 'ติดตั้ง Git ไม่สำเร็จ — ติดตั้งจาก https://git-scm.com แล้วเปิดใหม่' }
    }
    # A folder that came from a zip is not a git checkout yet: attach it to the repository (files stay where they are).
    if (!(Test-Path (Join-Path $root '.git'))) {
        & $git init -q -b main
        & $git remote add origin $repo
    }
    Say 'กำลังตรวจรุ่นล่าสุดจาก GitHub (ครั้งแรกจะมีหน้าต่างให้ล็อกอิน GitHub)' 'Cyan'
    & $git -c credential.helper=manager fetch -q --depth 1 origin main
    if ($LASTEXITCODE -ne 0) { Fail 'ดึงรุ่นล่าสุดไม่ได้ — ตรวจอินเทอร์เน็ต และล็อกอิน GitHub ด้วยบัญชีที่เข้า repo tpt-hr ได้' }
    $before = (& $git rev-parse --verify -q HEAD 2>$null)
    $after = (& $git rev-parse FETCH_HEAD).Trim()
    if ($before -and $before.Trim() -eq $after) {
        Say 'เป็นรุ่นล่าสุดอยู่แล้ว' 'Green'
        if ($Auto) { Status 'done' 'เป็นรุ่นล่าสุดอยู่แล้ว' } else { Start-Sleep -Seconds 3 }
        exit 0
    }
    Say 'พบรุ่นใหม่ กำลังปิดระบบเพื่ออัปเดต' 'Cyan'
    & (Join-Path $PSScriptRoot 'stop-hr.ps1') | Out-Null
    & $git reset -q --hard FETCH_HEAD
    if ($LASTEXITCODE -ne 0) { Fail 'อัปเดตไฟล์ไม่สำเร็จ' }
    Say 'อัปเดตแล้ว กำลังเปิดระบบ (ปรับฐานข้อมูลและเตรียมโปรแกรมใหม่ อาจใช้เวลาสักครู่)' 'Green'
    # Run the freshly updated launcher: it installs new packages, applies database changes and rebuilds.
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if ($Auto) {
        & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'scripts\start-hr.ps1') -Quiet
        if ($LASTEXITCODE -ne 0) { Status 'failed' 'อัปเดตไฟล์แล้ว แต่เปิดระบบไม่สำเร็จ — ดู hr-runtime\launcher.log หรือกดไอคอน "ระบบ HR TPT"'; exit 1 }
        Status 'done' 'อัปเดตเสร็จแล้ว'
    } else {
        & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'scripts\start-hr.ps1')
    }
} catch { Fail $_.Exception.Message }
