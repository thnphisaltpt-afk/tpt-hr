# Update the HR system in place from GitHub (the "อัปเดตระบบ HR" icon). Only program files change: the database
# (.pgdata), uploads/backups/logs (hr-runtime), packages and hr-data.json are not in git and are left alone.
# First time: installs Git if missing (winget) and asks to sign in to GitHub once (the repository is private).
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$repo = 'https://github.com/thnphisaltpt-afk/tpt-hr.git'
Set-Location -LiteralPath $root
function Fail([string]$t) { Write-Host $t -ForegroundColor Red; Read-Host 'กด Enter เพื่อปิดหน้าต่างนี้'; exit 1 }
try {
    $git = (Get-Command git.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (!$git) {
        if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) { Fail 'ไม่พบ Git และ winget — ติดตั้ง Git จาก https://git-scm.com แล้วเปิดใหม่' }
        Write-Host 'กำลังติดตั้ง Git (ครั้งแรกครั้งเดียว อาจมีหน้าต่างขออนุญาต ให้กด Yes)' -ForegroundColor Cyan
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
    Write-Host 'กำลังตรวจรุ่นล่าสุดจาก GitHub (ครั้งแรกจะมีหน้าต่างให้ล็อกอิน GitHub)' -ForegroundColor Cyan
    & $git -c credential.helper=manager fetch --depth 1 origin main
    if ($LASTEXITCODE -ne 0) { Fail 'ดึงรุ่นล่าสุดไม่ได้ — ตรวจอินเทอร์เน็ต และล็อกอิน GitHub ด้วยบัญชีที่เข้า repo tpt-hr ได้' }
    $before = (& $git rev-parse --verify -q HEAD 2>$null)
    $after = (& $git rev-parse FETCH_HEAD).Trim()
    if ($before -and $before.Trim() -eq $after) { Write-Host 'เป็นรุ่นล่าสุดอยู่แล้ว' -ForegroundColor Green; Start-Sleep -Seconds 3; exit 0 }
    Write-Host 'พบรุ่นใหม่ กำลังปิดระบบเพื่ออัปเดต' -ForegroundColor Cyan
    & (Join-Path $PSScriptRoot 'stop-hr.ps1') | Out-Null
    & $git reset -q --hard FETCH_HEAD
    if ($LASTEXITCODE -ne 0) { Fail 'อัปเดตไฟล์ไม่สำเร็จ' }
    Write-Host 'อัปเดตแล้ว กำลังเปิดระบบ (ปรับฐานข้อมูลและเตรียมโปรแกรมใหม่ อาจใช้เวลาสักครู่)' -ForegroundColor Green
    # Run the freshly updated launcher: it installs new packages, applies database changes and rebuilds.
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'scripts\start-hr.ps1')
} catch { Fail $_.Exception.Message }
