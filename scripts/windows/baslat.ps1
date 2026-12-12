# XARIA SEO AI - Windows'ta baslatma
# Not: 'Stop' kullanilmaz; Windows PowerShell docker'in uyarilarini hata sayip pencereyi kapatiyordu
$ErrorActionPreference = 'Continue'
trap { Write-Host "`nBeklenmeyen hata: $_" -ForegroundColor Red; Read-Host 'Bu yaziyi Claude''a gonder. Kapatmak icin Enter'; exit 1 }
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root

function Yaz($m, $c = 'White') { Write-Host $m -ForegroundColor $c }
function Gizli { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
function GizliHex { $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join '' }

Yaz "`n=== XARIA SEO AI ===`n" 'Yellow'

# 1) Docker kurulu ve calisiyor mu?
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Yaz 'Docker Desktop bulunamadi. Once https://www.docker.com/products/docker-desktop/ adresinden kur, bilgisayari yeniden baslat ve tekrar dene.' 'Red'
  Read-Host 'Kapatmak icin Enter'; exit 1
}
$null = & docker info 2>&1
if ($LASTEXITCODE -ne 0) {
  Yaz 'Docker Desktop acik degil. Baslat menusunden Docker Desktop''u ac, "Engine running" yazisini bekle ve tekrar dene.' 'Red'
  Read-Host 'Kapatmak icin Enter'; exit 1
}

# 2) .env yoksa gizli anahtarlarla olustur (bir kere)
if (-not (Test-Path '.env')) {
  Yaz 'Ilk kurulum: gizli anahtarlar olusturuluyor...' 'Cyan'
  $envText = @"
POSTGRES_PASSWORD=$(GizliHex)
BETTER_AUTH_SECRET=$(Gizli)
ENCRYPTION_KEY=$(Gizli)
ALLOW_SIGNUP=false
DEFAULT_LOCALE=tr
WORKER_IN_APP=true
WORKER_CONCURRENCY=2
PAGESPEED_API_KEY=
"@
  [IO.File]::WriteAllText((Join-Path $root '.env'), $envText, (New-Object Text.UTF8Encoding($false)))
  Yaz '.env olusturuldu. Bu dosyayi silme ve kimseyle paylasma.' 'Green'
}

# 3) Baslat
Yaz 'Sistem baslatiliyor (ilk seferde 5-10 dakika surebilir)...' 'Cyan'
docker compose -f docker-compose.local.yml up -d --build
if ($LASTEXITCODE -ne 0) { Yaz 'Baslatma basarisiz. Yukaridaki hata mesajini Claude''a gonder.' 'Red'; Read-Host 'Kapatmak icin Enter'; exit 1 }

# 4) Hazir olmasini bekle
Yaz 'Hazir olmasi bekleniyor...' 'Cyan'
$ok = $false
for ($i = 0; $i -lt 90; $i++) {
  try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 'http://localhost:3000/api/health'; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch {}
  Start-Sleep -Seconds 2
}
if (-not $ok) {
  Yaz 'Sistem 3 dakikada acilmadi. Son kayitlar:' 'Red'
  docker compose -f docker-compose.local.yml logs --tail 40 app
  Read-Host 'Kapatmak icin Enter'; exit 1
}
Yaz "`nHazir: http://localhost:3000" 'Green'
Yaz 'Ilk acilista "Hesap olustur" ile kendi hesabini ac. Ilk hesap yonetici olur, sonra kayit kapanir.' 'Green'
Start-Process 'http://localhost:3000'
Start-Sleep -Seconds 3
