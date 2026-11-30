# One backup of all HR data and files into hr-runtime\backups (the "TPT HR Backup" task runs this).
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtime = Join-Path $root 'hr-runtime'
Set-Location -LiteralPath $root
$env:DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5453/tpthr?schema=public'
$env:UPLOAD_DIR = Join-Path $runtime 'uploads'
$env:BACKUP_DIR = Join-Path $runtime 'backups'
[void][IO.Directory]::CreateDirectory($env:BACKUP_DIR)
& npm.cmd run backup *>> (Join-Path $env:BACKUP_DIR 'auto-backup.log')
