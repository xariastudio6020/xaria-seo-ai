# XARIA SEO AI - durdurma (veriler silinmez)
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
docker compose -f docker-compose.local.yml stop
Write-Host 'Durduruldu. Verilerin duruyor; tekrar baslatmak icin baslat.bat' -ForegroundColor Green
Start-Sleep -Seconds 3
