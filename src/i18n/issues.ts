/**
 * Her SEO hatası için başlık (t) ve çözüm önerisi (f). {n} = adet, {v} = değer.
 * Üç dilde aynı anahtarlar zorunlu (tests/i18n.test.ts kontrol eder).
 */
import type { IssueCode } from '@/lib/analyzer/rules';

type Text = { t: string; f: string };
type IssueTexts = Record<IssueCode, Text>;

const tr: IssueTexts = {
  homepage_unreachable: { t: 'Ana sayfa açılmıyor ({v})', f: 'Sunucunun çalıştığını, alan adının DNS kaydını ve SSL sertifikasını kontrol et. Ana sayfa açılmadan Google siteyi indeksleyemez.' },
  https_missing: { t: 'Site HTTPS kullanmıyor', f: 'Hosting panelinden ücretsiz bir SSL sertifikası (ör. Let’s Encrypt) etkinleştir ve bütün adresleri https:// ile yayınla. Google HTTPS’i sıralama sinyali olarak kullanır.' },
  http_no_redirect: { t: 'http:// adresi https:// adresine yönlenmiyor', f: 'Sunucuda http’den https’e kalıcı (301) yönlendirme kur. Aksi halde aynı içerik iki adreste görünür.' },
  host_duplicate: { t: 'Site hem www’li hem www’siz açılıyor ({v})', f: 'Tek bir ana adres seç ve diğerini ona 301 ile yönlendir. Böylece Google sinyalleri tek adreste toplar.' },
  robots_missing: { t: 'robots.txt bulunamadı', f: 'Sitenin ana klasörüne robots.txt ekle: “User-agent: *”, “Allow: /” ve sitemap adresini gösteren “Sitemap:” satırı yeterli.' },
  robots_blocks_all: { t: 'robots.txt bütün siteyi engelliyor', f: 'robots.txt içindeki “Disallow: /” satırını kaldır. Bu satır arama motorlarının siteyi taramasını tamamen engeller.' },
  sitemap_missing: { t: 'Sitemap bulunamadı', f: 'Bütün önemli sayfaları içeren bir sitemap.xml oluştur, ana klasöre koy, robots.txt’ye ekle ve Google Search Console’a gönder.' },
  sitemap_invalid: { t: 'Sitemap geçerli bir XML değil', f: 'Sitemap’in sitemaps.org formatında (<urlset> veya <sitemapindex>) olduğundan emin ol. Hatalı dosyayı Google okuyamaz.' },
  sitemap_not_in_robots: { t: 'robots.txt sitemap adresini göstermiyor', f: 'robots.txt dosyasına “Sitemap: https://alanadin/sitemap.xml” satırını ekle.' },
  sitemap_other_host: { t: 'Sitemap başka bir alan adını gösteriyor: {v}', f: 'robots.txt içindeki Sitemap satırını sitenin kendi alan adına çevir. Farklı bir alan adındaki sitemap bu site için dikkate alınmaz.' },
  sitemap_bad_urls: { t: 'Sitemap’te çalışmayan veya yönlenen {n} adres var', f: 'Sitemap’te sadece 200 kodu dönen, yönlendirme yapmayan son adresler olmalı. Hatalı adresleri düzelt veya sitemap’ten çıkar.' },
  not_in_sitemap: { t: 'Sayfa sitemap’te yok', f: 'Bu sayfa önemliyse sitemap.xml dosyasına ekle; Google yeni sayfaları sitemap üzerinden daha hızlı bulur.' },
  duplicate_content: { t: 'Aynı içerik iki adreste: {v}', f: 'Aynı sayfa iki farklı adresten açılıyor (ör. / ve /index.html). Linklerde tek adresi kullan ve diğerine canonical ekle veya 301 ile yönlendir.' },
  http_error: { t: 'Sayfa hata veriyor ({v})', f: 'Sayfayı düzelt veya kaldırıldıysa ilgili yeni sayfaya 301 ile yönlendir. Bu sayfaya giden linkleri de güncelle.' },
  noindex: { t: 'Sayfa “noindex” ile Google’dan gizlenmiş', f: 'Sayfa Google’da görünmeliyse meta robots / X-Robots-Tag içindeki noindex’i kaldır. Gizli kalacaksa sitemap’ten çıkar.' },
  canonical_missing: { t: 'Canonical etiketi yok', f: '<head> içine sayfanın kendi adresini gösteren <link rel="canonical" href="..."> ekle. Böylece kopya adresler tek sayfada birleşir.' },
  canonical_problem: { t: 'Canonical hatalı bir adresi gösteriyor: {v}', f: 'Canonical, sitenin kendi alan adında, açılan (200) ve doğru sayfayı göstermeli. Yanlış canonical sayfanın Google’dan düşmesine yol açabilir.' },
  title_missing: { t: 'Sayfa başlığı (title) yok', f: 'Her sayfaya ana anahtar kelimeyi ve markayı içeren, 50–60 karakterlik benzersiz bir <title> yaz.' },
  title_long: { t: 'Başlık çok uzun ({v} karakter)', f: 'Başlığı 60 karakterin altına indir; Google uzun başlıkları keser. Önemli kelimeleri başa al.' },
  title_short: { t: 'Başlık çok kısa ({v} karakter)', f: 'Başlığı anahtar kelime, yer (ör. şehir) ve marka ile 30–60 karaktere çıkar.' },
  title_duplicate: { t: 'Aynı başlık {n} sayfada kullanılıyor', f: 'Her sayfanın başlığı farklı olmalı ve o sayfanın içeriğini anlatmalı.' },
  desc_missing: { t: 'Meta açıklama yok', f: 'Sayfayı 120–155 karakterle özetleyen, ana kelimeyi ve bir çağrıyı (ör. “Jetzt buchen”) içeren bir meta description ekle.' },
  desc_long: { t: 'Meta açıklama çok uzun ({v} karakter)', f: 'Açıklamayı 155 karakterin altına indir; fazlası arama sonucunda kesilir.' },
  desc_short: { t: 'Meta açıklama çok kısa ({v} karakter)', f: 'Açıklamayı 120–155 karaktere çıkar; hizmeti, yeri ve faydayı anlat.' },
  desc_duplicate: { t: 'Aynı meta açıklama {n} sayfada kullanılıyor', f: 'Her sayfaya kendi içeriğine uygun farklı bir açıklama yaz.' },
  h1_missing: { t: 'H1 başlığı yok', f: 'Sayfanın ana konusunu ve anahtar kelimesini içeren tek bir <h1> ekle.' },
  h1_multiple: { t: 'Sayfada {n} adet H1 var', f: 'Sayfada tek bir H1 olsun; diğer başlıkları H2/H3 yap.' },
  thin_content: { t: 'İçerik çok az ({n} kelime)', f: 'Sayfaya en az 300 kelimelik faydalı metin ekle: hizmet detayları, sık sorulan sorular, bölge bilgisi. Az içerikli sayfalar zor sıralanır.' },
  lang_missing: { t: 'Sayfa dili (lang) belirtilmemiş', f: '<html> etiketine sayfanın dilini ekle, ör. <html lang="de">.' },
  og_missing: { t: 'Sosyal medya etiketleri (Open Graph) eksik', f: 'og:title, og:description ve og:image ekle; link WhatsApp, Facebook veya LinkedIn’de paylaşıldığında görsel ve başlık doğru görünür.' },
  structured_data_missing: { t: 'Ana sayfada yapılandırılmış veri yok', f: 'Ana sayfaya adres, telefon ve çalışma saatlerini içeren LocalBusiness (JSON-LD) ekle. Google firma bilgilerini daha iyi anlar.' },
  structured_data_invalid: { t: 'Yapılandırılmış veri (JSON-LD) bozuk', f: 'JSON-LD kodunu Google’ın Rich Results Test aracıyla kontrol et ve hatayı düzelt.' },
  img_alt_missing: { t: '{n} görselin ALT metni yok', f: 'Her anlamlı görsele içeriği anlatan kısa bir alt metni yaz (ör. alt="Mercedes S-Klasse Chauffeur Innsbruck"). Süs görselleri için alt="" kullan.' },
  img_large: { t: 'Görsel çok büyük ({v} KB)', f: 'Görseli en fazla 1920 px genişliğe küçült ve sıkıştır (JPEG kalite 75–80 veya WebP). Hedef: 300 KB’ın altı. Büyük görseller mobilde sayfayı yavaşlatır.' },
  inline_images: { t: 'HTML içine gömülü {n} görsel var ({v} KB)', f: 'Base64 olarak gömülmüş görselleri ayrı .jpg/.webp dosyalarına çıkar. Gömülü görseller önbelleğe alınamaz ve her sayfa açılışında yeniden indirilir.' },
  html_large: { t: 'HTML sayfası çok büyük ({v} KB)', f: 'Satır içi CSS/JS kodunu ayrı dosyalara taşı ve gereksiz kodu kaldır. Hedef: 200 KB’ın altı.' },
  slow_response: { t: 'Sunucu yavaş cevap veriyor ({v} ms)', f: 'Sunucu cevap süresi 600 ms’nin altında olmalı. Önbellek (cache) kullan, hostingi kontrol et veya daha hızlı bir pakete geç.' },
  perf_low: { t: 'Mobil hız puanı düşük ({v}/100)', f: 'Görselleri küçült, kullanılmayan JS/CSS’i kaldır, yazı tiplerini önceden yükle. PageSpeed raporundaki ilk 3 öneriyle başla.' },
  perf_medium: { t: 'Mobil hız puanı geliştirilebilir ({v}/100)', f: 'Görselleri WebP’ye çevir ve geç yükleme (loading="lazy") kullan; büyük ilk görseli öncelikli yükle.' },
  viewport_missing: { t: 'Mobil uyumluluk etiketi (viewport) yok', f: '<head> içine <meta name="viewport" content="width=device-width, initial-scale=1"> ekle. Google siteyi mobil sürümüne göre değerlendirir.' },
  broken_internal: { t: '{n} kırık iç link', f: 'Bu sayfadaki linkleri çalışan adreslere güncelle veya kaldırılan sayfalar için 301 yönlendirme kur.' },
  broken_external: { t: '{n} kırık dış link', f: 'Çalışmayan dış linkleri güncelle veya kaldır.' },
  placeholder_link: { t: '{n} boş link (href="#")', f: 'Hiçbir yere gitmeyen linkleri (ör. AGB, Impressum) gerçek sayfalara bağla veya kaldır.' },
  page_limit: { t: 'Sayfa limitine ulaşıldı ({n} sayfa)', f: 'Bu analizde ilk {n} sayfa tarandı. Daha büyük siteler için paket limitini artır.' },
};

const de: IssueTexts = {
  homepage_unreachable: { t: 'Startseite nicht erreichbar ({v})', f: 'Server, DNS-Eintrag und SSL-Zertifikat prüfen. Ohne erreichbare Startseite kann Google die Website nicht indexieren.' },
  https_missing: { t: 'Website verwendet kein HTTPS', f: 'Im Hosting ein kostenloses SSL-Zertifikat (z. B. Let’s Encrypt) aktivieren und alle Adressen über https:// ausliefern. Google nutzt HTTPS als Rankingsignal.' },
  http_no_redirect: { t: 'http:// leitet nicht auf https:// weiter', f: 'Eine dauerhafte 301-Weiterleitung von http auf https einrichten, sonst existiert der Inhalt doppelt.' },
  host_duplicate: { t: 'Website ist mit und ohne www erreichbar ({v})', f: 'Eine Hauptadresse wählen und die andere per 301 darauf weiterleiten, damit Google die Signale bündelt.' },
  robots_missing: { t: 'robots.txt nicht gefunden', f: 'Eine robots.txt im Hauptverzeichnis anlegen: „User-agent: *“, „Allow: /“ und eine „Sitemap:“-Zeile genügen.' },
  robots_blocks_all: { t: 'robots.txt sperrt die gesamte Website', f: 'Die Zeile „Disallow: /“ entfernen. Sie verhindert, dass Suchmaschinen die Website crawlen.' },
  sitemap_missing: { t: 'Keine Sitemap gefunden', f: 'Eine sitemap.xml mit allen wichtigen Seiten erstellen, in der robots.txt angeben und in der Google Search Console einreichen.' },
  sitemap_invalid: { t: 'Sitemap ist kein gültiges XML', f: 'Die Sitemap muss dem sitemaps.org-Format (<urlset> oder <sitemapindex>) entsprechen, sonst kann Google sie nicht lesen.' },
  sitemap_not_in_robots: { t: 'robots.txt nennt keine Sitemap', f: 'In der robots.txt die Zeile „Sitemap: https://ihre-domain/sitemap.xml“ ergänzen.' },
  sitemap_other_host: { t: 'Sitemap verweist auf eine andere Domain: {v}', f: 'Die Sitemap-Zeile in der robots.txt auf die eigene Domain ändern. Eine Sitemap auf fremder Domain wird für diese Website nicht berücksichtigt.' },
  sitemap_bad_urls: { t: '{n} Adressen in der Sitemap sind fehlerhaft oder leiten weiter', f: 'Die Sitemap darf nur finale Adressen mit Status 200 enthalten. Fehlerhafte Adressen korrigieren oder entfernen.' },
  not_in_sitemap: { t: 'Seite fehlt in der Sitemap', f: 'Wichtige Seiten in die sitemap.xml aufnehmen – Google findet neue Seiten über die Sitemap schneller.' },
  duplicate_content: { t: 'Gleicher Inhalt unter zwei Adressen: {v}', f: 'Dieselbe Seite ist unter zwei Adressen erreichbar (z. B. / und /index.html). In Links nur eine Adresse verwenden und für die andere einen Canonical oder eine 301-Weiterleitung setzen.' },
  http_error: { t: 'Seite liefert einen Fehler ({v})', f: 'Seite reparieren oder, falls entfernt, per 301 auf die passende neue Seite weiterleiten und interne Links anpassen.' },
  noindex: { t: 'Seite ist per „noindex“ für Google gesperrt', f: 'Soll die Seite bei Google erscheinen, noindex aus Meta-Robots / X-Robots-Tag entfernen. Andernfalls aus der Sitemap nehmen.' },
  canonical_missing: { t: 'Kein Canonical-Tag', f: 'Im <head> ein <link rel="canonical" href="..."> auf die eigene Adresse setzen, damit Duplikate zusammengeführt werden.' },
  canonical_problem: { t: 'Canonical verweist auf eine fehlerhafte Adresse: {v}', f: 'Der Canonical muss auf eine erreichbare (200) Seite der eigenen Domain zeigen. Ein falscher Canonical kann die Seite aus Google entfernen.' },
  title_missing: { t: 'Kein Seitentitel (title)', f: 'Jeder Seite einen einzigartigen Titel mit 50–60 Zeichen inkl. Haupt-Keyword und Marke geben.' },
  title_long: { t: 'Titel zu lang ({v} Zeichen)', f: 'Titel auf unter 60 Zeichen kürzen; Google schneidet lange Titel ab. Wichtige Begriffe nach vorne.' },
  title_short: { t: 'Titel zu kurz ({v} Zeichen)', f: 'Titel mit Keyword, Ort (z. B. Stadt) und Marke auf 30–60 Zeichen erweitern.' },
  title_duplicate: { t: 'Gleicher Titel auf {n} Seiten', f: 'Jede Seite braucht einen eigenen Titel, der ihren Inhalt beschreibt.' },
  desc_missing: { t: 'Keine Meta-Description', f: 'Eine Description mit 120–155 Zeichen, Haupt-Keyword und Handlungsaufforderung (z. B. „Jetzt buchen“) ergänzen.' },
  desc_long: { t: 'Meta-Description zu lang ({v} Zeichen)', f: 'Auf unter 155 Zeichen kürzen; der Rest wird im Suchergebnis abgeschnitten.' },
  desc_short: { t: 'Meta-Description zu kurz ({v} Zeichen)', f: 'Auf 120–155 Zeichen erweitern und Leistung, Ort und Nutzen beschreiben.' },
  desc_duplicate: { t: 'Gleiche Meta-Description auf {n} Seiten', f: 'Für jede Seite eine eigene, passende Description schreiben.' },
  h1_missing: { t: 'Keine H1-Überschrift', f: 'Eine einzige <h1> mit dem Hauptthema und Keyword der Seite einfügen.' },
  h1_multiple: { t: '{n} H1-Überschriften auf der Seite', f: 'Nur eine H1 verwenden; weitere Überschriften als H2/H3 auszeichnen.' },
  thin_content: { t: 'Wenig Inhalt ({n} Wörter)', f: 'Mindestens 300 Wörter hilfreichen Text ergänzen: Leistungsdetails, FAQ, Regionsinfos. Dünne Seiten ranken schwer.' },
  lang_missing: { t: 'Seitensprache (lang) fehlt', f: 'Im <html>-Tag die Sprache angeben, z. B. <html lang="de">.' },
  og_missing: { t: 'Open-Graph-Tags fehlen', f: 'og:title, og:description und og:image ergänzen, damit Links in WhatsApp, Facebook oder LinkedIn mit Bild und Titel erscheinen.' },
  structured_data_missing: { t: 'Keine strukturierten Daten auf der Startseite', f: 'LocalBusiness (JSON-LD) mit Adresse, Telefon und Öffnungszeiten ergänzen, damit Google die Firmendaten versteht.' },
  structured_data_invalid: { t: 'Strukturierte Daten (JSON-LD) fehlerhaft', f: 'JSON-LD mit dem Rich-Results-Test von Google prüfen und korrigieren.' },
  img_alt_missing: { t: '{n} Bilder ohne ALT-Text', f: 'Jedem aussagekräftigen Bild einen kurzen Alternativtext geben (z. B. alt="Mercedes S-Klasse Chauffeur Innsbruck"). Dekorative Bilder: alt="".' },
  img_large: { t: 'Bild zu groß ({v} KB)', f: 'Bild auf max. 1920 px Breite verkleinern und komprimieren (JPEG 75–80 oder WebP). Ziel: unter 300 KB. Große Bilder bremsen mobil.' },
  inline_images: { t: '{n} eingebettete Bilder im HTML ({v} KB)', f: 'Base64-Bilder in eigene .jpg/.webp-Dateien auslagern. Eingebettete Bilder werden nicht gecacht und bei jedem Aufruf neu geladen.' },
  html_large: { t: 'HTML-Seite zu groß ({v} KB)', f: 'Inline-CSS/JS in eigene Dateien auslagern und unnötigen Code entfernen. Ziel: unter 200 KB.' },
  slow_response: { t: 'Server antwortet langsam ({v} ms)', f: 'Die Serverantwort sollte unter 600 ms liegen. Caching aktivieren, Hosting prüfen oder schnelleres Paket wählen.' },
  perf_low: { t: 'Niedriger mobiler Speed-Score ({v}/100)', f: 'Bilder verkleinern, ungenutztes JS/CSS entfernen, Schriften vorladen. Mit den ersten 3 PageSpeed-Empfehlungen beginnen.' },
  perf_medium: { t: 'Mobiler Speed-Score ausbaufähig ({v}/100)', f: 'Bilder in WebP umwandeln, Lazy Loading nutzen und das große erste Bild priorisiert laden.' },
  viewport_missing: { t: 'Kein Viewport-Tag (Mobil)', f: '<meta name="viewport" content="width=device-width, initial-scale=1"> im <head> ergänzen. Google bewertet die mobile Version.' },
  broken_internal: { t: '{n} defekte interne Links', f: 'Links auf funktionierende Adressen ändern oder für entfernte Seiten 301-Weiterleitungen einrichten.' },
  broken_external: { t: '{n} defekte externe Links', f: 'Nicht funktionierende externe Links aktualisieren oder entfernen.' },
  placeholder_link: { t: '{n} leere Links (href="#")', f: 'Links ohne Ziel (z. B. AGB, Impressum) mit echten Seiten verbinden oder entfernen.' },
  page_limit: { t: 'Seitenlimit erreicht ({n} Seiten)', f: 'In dieser Analyse wurden die ersten {n} Seiten gecrawlt. Für größere Websites das Paketlimit erhöhen.' },
};

const en: IssueTexts = {
  homepage_unreachable: { t: 'Homepage is not reachable ({v})', f: 'Check the server, DNS record and SSL certificate. Google cannot index the site without a reachable homepage.' },
  https_missing: { t: 'Site does not use HTTPS', f: 'Enable a free SSL certificate (e.g. Let’s Encrypt) in your hosting and serve all addresses via https://. Google uses HTTPS as a ranking signal.' },
  http_no_redirect: { t: 'http:// does not redirect to https://', f: 'Set up a permanent 301 redirect from http to https, otherwise the content exists twice.' },
  host_duplicate: { t: 'Site loads both with and without www ({v})', f: 'Pick one main address and 301-redirect the other to it so Google consolidates signals.' },
  robots_missing: { t: 'robots.txt not found', f: 'Add a robots.txt to the root: “User-agent: *”, “Allow: /” and a “Sitemap:” line are enough.' },
  robots_blocks_all: { t: 'robots.txt blocks the whole site', f: 'Remove the “Disallow: /” line. It prevents search engines from crawling the site.' },
  sitemap_missing: { t: 'No sitemap found', f: 'Create a sitemap.xml with all important pages, reference it in robots.txt and submit it in Google Search Console.' },
  sitemap_invalid: { t: 'Sitemap is not valid XML', f: 'The sitemap must follow the sitemaps.org format (<urlset> or <sitemapindex>), otherwise Google cannot read it.' },
  sitemap_not_in_robots: { t: 'robots.txt does not reference a sitemap', f: 'Add the line “Sitemap: https://your-domain/sitemap.xml” to robots.txt.' },
  sitemap_other_host: { t: 'Sitemap points to another domain: {v}', f: 'Change the Sitemap line in robots.txt to your own domain. A sitemap on a different domain is ignored for this site.' },
  sitemap_bad_urls: { t: '{n} sitemap addresses are broken or redirect', f: 'The sitemap should only list final addresses returning 200. Fix or remove the broken ones.' },
  not_in_sitemap: { t: 'Page is missing from the sitemap', f: 'Add important pages to sitemap.xml – Google discovers new pages faster through the sitemap.' },
  duplicate_content: { t: 'Same content on two addresses: {v}', f: 'The same page loads from two addresses (e.g. / and /index.html). Use one address in links and add a canonical or a 301 redirect for the other.' },
  http_error: { t: 'Page returns an error ({v})', f: 'Fix the page or, if removed, 301-redirect it to the matching new page and update internal links.' },
  noindex: { t: 'Page is hidden from Google with “noindex”', f: 'If the page should appear in Google, remove noindex from meta robots / X-Robots-Tag. Otherwise remove it from the sitemap.' },
  canonical_missing: { t: 'No canonical tag', f: 'Add <link rel="canonical" href="..."> pointing to the page’s own address in <head> so duplicates are consolidated.' },
  canonical_problem: { t: 'Canonical points to a broken address: {v}', f: 'The canonical must point to a reachable (200) page on your own domain. A wrong canonical can remove the page from Google.' },
  title_missing: { t: 'No page title', f: 'Give each page a unique 50–60 character title including the main keyword and brand.' },
  title_long: { t: 'Title too long ({v} characters)', f: 'Shorten the title below 60 characters; Google truncates long titles. Put important words first.' },
  title_short: { t: 'Title too short ({v} characters)', f: 'Extend the title to 30–60 characters with keyword, location (e.g. city) and brand.' },
  title_duplicate: { t: 'Same title used on {n} pages', f: 'Every page needs its own title describing its content.' },
  desc_missing: { t: 'No meta description', f: 'Add a 120–155 character description with the main keyword and a call to action (e.g. “Book now”).' },
  desc_long: { t: 'Meta description too long ({v} characters)', f: 'Shorten it below 155 characters; the rest is cut off in search results.' },
  desc_short: { t: 'Meta description too short ({v} characters)', f: 'Extend it to 120–155 characters describing service, location and benefit.' },
  desc_duplicate: { t: 'Same meta description on {n} pages', f: 'Write a distinct, fitting description for each page.' },
  h1_missing: { t: 'No H1 heading', f: 'Add a single <h1> with the page’s main topic and keyword.' },
  h1_multiple: { t: '{n} H1 headings on the page', f: 'Use only one H1; mark other headings as H2/H3.' },
  thin_content: { t: 'Thin content ({n} words)', f: 'Add at least 300 words of helpful text: service details, FAQ, local information. Thin pages rank poorly.' },
  lang_missing: { t: 'Page language (lang) missing', f: 'Declare the language on the <html> tag, e.g. <html lang="de">.' },
  og_missing: { t: 'Open Graph tags missing', f: 'Add og:title, og:description and og:image so shared links show an image and title on WhatsApp, Facebook or LinkedIn.' },
  structured_data_missing: { t: 'No structured data on the homepage', f: 'Add LocalBusiness (JSON-LD) with address, phone and opening hours so Google understands your business details.' },
  structured_data_invalid: { t: 'Structured data (JSON-LD) is broken', f: 'Validate the JSON-LD with Google’s Rich Results Test and fix the error.' },
  img_alt_missing: { t: '{n} images without ALT text', f: 'Give each meaningful image a short alternative text (e.g. alt="Mercedes S-Class chauffeur Innsbruck"). Decorative images: alt="".' },
  img_large: { t: 'Image too large ({v} KB)', f: 'Resize to max. 1920 px wide and compress (JPEG 75–80 or WebP). Target: under 300 KB. Large images slow down mobile.' },
  inline_images: { t: '{n} images embedded in the HTML ({v} KB)', f: 'Move base64 images into separate .jpg/.webp files. Embedded images cannot be cached and are downloaded on every visit.' },
  html_large: { t: 'HTML page too large ({v} KB)', f: 'Move inline CSS/JS into separate files and remove unused code. Target: under 200 KB.' },
  slow_response: { t: 'Server responds slowly ({v} ms)', f: 'Server response should be under 600 ms. Enable caching, check the hosting or switch to a faster plan.' },
  perf_low: { t: 'Low mobile speed score ({v}/100)', f: 'Shrink images, remove unused JS/CSS, preload fonts. Start with the top 3 PageSpeed recommendations.' },
  perf_medium: { t: 'Mobile speed score can improve ({v}/100)', f: 'Convert images to WebP, use lazy loading and prioritise the large first image.' },
  viewport_missing: { t: 'No viewport tag (mobile)', f: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to <head>. Google evaluates the mobile version.' },
  broken_internal: { t: '{n} broken internal links', f: 'Point links to working addresses or set up 301 redirects for removed pages.' },
  broken_external: { t: '{n} broken external links', f: 'Update or remove external links that no longer work.' },
  placeholder_link: { t: '{n} empty links (href="#")', f: 'Connect links without a target (e.g. terms, imprint) to real pages or remove them.' },
  page_limit: { t: 'Page limit reached ({n} pages)', f: 'This analysis crawled the first {n} pages. Increase the plan limit for larger sites.' },
};

export const issueTexts = { tr, de, en } as const;

export function fill(s: string, data: { n?: number; v?: string | number } | null | undefined) {
  return s.replace(/\{n\}/g, String(data?.n ?? '')).replace(/\{v\}/g, String(data?.v ?? ''));
}

/**
 * Hata başlığı. Değer (v) yoksa şablondaki "({v} …)" ve ": {v}" kısımları atılır;
 * böylece birden çok sayfayı kapsayan gruplarda tek bir sayfanın değeri gösterilmez.
 */
export function issueTitle(locale: keyof typeof issueTexts, code: IssueCode, data: { n?: number; v?: string | number } | null | undefined) {
  let tpl = issueTexts[locale][code].t;
  if (data?.v === undefined || data.v === '') tpl = tpl.replace(/\s*\(\{v\}[^)]*\)/g, '').replace(/:\s*\{v\}/g, '').replace(/\s*\{v\}/g, '');
  if (data?.n === undefined) tpl = tpl.replace(/\s*\(\{n\}[^)]*\)/g, '');
  return fill(tpl, data);
}

const SUM_N = new Set<IssueCode>(['img_alt_missing', 'broken_internal', 'broken_external', 'placeholder_link', 'inline_images']);
const COUNT_N = new Set<IssueCode>(['title_duplicate', 'desc_duplicate']);
const MAX_N = new Set<IssueCode>(['h1_multiple']);

/** Birden çok sayfadaki aynı hata türü için başlık verisi: toplam, sayfa sayısı veya en büyük değer. */
export function groupData(code: IssueCode, items: { data: { n?: number; v?: string | number } | null }[]) {
  if (items.length === 1) return items[0].data ?? {};
  const ns = items.map((i) => i.data?.n ?? 0);
  if (SUM_N.has(code)) return { n: ns.reduce((a, b) => a + b, 0) };
  if (COUNT_N.has(code)) return { n: items.length };
  if (MAX_N.has(code)) return { n: Math.max(...ns) };
  return {};
}
