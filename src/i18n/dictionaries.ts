/** Panel metinleri. Üç dilde aynı anahtarlar zorunlu (tests/i18n.test.ts kontrol eder). */

const tr = {
  nav: {
    overview: 'Genel', dashboard: 'Dashboard', sites: 'Web siteleri', seo: 'SEO', analyzer: 'Site analizi', keywords: 'Anahtar kelimeler',
    competitors: 'Rakipler', google: 'Google', content: 'AI içerik', visibility: 'AI görünürlük', reports: 'Raporlar',
    settings: 'Ayarlar', integrations: 'Entegrasyonlar', admin: 'Yönetim', logout: 'Çıkış yap', language: 'Dil',
  },
  status: { live: 'Canlı veri', waiting: 'Bağlantı bekliyor', empty: 'Henüz veri yok', stage: 'Aşama' },
  auth: {
    loginTitle: 'Giriş yap', registerTitle: 'Hesap oluştur', subtitle: 'AI destekli SEO platformu',
    name: 'Ad / Firma', email: 'E-posta', password: 'Şifre', passwordHint: 'En az 10 karakter',
    loginBtn: 'Giriş yap', registerBtn: 'Hesap oluştur', noAccount: 'Hesabın yok mu?', haveAccount: 'Zaten hesabın var mı?',
    signupClosed: 'Yeni kayıt şu anda kapalı.', invalid: 'E-posta veya şifre hatalı.', error: 'Bir hata oluştu. Lütfen tekrar dene.',
    tooMany: 'Çok fazla deneme. Bir dakika sonra tekrar dene.',
  },
  dash: {
    title: 'Dashboard', subtitle: 'Bütün sitelerinin SEO durumu tek ekranda.',
    sites: 'Kayıtlı site', score: 'Ortalama SEO puanı', traffic: 'Organik trafik', rankings: 'Takip edilen kelime',
    issues: 'Açık SEO hatası', published: 'Yayınlanan makale', aiContent: 'AI içerik',
    recent: 'Son analizler', chart: 'Aylık SEO performansı', tasks: 'Yapılacak SEO görevleri',
    noAnalysis: 'Henüz analiz yapılmadı. Site analizi Aşama 2 ile gelecek.',
    noTasks: 'Açık görev yok. Analizden sonra görevler burada önceliğe göre sıralanır.',
    noChart: 'Grafik için en az bir aylık gerçek veri gerekiyor. Tahmini veri gösterilmez.',
    gscNeeded: 'Search Console bağlanınca görünür', providerNeeded: 'Veri sağlayıcı bağlanınca görünür',
    addFirst: 'İlk siteni ekle', analysisNeeded: 'İlk analizden sonra görünür',
  },
  sites: {
    title: 'Web siteleri', subtitle: 'Analiz edilecek ve takip edilecek siteler.',
    url: 'Site adresi', urlPh: 'ornek.at', name: 'Görünen ad (isteğe bağlı)', language: 'Ana dil', add: 'Site ekle',
    remove: 'Sil', confirmRemove: 'Bu site ve bütün verileri silinsin mi?', empty: 'Henüz site eklenmedi.',
    added: 'Site eklendi.', removed: 'Site silindi.', addedOn: 'Eklendi', limitInfo: 'Paket limiti',
    errors: {
      empty: 'Adres boş olamaz.', invalid: 'Geçerli bir adres değil.', protocol: 'Sadece http ve https desteklenir.',
      credentials: 'Adreste kullanıcı adı/şifre olamaz.', port: 'Sadece standart portlar (80/443) desteklenir.',
      ip_literal: 'IP adresi yerine alan adı gir.', local_host: 'Yerel/iç ağ adresleri eklenemez.', no_tld: 'Alan adı eksik (ör. ornek.at).',
      duplicate: 'Bu site zaten ekli.', limit: 'Paketindeki site limitine ulaştın.',
    },
  },
  integrations: {
    title: 'Entegrasyonlar', subtitle: 'Harici servislerin durumu. Anahtarlar sadece sunucuda tutulur, burada gösterilmez.',
    configured: 'Yapılandırıldı', missing: 'Eksik', stage: 'Gerekli olduğu aşama',
    services: {
      pagespeed: 'Google PageSpeed Insights – hız ve mobil uyumluluk', ai: 'AI sağlayıcı (Claude / OpenAI) – içerik ve öneriler',
      dataforseo: 'DataForSEO – arama hacmi, zorluk, sıralama', google: 'Google OAuth – Search Console bağlantısı',
      stripe: 'Stripe – abonelik ve ödeme', redis: 'Redis – arka plan görevleri',
    },
    howto: 'Eksik bir servisi eklemek için sunucudaki .env dosyasına anahtarı yaz ve uygulamayı yeniden başlat.',
  },
  modules: {
    title: 'Bu modül hazırlanıyor', body: 'Bu özellik henüz aktif değil. Çalışmıyor gibi gösterilmez; tamamlandığında burada açılacak.',
    analyzer: 'Siteyi tarar; başlık, meta, H1/H2, ALT, kırık link, hız, mobil, sitemap, robots, canonical ve index durumunu kontrol eder. Her hata için çözüm önerir.',
    keywords: 'Arama hacmi, zorluk, arama amacı, ilgili ve uzun kuyruklu kelimeler, gruplama ve sıralama takibi. Veriler gerçek sağlayıcıdan gelir.',
    competitors: 'Rakip sitelerin SEO yapısı, görünür kelimeleri, içerik stratejisi, güçlü/zayıf yönleri ve içerik fırsatları.',
    google: 'Search Console: tıklama, gösterim, CTR, ortalama pozisyon, en çok trafik getiren sayfalar ve tarih karşılaştırması.',
    content: 'SEO uyumlu makale, başlık, meta, H1-H3 yapısı, iç link ve FAQ. Düzenle, kaydet, onayla; onaysız hiçbir şey yayınlanmaz.',
    visibility: 'Markanın ChatGPT, Gemini ve diğer AI cevaplarında geçip geçmediğini takip eder. Görünürlük garantisi verilmez.',
    reports: 'Aylık otomatik SEO raporu ve PDF: trafik değişimi, sıralamalar, yapılan işler, düzeltilen hatalar ve öneriler.',
    admin: 'Müşteri, abonelik, kullanım limiti, AI kullanımı ve ödeme durumu yönetimi.',
  },
};

type Dict = typeof tr;

const de: Dict = {
  nav: {
    overview: 'Übersicht', dashboard: 'Dashboard', sites: 'Websites', seo: 'SEO', analyzer: 'Website-Analyse', keywords: 'Keywords',
    competitors: 'Wettbewerber', google: 'Google', content: 'KI-Inhalte', visibility: 'KI-Sichtbarkeit', reports: 'Berichte',
    settings: 'Einstellungen', integrations: 'Integrationen', admin: 'Verwaltung', logout: 'Abmelden', language: 'Sprache',
  },
  status: { live: 'Live-Daten', waiting: 'Verbindung ausstehend', empty: 'Noch keine Daten', stage: 'Phase' },
  auth: {
    loginTitle: 'Anmelden', registerTitle: 'Konto erstellen', subtitle: 'KI-gestützte SEO-Plattform',
    name: 'Name / Firma', email: 'E-Mail', password: 'Passwort', passwordHint: 'Mindestens 10 Zeichen',
    loginBtn: 'Anmelden', registerBtn: 'Konto erstellen', noAccount: 'Noch kein Konto?', haveAccount: 'Schon ein Konto?',
    signupClosed: 'Die Registrierung ist derzeit geschlossen.', invalid: 'E-Mail oder Passwort falsch.', error: 'Ein Fehler ist aufgetreten. Bitte erneut versuchen.',
    tooMany: 'Zu viele Versuche. Bitte in einer Minute erneut versuchen.',
  },
  dash: {
    title: 'Dashboard', subtitle: 'Der SEO-Status aller Websites auf einen Blick.',
    sites: 'Websites', score: 'Ø SEO-Score', traffic: 'Organischer Traffic', rankings: 'Verfolgte Keywords',
    issues: 'Offene SEO-Fehler', published: 'Veröffentlichte Artikel', aiContent: 'KI-Inhalte',
    recent: 'Letzte Analysen', chart: 'Monatliche SEO-Performance', tasks: 'Offene SEO-Aufgaben',
    noAnalysis: 'Noch keine Analyse. Die Website-Analyse kommt mit Phase 2.',
    noTasks: 'Keine offenen Aufgaben. Nach der Analyse erscheinen sie hier nach Priorität.',
    noChart: 'Für das Diagramm wird mindestens ein Monat echter Daten benötigt. Schätzwerte werden nicht angezeigt.',
    gscNeeded: 'Sichtbar nach Verbindung mit der Search Console', providerNeeded: 'Sichtbar nach Verbindung eines Datenanbieters',
    addFirst: 'Erste Website hinzufügen', analysisNeeded: 'Sichtbar nach der ersten Analyse',
  },
  sites: {
    title: 'Websites', subtitle: 'Websites, die analysiert und verfolgt werden.',
    url: 'Website-Adresse', urlPh: 'beispiel.at', name: 'Anzeigename (optional)', language: 'Hauptsprache', add: 'Website hinzufügen',
    remove: 'Löschen', confirmRemove: 'Diese Website und alle Daten löschen?', empty: 'Noch keine Website hinzugefügt.',
    added: 'Website hinzugefügt.', removed: 'Website gelöscht.', addedOn: 'Hinzugefügt', limitInfo: 'Paketlimit',
    errors: {
      empty: 'Adresse darf nicht leer sein.', invalid: 'Keine gültige Adresse.', protocol: 'Nur http und https werden unterstützt.',
      credentials: 'Die Adresse darf keine Zugangsdaten enthalten.', port: 'Nur Standardports (80/443) werden unterstützt.',
      ip_literal: 'Bitte einen Domainnamen statt einer IP-Adresse eingeben.', local_host: 'Lokale/interne Adressen sind nicht erlaubt.', no_tld: 'Domain unvollständig (z. B. beispiel.at).',
      duplicate: 'Diese Website ist bereits vorhanden.', limit: 'Das Website-Limit Ihres Pakets ist erreicht.',
    },
  },
  integrations: {
    title: 'Integrationen', subtitle: 'Status der externen Dienste. Schlüssel liegen nur auf dem Server und werden hier nicht angezeigt.',
    configured: 'Eingerichtet', missing: 'Fehlt', stage: 'Benötigt ab Phase',
    services: {
      pagespeed: 'Google PageSpeed Insights – Geschwindigkeit & Mobil', ai: 'KI-Anbieter (Claude / OpenAI) – Inhalte & Empfehlungen',
      dataforseo: 'DataForSEO – Suchvolumen, Schwierigkeit, Rankings', google: 'Google OAuth – Search-Console-Verbindung',
      stripe: 'Stripe – Abos & Zahlungen', redis: 'Redis – Hintergrundaufgaben',
    },
    howto: 'Um einen fehlenden Dienst hinzuzufügen, den Schlüssel in die .env-Datei auf dem Server eintragen und die App neu starten.',
  },
  modules: {
    title: 'Dieses Modul wird vorbereitet', body: 'Diese Funktion ist noch nicht aktiv. Sie wird nicht als funktionierend dargestellt und erscheint hier, sobald sie fertig ist.',
    analyzer: 'Crawlt die Website und prüft Titel, Meta, H1/H2, ALT, defekte Links, Geschwindigkeit, Mobil, Sitemap, Robots, Canonical und Indexierung – mit Lösungsvorschlag je Fehler.',
    keywords: 'Suchvolumen, Schwierigkeit, Suchintention, verwandte und Long-Tail-Keywords, Gruppierung und Ranking-Tracking – mit echten Anbieterdaten.',
    competitors: 'SEO-Struktur, sichtbare Keywords, Content-Strategie, Stärken/Schwächen und Content-Chancen der Wettbewerber.',
    google: 'Search Console: Klicks, Impressionen, CTR, Ø Position, Top-Seiten und Zeitraumvergleich.',
    content: 'SEO-Artikel mit Titel, Meta, H1–H3, internen Links und FAQ. Bearbeiten, speichern, freigeben – nichts wird ohne Freigabe veröffentlicht.',
    visibility: 'Verfolgt, ob die Marke in Antworten von ChatGPT, Gemini und anderen KI-Systemen erscheint. Keine Sichtbarkeitsgarantie.',
    reports: 'Automatischer monatlicher SEO-Bericht als PDF: Traffic, Rankings, erledigte Arbeiten, behobene Fehler und Empfehlungen.',
    admin: 'Verwaltung von Kunden, Abos, Nutzungslimits, KI-Verbrauch und Zahlungsstatus.',
  },
};

const en: Dict = {
  nav: {
    overview: 'Overview', dashboard: 'Dashboard', sites: 'Websites', seo: 'SEO', analyzer: 'Site analysis', keywords: 'Keywords',
    competitors: 'Competitors', google: 'Google', content: 'AI content', visibility: 'AI visibility', reports: 'Reports',
    settings: 'Settings', integrations: 'Integrations', admin: 'Administration', logout: 'Sign out', language: 'Language',
  },
  status: { live: 'Live data', waiting: 'Connection pending', empty: 'No data yet', stage: 'Phase' },
  auth: {
    loginTitle: 'Sign in', registerTitle: 'Create account', subtitle: 'AI-powered SEO platform',
    name: 'Name / Company', email: 'Email', password: 'Password', passwordHint: 'At least 10 characters',
    loginBtn: 'Sign in', registerBtn: 'Create account', noAccount: 'No account yet?', haveAccount: 'Already have an account?',
    signupClosed: 'Registration is currently closed.', invalid: 'Wrong email or password.', error: 'Something went wrong. Please try again.',
    tooMany: 'Too many attempts. Please try again in a minute.',
  },
  dash: {
    title: 'Dashboard', subtitle: 'The SEO status of all your websites at a glance.',
    sites: 'Websites', score: 'Avg. SEO score', traffic: 'Organic traffic', rankings: 'Tracked keywords',
    issues: 'Open SEO issues', published: 'Published articles', aiContent: 'AI content',
    recent: 'Recent analyses', chart: 'Monthly SEO performance', tasks: 'Open SEO tasks',
    noAnalysis: 'No analysis yet. Site analysis arrives with phase 2.',
    noTasks: 'No open tasks. After an analysis they appear here by priority.',
    noChart: 'The chart needs at least one month of real data. Estimates are never shown.',
    gscNeeded: 'Visible once Search Console is connected', providerNeeded: 'Visible once a data provider is connected',
    addFirst: 'Add your first website', analysisNeeded: 'Visible after the first analysis',
  },
  sites: {
    title: 'Websites', subtitle: 'Websites to analyse and track.',
    url: 'Website address', urlPh: 'example.com', name: 'Display name (optional)', language: 'Main language', add: 'Add website',
    remove: 'Delete', confirmRemove: 'Delete this website and all its data?', empty: 'No websites yet.',
    added: 'Website added.', removed: 'Website deleted.', addedOn: 'Added', limitInfo: 'Plan limit',
    errors: {
      empty: 'Address cannot be empty.', invalid: 'Not a valid address.', protocol: 'Only http and https are supported.',
      credentials: 'The address must not contain credentials.', port: 'Only standard ports (80/443) are supported.',
      ip_literal: 'Please enter a domain name instead of an IP address.', local_host: 'Local/internal addresses are not allowed.', no_tld: 'Incomplete domain (e.g. example.com).',
      duplicate: 'This website already exists.', limit: 'You have reached the website limit of your plan.',
    },
  },
  integrations: {
    title: 'Integrations', subtitle: 'Status of external services. Keys live only on the server and are never shown here.',
    configured: 'Configured', missing: 'Missing', stage: 'Needed from phase',
    services: {
      pagespeed: 'Google PageSpeed Insights – speed & mobile', ai: 'AI provider (Claude / OpenAI) – content & suggestions',
      dataforseo: 'DataForSEO – search volume, difficulty, rankings', google: 'Google OAuth – Search Console connection',
      stripe: 'Stripe – subscriptions & payments', redis: 'Redis – background jobs',
    },
    howto: 'To add a missing service, put its key into the .env file on the server and restart the app.',
  },
  modules: {
    title: 'This module is being prepared', body: 'This feature is not active yet. It is never shown as working; it will open here once finished.',
    analyzer: 'Crawls the site and checks titles, meta, H1/H2, ALT, broken links, speed, mobile, sitemap, robots, canonical and indexing – with a fix for each issue.',
    keywords: 'Search volume, difficulty, intent, related and long-tail keywords, grouping and rank tracking – from real data providers.',
    competitors: 'Competitors’ SEO structure, visible keywords, content strategy, strengths/weaknesses and content opportunities.',
    google: 'Search Console: clicks, impressions, CTR, average position, top pages and date comparison.',
    content: 'SEO articles with title, meta, H1–H3, internal links and FAQ. Edit, save, approve – nothing is published without approval.',
    visibility: 'Tracks whether the brand appears in ChatGPT, Gemini and other AI answers. No visibility guarantee.',
    reports: 'Automatic monthly SEO report as PDF: traffic, rankings, work done, fixed issues and recommendations.',
    admin: 'Manage customers, subscriptions, usage limits, AI usage and payment status.',
  },
};

export const dictionaries = { tr, de, en } as const;
export type Locale = keyof typeof dictionaries;
export const LOCALES: Locale[] = ['de', 'tr', 'en'];
export type { Dict };
