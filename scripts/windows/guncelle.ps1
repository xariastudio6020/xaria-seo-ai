# XARIA SEO AI - yeni surumu kur (yeni zip bu klasore acildiktan sonra)
$ErrorActionPreference = 'Continue'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
$null = & docker info 2>&1
if ($LASTEXITCODE -ne 0) { Write-Host 'Docker Desktop acik degil. "Engine running" yazisini bekle ve tekrar dene.' -ForegroundColor Red; Read-Host 'Kapatmak icin Enter'; exit 1 }
if (-not (Test-Path '.env')) { Write-Host '.env dosyasi yok. Eski klasordeki .env dosyasini buraya kopyala ya da baslat.bat calistir.' -ForegroundColor Red; Read-Host 'Kapatmak icin Enter'; exit 1 }
docker compose -f docker-compose.local.yml up -d --build
if ($LASTEXITCODE -ne 0) { Write-Host 'Guncelleme basarisiz. Yukaridaki hata mesajini Claude''a gonder.' -ForegroundColor Red; Read-Host 'Kapatmak icin Enter'; exit 1 }
Write-Host 'Guncellendi: http://localhost:3000' -ForegroundColor Green
Start-Process 'http://localhost:3000'
Start-Sleep -Seconds 3
