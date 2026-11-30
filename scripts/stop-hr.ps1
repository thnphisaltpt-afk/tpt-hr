# Stops the HR web server and its database (the "ปิดระบบ HR" icon). Data stays in .pgdata.
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtime = Join-Path $root 'hr-runtime'
$pgCtl = Join-Path $root 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'
foreach ($f in @('web.pid')) {
    $p = Join-Path $runtime $f
    if (Test-Path $p) { Stop-Process -Id ([int](Get-Content $p -Raw)) -Force -ErrorAction SilentlyContinue; Remove-Item $p -Force }
}
$data = Join-Path $root '.pgdata'
if ((Test-Path $pgCtl) -and (Test-Path (Join-Path $data 'postmaster.pid'))) { & $pgCtl -D $data stop -m fast -t 20 | Out-Null }
$p = Join-Path $runtime 'postgres.pid'
if (Test-Path $p) { Stop-Process -Id ([int](Get-Content $p -Raw)) -Force -ErrorAction SilentlyContinue; Remove-Item $p -Force }
Write-Host 'ปิดระบบ HR แล้ว' -ForegroundColor Green
Start-Sleep -Seconds 2
