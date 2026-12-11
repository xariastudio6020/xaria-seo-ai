# XARIA SEO AI

AI destekli SEO otomasyon platformu. Web sitelerini analiz eder, SEO hatalarını bulur, içerik üretir,
anahtar kelimeleri araştırır ve performansı takip eder.

> **Kural:** Gerçek veri bağlantısı olmayan hiçbir şey çalışıyormuş gibi gösterilmez.
> Veri yoksa kartlarda "Bağlantı bekliyor" veya "Henüz veri yok" yazar; tahmini sayı gösterilmez.

## Durum

| Aşama | İçerik | Durum |
|---|---|---|
| 1 | Mimari, veritabanı, giriş/kayıt, dashboard, site ekleme, DE/TR/EN | ✅ Tamamlandı |
| 2 | Website Analyzer, teknik SEO kontrolü, SEO puanı, hata raporu | ⏳ Sıradaki |
| 3 | AI içerik üretici, Keyword Research, içerik yönetimi | — |
| 4 | Google Search Console, rakip analizi, sıralama takibi | — |
| 5 | Otomatik optimizasyon, WordPress, PDF rapor | — |
| 6 | AI Visibility Tracker, abonelik/ödeme, müşteri yönetimi | — |

## Teknoloji

- **Next.js 15 + TypeScript** – arayüz ve API tek projede
- **PostgreSQL + Drizzle ORM** – bütün kayıtlar; her tabloda `organization_id`
- **Better Auth** – e-posta/şifre girişi, oturum, giriş denemesi sınırı
- **Redis** – arka plan görevleri (Aşama 2'den itibaren)
- **Docker Compose + Caddy** – sunucuda tek komutla çalışır, HTTPS otomatik

## Klasörler

```
src/
  app/            Sayfalar (dashboard, sites, integrations, login, register) ve API
  components/     Arayüz parçaları
  db/schema.ts    Veritabanı tabloları
  db/tenant.ts    Müşteri verisi izolasyonu – bütün sorgular buradan geçer
  i18n/           Almanca, Türkçe, İngilizce metinler
  lib/            Ortam değişkenleri, giriş, şifreleme, adres güvenliği
drizzle/          Veritabanı migration dosyaları
tests/            Otomatik testler
```

## Güvenlik

- API anahtarları sadece sunucudaki `.env` dosyasında. Tarayıcıya hiçbir anahtar gönderilmez.
- Google ve WordPress bilgileri veritabanında **AES-256-GCM** ile şifreli tutulur.
- Her müşteri sadece kendi verisini görür. `tests/tenant.test.ts` bunu gerçek veritabanında test eder.
- Site adresleri SSRF'e karşı kontrol edilir: sadece http/https, standart portlar, IP adresi ve iç ağ adresleri yasak.
- İlk kayıt olan kullanıcı yönetici olur. Sonrasında kayıt kapalıdır (`ALLOW_SIGNUP=false`).
- Önemli işlemler `audit_logs` tablosuna yazılır.

## Sunucuya kurulum (bir kere)

1. AB'de bir VPS kirala (ör. Hetzner, Ubuntu 24.04, 2 GB RAM yeterli) ve Docker kur:
   `curl -fsSL https://get.docker.com | sh`
2. Alan adının DNS'inde `seo.xariastudio.com` için sunucunun IP'sine bir **A kaydı** ekle.
3. Sunucuda:
   ```bash
   git clone https://github.com/xariastudio6020/xaria-seo-ai.git
   cd xaria-seo-ai
   cp .env.example .env
   nano .env      # POSTGRES_PASSWORD, BETTER_AUTH_SECRET, ENCRYPTION_KEY doldur
   docker compose up -d --build
   ```
   Gizli değerleri üretmek için: `openssl rand -base64 32`
4. `https://seo.xariastudio.com/register` adresini aç ve kendi hesabını oluştur. İlk hesap yönetici olur.

Güncelleme: `git pull && docker compose up -d --build` (veritabanı güncellemesi otomatik yapılır).

## Bilgisayarda geliştirme

```bash
npm install
cp .env.example .env          # DATABASE_URL'i yerel PostgreSQL'e göre ayarla
npm run db:migrate
npm run dev                   # http://localhost:3000
```

## Testler

```bash
npm run typecheck
TEST_DATABASE_URL=postgres://... npm test    # izolasyon testleri için boş bir test veritabanı
```

GitHub'a her yüklemede testler otomatik çalışır (`.github/workflows/test.yml`).
