# XARIA SEO AI - yeni surumu kur (GitHub'dan yeni zip indirip bu klasore acildiktan sonra)
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
docker compose -f docker-compose.local.yml up -d --build
Write-Host 'Guncellendi: http://localhost:3000' -ForegroundColor Green
Start-Sleep -Seconds 3
