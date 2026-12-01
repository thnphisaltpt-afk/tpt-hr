# One-time https for the LAN (the "เปิดใช้ https ในวงแลน" file). Makes a certificate for this PC's names and LAN
# addresses with Windows' own New-SelfSignedCertificate (valid 10 years), saves it as hr-runtime\https.pfx with a
# random password, and the public part as hr-runtime\https.cer for phones that want to trust it.
# Run it again after the PC's IP address changes. Restarts the system so the https window starts.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $root 'hr-runtime'
[void][IO.Directory]::CreateDirectory($runtime)
$ips = @(try { [Net.Dns]::GetHostAddresses([Net.Dns]::GetHostName()) | Where-Object { $_.AddressFamily -eq 'InterNetwork' -and -not $_.ToString().StartsWith('169.254.') } | ForEach-Object { $_.ToString() } } catch { @() })
$ips = @('127.0.0.1') + $ips | Select-Object -Unique
$dns = @('localhost', $env:COMPUTERNAME) | Select-Object -Unique
$san = '2.5.29.17={text}' + ((@($dns | ForEach-Object { "DNS=$_" }) + @($ips | ForEach-Object { "IPAddress=$_" })) -join '&')
$cert = New-SelfSignedCertificate -Subject "CN=TPT HR ($env:COMPUTERNAME)" -FriendlyName 'TPT HR https' -TextExtension @($san) `
    -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -NotAfter (Get-Date).AddYears(10) -CertStoreLocation 'Cert:\CurrentUser\My'
$pass = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 32 | ForEach-Object { [char]$_ })
Export-PfxCertificate -Cert $cert -FilePath (Join-Path $runtime 'https.pfx') -Password (ConvertTo-SecureString $pass -AsPlainText -Force) | Out-Null
[IO.File]::WriteAllText((Join-Path $runtime 'https.pass'), $pass)
Export-Certificate -Cert $cert -FilePath (Join-Path $runtime 'https.cer') | Out-Null
Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -Force   # the files are what the proxy uses
Write-Host 'สร้างใบรับรอง https แล้ว สำหรับ:' -ForegroundColor Green
foreach ($ip in $ips | Where-Object { $_ -ne '127.0.0.1' }) { Write-Host "   https://${ip}:3443" -ForegroundColor Green }
Write-Host ''
Write-Host 'กำลังเปิดระบบใหม่เพื่อเริ่ม https...' -ForegroundColor Cyan
& cmd.exe /c "`"$(Join-Path $root 'ปิดระบบ.bat')`" /quiet" | Out-Null
& cmd.exe /c "`"$(Join-Path $root 'เปิดระบบ.bat')`""
