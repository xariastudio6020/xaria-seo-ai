# XARIA SEO AI

AI destekli SEO otomasyon platformu. Web sitelerini analiz eder, SEO hatalarını bulur, içerik üretir,
anahtar kelimeleri araştırır ve performansı takip eder.

> **Kural:** Gerçek veri bağlantısı olmayan hiçbir şey çalışıyormuş gibi gösterilmez.
> Veri yoksa kartlarda "Bağlantı bekliyor" veya "Henüz veri yok" yazar; tahmini sayı gösterilmez.

## Durum

| Aşama | İçerik | Durum |
|---|---|---|
| 1 | Mimari, veritabanı, giriş/kayıt, dashboard, site ekleme, DE/TR/EN | ✅ Tamamlandı |
| 2 | Website Analyzer, teknik SEO kontrolü, SEO puanı, hata raporu | ✅ Tamamlandı |
| 3 | AI içerik üretici, Keyword Research, içerik yönetimi | ✅ Tamamlandı |
| 3+ | Düzeltme paketi (statik siteler: zip yükle → düzeltilmiş zip + rapor) | ✅ Tamamlandı |
| 4 | Google Search Console, rakip analizi, sıralama takibi | ✅ Tamamlandı |
| 5 | Otomatik optimizasyon (WordPress + FTP), aylık PDF rapor | ✅ Tamamlandı |
| 6 | AI görünürlük, Stripe abonelik, yönetim paneli | ✅ Tamamlandı |

## Teknoloji

- **Next.js 15 + TypeScript** – arayüz ve API tek projede
- **PostgreSQL + Drizzle ORM** – bütün kayıtlar; her tabloda `organization_id`
- **Better Auth** – e-posta/şifre girişi, oturum, giriş denemesi sınırı
- **Arka plan işleyici** – analiz kuyruğu PostgreSQL üzerinde (ek servis gerekmez), uygulamanın içinde çalışır
- **cheerio + undici** – HTML okuma ve SSRF korumalı HTTP istemcisi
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

## Website Analyzer (Aşama 2)

Site analizi sayfasından "Analizi başlat"a basılınca iş kuyruğa girer, işleyici siteyi tarar:

- **Tarama:** ana sayfa, linkler ve sitemap adresleri (yönetici 200, müşteri 50 sayfa), robots.txt kurallarına ve Crawl-delay'e uyar
- **Kontroller (44 tür):** HTTPS ve yönlendirme, www/www'siz, robots.txt, sitemap (geçerlilik, başka alan adı, hatalı adresler),
  hata veren sayfalar, aynı içerik iki adreste, noindex, canonical, başlık, meta açıklama, H1/H2, kelime sayısı, dil, Open Graph,
  yapılandırılmış veri, ALT metni, büyük görseller (CSS arka planları dahil), HTML içine gömülü görseller, sunucu cevap süresi,
  viewport (mobil), kırık iç/dış linkler, boş linkler
- **Hız:** `PAGESPEED_API_KEY` varsa Google PageSpeed (mobil + masaüstü). Yoksa "Bağlantı bekliyor" görünür, hız puanı uydurulmaz
- **Puan:** 0–100; hata önem derecesine göre (kritik/yüksek/orta/düşük). Kurallar `src/lib/analyzer/rules.ts`, puan `score.ts`
- **Sonuç:** her hata için üç dilde başlık + çözüm önerisi, etkilenen sayfalar, öncelikli görevler (dashboard),
  bir sonraki analizde düzelen hatalar "düzeltildi" olarak işaretlenir
- **Index durumu:** tarama verisine göre (noindex, canonical, robots, hata kodu). Google'daki gerçek index durumu Aşama 4'te Search Console ile

## Anahtar kelimeler ve AI içerik (Aşama 3)

**Anahtar kelimeler** (`/keywords`)
- DataForSEO bağlıysa: arama hacmi, zorluk, arama amacı, TBM, ilgili ve uzun kuyruklu kelimeler (3 istek ≈ 0,03 $)
- Bağlı değilse: AI ile sadece kelime **fikirleri** üretilir; hacim/zorluk sütunları boş kalır ve "AI önerisi" etiketi görünür
- Otomatik gruplama, seçilenleri kaydetme, "Takip et" işareti (sıralama takibi Aşama 4)
- Gerçek veri, sonradan gelen verisiz kayıtla asla silinmez

**AI içerik** (`/content`)
- Konu, hedef kelime, dil (DE/TR/EN/FR/IT/ES), üslup, uzunluk ve isteğe bağlı firma bilgileri
- Çıktı: başlık, meta başlık/açıklama, slug, H2/H3'lü metin, FAQ, iç link önerileri, ilgili kelimeler
- AI'ın uydurduğu iç linkler otomatik çıkarılır (sadece sitede taranmış sayfalara link verilir);
  fiyat/telefon gibi bilinmeyen bilgiler `[YER TUTUCU]` olarak kalır ve uyarı gösterilir
- Düzenleyici (Markdown + önizleme + Google önizlemesi), inceleme notu, onay akışı
  (onaylı içerik düzenlenirse tekrar taslak olur), HTML/Markdown dışa aktarma (FAQ JSON-LD dahil)
- Aylık AI içerik limiti paket bazında; her AI çağrısı `usage_events`'e yazılır

## Search Console, sıralama takibi, rakipler (Aşama 4)

- **Search Console:** Google ile bağlan (sadece okuma izni, PKCE, token veritabanında şifreli). Son 28 gün tıklama/gösterim/CTR/ortalama pozisyon ve önceki 28 günle karşılaştırma, günlük grafik, en çok tıklanan aramalar ve sayfalar, sitemap durumu. Günde bir otomatik güncellenir. Bağlantı kaldırılınca token Google'da da iptal edilir ve veriler silinir.
- **Sıralama takibi:** "Takip et" işaretli kelimeler. İki kaynak, ayrı gösterilir: Search Console (son 7 günün ortalama pozisyonu, ücretsiz) ve DataForSEO (canlı Google araması, ilk 100, kelime başına ~0,002 $; `RANK_CHECK_INTERVAL_HOURS`, varsayılan günde bir). Veri yoksa sıra yazılmaz; DataForSEO'da bulunamayan kelime "ilk 100'de yok" olarak gösterilir.
- **Rakip analizi:** en fazla 5 rakip. Kendi sitenle aynı kurallarla ve aynı sayfa sınırıyla (30) taranır: teknik skor, hatalar, kelime sayısı, blog sayfaları, yapısal veri, hreflang, ALT, hız. Fırsatlar sadece ölçülen farklardan yazılır. Kelime karşılaştırması (DataForSEO, isteğe bağlı, otomatik çalışmaz): rakibin sıralandığı ama senin ilk 100'de olmadığın kelimeler. Trafik/ziyaretçi tahmini yapılmaz.
- İşler PostgreSQL kuyruğunda çalışır (`jobs` tablosu): aynı iş iki kez kuyruğa girmez, geçici hatada 3 deneme.

### Google Search Console bağlantısını kurma (bir kere)

1. https://console.cloud.google.com → yeni proje (ör. "XARIA SEO").
2. **APIs & Services → Library** → "Google Search Console API" → **Enable**.
3. **Google Auth Platform → Branding**: uygulama adı "XARIA SEO", destek e-postası. **Audience**: "External". Test kullanıcısı olarak kendi Gmail adresini ekle.
4. **Clients → Create client → Web application**. "Authorized redirect URIs": `http://localhost:3000/api/google/callback` (sunucuya geçince `https://seo.xariastudio.com/api/google/callback` de eklenir).
5. Client ID ve Client secret'ı `.env` dosyasında `GOOGLE_CLIENT_ID` ve `GOOGLE_CLIENT_SECRET` satırlarına yaz, `guncelle.bat`.
6. Uygulamada **Search Console → Google ile bağlan**.

Not: Google uygulaması "Testing" durumundayken bağlantı 7 günde bir sona erer (sayfada "tekrar bağlan" çıkar). Kalıcı olması için Audience'ta **Publish app**; giriş sırasında "Google bu uygulamayı doğrulamadı" uyarısında *Gelişmiş → devam et*.

## Otomatik optimizasyon (Aşama 5)

**WordPress siteleri** (Otomatik optimizasyon menüsü):
1. WordPress → Kullanıcılar → Profil → *Uygulama şifreleri* → yeni şifre ("XARIA SEO"). Normal şifre kullanılmaz, istendiğinde WordPress'ten silinebilir.
2. SEO başlığı/açıklaması için **XARIA SEO Connector** eklentisi (sayfadan indirilir, WordPress → Eklentiler → Eklenti yükle). Yoast, Rank Math veya – SEO eklentisi yoksa – kendi alanlarını kullanır.
3. Sistem siteyi tarar ve **öneri** üretir: uzun/eksik/aynı başlık, uzun/kısa/eksik açıklama, ALT metni olmayan resimler (AI resmi görerek önerir). AI yoksa sadece kısaltma önerilir; eksik metin uydurulmaz.
4. Önerileri düzenleyip **seçtiklerini onaylarsın**. Onaylanmayan hiçbir şey değişmez. Uygulamadan hemen önce sitedeki değer okunur ve saklanır; tarama ile onay arasında sitede değiştiyse üzerine yazılmaz. Yazılan değer geri okunarak doğrulanır.
5. Her değişiklik **geri alınabilir** (sonradan elle değiştirildiyse dokunulmaz).
6. Onaylanmış AI içerikleri WordPress'e **taslak** (veya izin varsa yayında) olarak gönderilir.

**Statik siteler (HTML)**: Düzeltme paketi oluşturulduktan sonra aynı sayfada **Siteye yükle (FTP)**: bağlantı testi (klasörde index dosyası yoksa yüklemez) → onay kutusu → önce sunucudaki eski dosyaların yedeği → yükleme. Yedek indirilebilir, tek tıkla geri alınır. FTP şifresi kaydedilmez. Paket 48 saat saklanır.

**Aylık PDF rapor** (Raporlar): SEO puanı ve hatalar, Search Console tıklama/gösterim (önceki aya göre), en çok tıklanan aramalar ve sayfalar, sıralamalar, içerikler, sitede yapılan değişiklikler, rakipler, AI görünürlük, öncelikli işler. DE/TR/EN. Her ayın ilk günlerinde geçen ay için otomatik oluşturulur. Veri olmayan bölümde "veri yok" yazar.

## AI görünürlük, abonelik, yönetim (Aşama 6)

- **AI görünürlük**: site başına en fazla 20 soru. Bağlı servislere (Claude, ChatGPT API, Gemini, Perplexity) sorulur; markanın geçip geçmediği, kaçıncı sırada anıldığı, hangi rakiplerin geçtiği, kaynaklarda siteye link olup olmadığı kaydedilir. Haftada bir otomatik. Görünürlük garantisi verilmez; API cevapları uygulamalardan farklı olabilir.
- **Abonelik (Stripe)**: yeni müşteri `TRIAL_DAYS` gün PRO deneme ile başlar. Ödeme Stripe Checkout'ta yapılır (kart bilgisi bu sisteme gelmez), kart/fatura/iptal Stripe müşteri portalında. Durum sadece imzası doğrulanmış webhook ile değişir; aynı olay iki kez işlenmez. Deneme biterse veya abonelik iptal olursa hesap **kilitlenir**: veriler görünür, yeni iş başlatılamaz.
- **Yönetim** (sadece senin hesabın): müşteriler, paket/durum, bitiş tarihi, site sayısı, bu ayki AI kullanımı ve sağlayıcı maliyeti, aylık gelir (aktif abonelikler), elle paket değiştirme / gün ekleme, son işlemler.

### Stripe kurulumu (müşteriye satmaya başlarken)

1. dashboard.stripe.com → Ürünler: BASIC 49 €, PRO 99 €, BUSINESS 149 € (aylık, yinelenen). Her birinin fiyat ID'sini (`price_...`) `.env`'e yaz: `STRIPE_PRICE_BASIC/PRO/BUSINESS`.
2. Geliştiriciler → API anahtarları → gizli anahtar → `STRIPE_SECRET_KEY`.
3. Geliştiriciler → Webhook → uç nokta `https://seo.xariastudio.com/api/stripe/webhook`, olaylar: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed` → imza anahtarı → `STRIPE_WEBHOOK_SECRET`.
4. Ayarlar → Müşteri portalı: abonelik iptali ve paket değişikliğini aç.
5. Yeni kayıtları açmak için `ALLOW_SIGNUP=true`.

Not: Stripe webhook'u için sistemin internetten erişilebilir olması gerekir (sunucu). Kendi bilgisayarında çalışırken online ödeme çalışmaz; müşterileri Yönetim sayfasından elle yönetebilirsin.

## Düzeltme paketi (statik HTML siteler)

Menüde **Düzeltme paketi**. Sitenin dosyalarını zip olarak yüklersin (FTP'den indirdiğin klasör), sistem düzeltilmiş bir zip verir:

- `site/` → sadece değişen/yeni dosyalar. FTP'de sitenin ana klasörüne yüklenir (üzerine yaz). Önce yedek al.
- `RAPOR.html` → her değişikliğin önce/sonra hali ve elle bakman gerekenler. Bu dosya siteye yüklenmez.

Neler yapılır: uzun başlık/açıklama kısaltma (cümle sınırından), canonical, hreflang, `<html lang>`, Open Graph/Twitter, eksik viewport/charset, sitemap.xml ve robots.txt, büyük resimleri sıkıştırma (boyut ve görünüm aynı), HTML içine gömülü base64 resimleri dosyaya çıkarma, sadece senin girdiğin firma bilgisiyle LocalBusiness şeması.

Kurallar: tasarım, CSS ve sayfa metinleri değiştirilmez (sadece `<head>` ve resim dosyaları). Değişiklikler metin olarak eklenir, HTML yeniden yazılmaz; Diamond Limousine'in 13 sayfasında öncesi/sonrası ekran görüntüleri piksel ve konum olarak karşılaştırıldı, fark yok. AI bağlı değilse eksik açıklama ve ALT metinleri uydurulmaz, raporda listelenir. Siteye hiçbir şey otomatik yüklenmez; yüklemeyi sen yaparsın.

Güvenlik: zip yolu kaçışı (`../`), zip bombası, dosya sayısı ve boyut sınırları; oturum zorunlu; aynı anda firma başına tek iş.

## Güvenlik

- API anahtarları sadece sunucudaki `.env` dosyasında. Tarayıcıya hiçbir anahtar gönderilmez.
- Google ve WordPress bilgileri veritabanında **AES-256-GCM** ile şifreli tutulur.
- Her müşteri sadece kendi verisini görür. `tests/tenant.test.ts` bunu gerçek veritabanında test eder.
- Tarayıcı SSRF'e karşı korumalı: sadece http/https ve 80/443; alan adı DNS'te çözülür ve özel/iç ağ IP'si çıkarsa bağlanılmaz
  (kontrol bağlantı anında yapılır, DNS rebinding'e karşı); her yönlendirmede tekrar kontrol; süre ve boyut sınırı.
- İlk kayıt olan kullanıcı yönetici olur. Sonrasında kayıt kapalıdır (`ALLOW_SIGNUP=false`).
- Önemli işlemler `audit_logs` tablosuna yazılır.

## Kendi Windows bilgisayarında çalıştırma (ücretsiz)

1. **Docker Desktop**'ı kur: https://www.docker.com/products/docker-desktop/ → kurulumdan sonra bilgisayarı yeniden başlat,
   Docker Desktop'ı aç ve altta "Engine running" yazısını bekle.
2. GitHub'da bu repoda **Code → Download ZIP**. Zip'i ör. `C:\xaria-seo-ai` klasörüne aç.
3. Klasördeki **`baslat.bat`** dosyasına çift tıkla. İlk seferde 5–10 dakika sürer; bitince tarayıcı `http://localhost:3000` adresini açar.
4. **Hesap oluştur** ile kendi hesabını aç (ilk hesap yönetici olur), **Web siteleri**'nden siteni ekle, **Site analizi** → **Analizi başlat**.

- Durdurmak: `durdur.bat` (veriler silinmez). Tekrar başlatmak: `baslat.bat`.
- Yeni sürüm: yeni zip'i aynı klasöre aç (üzerine yaz, `.env` dosyasını silme) → `guncelle.bat`.
- Hız ölçümü için `.env` dosyasındaki `PAGESPEED_API_KEY=` satırına ücretsiz Google anahtarını yaz → `guncelle.bat`.
- Sistem sadece bilgisayar açıkken ve Docker Desktop çalışırken çalışır.

## Sunucuya kurulum (bir kere)

1. AB'de bir VPS kirala (ör. Hetzner, Ubuntu 24.04, 2 GB RAM yeterli) ve Docker kur:
   `curl -fsSL https://get.docker.com | sh`
2. Alan adının DNS'inde `seo.xariastudio.com` için sunucunun IP'sine bir **A kaydı** ekle.
3. Sunucuda:
   ```bash
   git clone https://github.com/xariastudio6020/xaria-seo-ai.git
   cd xaria-seo-ai
   cp .env.example .env
   nano .env      # POSTGRES_PASSWORD, BETTER_AUTH_SECRET, ENCRYPTION_KEY doldur (PAGESPEED_API_KEY önerilir)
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
