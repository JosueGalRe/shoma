import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const tr = {
  architecture: {
    conduit: {
      description: 'Her yeni telefon için onayını ister ve işlemlerini yerel League İstemcisi API’sine iletir.',
      label: 'Masaüstü · Yerel Rust',
    },
    eyebrow: 'Uçtan uca şifreleme',
    features: [
      {
        description: 'Masaya oturmadan önce lobi oluştur, sırayı değiştir, arkadaşlarını davet et ve koridor tercihlerini seç.',
        title: 'Lobi ve Grup Kurulumu',
      },
      {
        description:
          'Eşleştirmeyi başlat, canlı sıra süresini takip et ve sesli ya da titreşimli uyarılarla karşılaşmayı kabul et.',
        title: 'Sıra ve Hazır Kontrolü',
      },
      {
        description: 'Oynamak istediğin şampiyonu göster, yasaklama yap ve desteklenen sıralarda seçimini kilitle.',
        title: 'Yasaklama ve Şampiyon Seçimi',
      },
      {
        description: 'Yükleme ekranı başlamadan önce rün sayfalarını değiştir, sihirdar büyülerini ayarla ve kostümünü seç.',
        title: 'Rünler, Büyüler ve Kostümler',
      },
      {
        description: 'Bilgisayara koşmadan seçim sırası ya da şampiyon takası iste ve ARAM yedek kulübesinden şampiyon al.',
        title: 'Takaslar ve ARAM Yedek Kulübesi',
      },
      {
        description:
          'Telefonundan grup sohbetini oku, gelen lobi davetlerini kabul et ve hangi arkadaşlarının çevrimiçi olduğunu gör.',
        title: 'Sosyal ve Grup Sohbeti',
      },
    ],
    lead: 'Seçimlerini ve grup sohbetini yalnızca telefonun ve bilgisayarın okuyabilir. Bilgisayarında herkese açık bir port açman gerekmez.',
    leyline: {
      description: 'İki cihazı birbirine bağlar ve oturum anahtarına erişmeden şifreli mesajları yönlendirir.',
      label: 'Aktarıcı · WebSocket',
    },
    loom: {
      description: 'Telefonunun tarayıcısında çalışır ve işlemlerini göndermeden önce şifreler.',
      label: 'Mobil · Web uygulaması',
    },
    title: 'İstemci trafiğin yalnızca kendi cihazların arasında kalır.',
  },
  conduit: {
    close: 'Kapat',
    code: 'Bağlantı kodu',
    copied: 'Kopyalandı!',
    copy: 'Kodu kopyala',
    devices: 'Cihazlar',
    failed: 'Kopyalanamadı',
    language: 'Dil · Türkçe',
    league: 'LoL bağlı',
    linked: 'Bağlı cihazlar · Yetkilendirilmiş cihaz yok.',
    preview: 'Conduit masaüstü önizlemesi',
    qr: 'Telefonunu bağlamak için QR kodu',
    relay: 'Aktarıcı bağlı',
    scan: 'Uygulamayla tara',
    settings: 'Ayarlar',
  },
  download: {
    eyebrow: '30 saniyede hazır',
    lead: 'League oynadığın bilgisayarda Conduit’i çalıştır. QR kodunu telefonunla tara ve bağlantıyı onayla.',
    macos: 'macOS için indir',
    qr: 'Loom mobil uygulamasını açmak için tara',
    securityWarning: 'Windows veya macOS güvenlik uyarısı mı verdi?',
    source: 'GitHub’da kaynak kodu incele',
    title: 'Conduit’i kur. Loom ile tara.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 ve macOS Apple Silicon`,
    windows: 'Windows için indir',
  },
  faq: {
    entries: [
      {
        answer: `Conduit, MIT lisanslı, bağımsız ve açık kaynaklı bir uygulama. Yükleme dosyalarını henüz Windows veya macOS için ücretli sertifikalarla imzalamadığımızdan sistem yayıncıyı doğrulayamıyor. Conduit her otomatik güncellemenin Minisign imzasını doğruluyor. Kaynak kodunu GitHub’da inceleyebilir veya kendin derleyebilirsin.\n\nYalnızca resmî siteden indirdiğin dosyaya güveniyorsan devam et.\nWindows (SmartScreen): Ek bilgi → Yine de çalıştır.\nmacOS 14 ve üzeri (Gatekeeper): Conduit’i Uygulamalar klasöründen açmayı dene, ardından Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç yolunu izle. İstersen Terminal’de şu komutu da çalıştırabilirsin:\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Conduit’i yüklerken Windows veya macOS neden güvenlik uyarısı veriyor?',
      },
      {
        answer:
          'Conduit, oyun öncesi işlemler için yerel League İstemcisi API’sini kullanır. Oyun belleğini okumaz ve oynanışı kontrol etmez. Sho’ma bağımsız bir projedir ve Riot Games tarafından desteklenmemektedir.',
        question: 'Sho’ma, League of Legends ile nasıl çalışır?',
      },
      {
        answer:
          'Bilgisayarındaki League istemcisi üzerinden giriş yaparsın. Loom ve Conduit, oyun verilerini uçtan uca şifreler. Elysia tabanlı aktarıcı Leyline, oturum anahtarını almadan şifreli mesajları iletir.',
        question: 'Aktarıcı sunucu Riot bilgilerimi veya oyun verilerimi görebilir mi?',
      },
      {
        answer:
          'Hayır. Safari veya Chrome’da app.shoma.lol adresini açman yeterli. Daha hızlı erişim için Loom’u ana ekranına ekleyebilirsin. Yalnızca Conduit’in bilgisayara kurulması gerekir.',
        question: 'Telefonuma bir uygulama kurmam gerekiyor mu?',
      },
      {
        answer:
          'Conduit, Windows (x64) ve macOS (Apple Silicon) platformlarında çalışır. NSH ile geliştirilmiş yerel bir Rust uygulamasıdır ve sistem tepsisinde veya menü çubuğunda yer alır.',
        question: 'Conduit hangi platformları destekliyor?',
      },
      {
        answer:
          'Evet. SolidJS 2 web uygulaması, yerel masaüstü köprüsü ve Elysia aktarıcısı MIT lisansı altında GitHub’da açık kaynak olarak sunulur.',
        question: 'Sho’ma açık kaynaklı mı?',
      },
    ],
    eyebrow: 'Sorular',
    title: 'Sıraya girmeden önce',
  },
  footer: {
    disclaimer:
      'Sho’ma, Riot Games tarafından desteklenmemektedir ve Riot Games’in veya Riot Games ürünlerinin oluşturulmasında ya da yönetiminde resmi olarak yer alan kişilerin görüşlerini veya fikirlerini yansıtmaz. League of Legends ve Riot Games, Riot Games, Inc. şirketinin ticari markaları veya tescilli ticari markalarıdır.',
    loom: 'Loom Web Uygulaması',
    releases: 'Sürümler',
    resources: 'Kaynaklar',
  },
  header: {
    download: 'İndir',
    faq: 'SSS',
    'how-it-works': 'Nasıl çalışır',
    language: 'Dil',
    open: 'Loom’u aç',
    primary: 'Ana gezinme',
    security: 'Güvenlik',
  },
  hero: {
    download: 'Conduit’i indir',
    hints: {
      'champ-select': 'Bir şampiyon seç ve seçimini kilitle.',
      lobby: 'Yeni bir hazır kontrolü denemek için “Karşılaşma bul” seçeneğine dokun.',
      'match-found': 'Şampiyon Seçimine geçmek için telefonda “Kabul et” seçeneğine dokun.',
      queue: 'Lobiye dönmek için “Çık” seçeneğine dokun.',
    },
    lead: 'Telefonundan karşılaşma kabul et, şampiyon seç ve yasakla, rün değiştir ve grubunla sohbet et. Sho’ma seni bilgisayarındaki League istemcisine bağlar.',
    open: 'Telefonda Loom’u aç',
    preview: 'Etkileşimli önizleme',
    security: 'Uçtan uca şifreli · MIT',
    title: 'League istemcisi, özgürce yanında.',
    version: `Conduit ${CONDUIT_VERSION} · Windows ve macOS`,
  },
  locale: 'tr',
  loom: {
    accept: 'Kabul et',
    allies: 'Takımın',
    back: 'Lobiye dön',
    cancel: 'Daveti iptal et',
    champions: 'Şampiyonlar',
    chat: ['Sıraya hazır mısın?', 'Hazırım!'],
    clear: 'Aramayı temizle',
    closed: 'Kapalı grup',
    confirmed: 'Şampiyon kilitlendi',
    decline: 'Reddet',
    empty: 'Şampiyon bulunamadı',
    enemies: 'Rakip takım',
    estimated: 'Tahmini 01:30',
    filter: 'Şampiyonları konuma göre filtrele',
    find: 'Karşılaşma bul',
    finding: 'Karşılaşma aranıyor',
    found: 'Karşılaşma bulundu',
    hide: 'Takımları gizle',
    invite: 'Arkadaş davet et',
    lanes: {
      All: 'Tümü',
      Bot: 'Alt',
      Bottom: 'Alt',
      Jungle: 'Orman',
      Mid: 'Orta',
      Support: 'Destek',
      Top: 'Üst',
    },
    lock: 'Kilitle',
    locked: 'Kilitlendi',
    map: 'Sihirdar Vadisi',
    mode: 'Dereceli Tek/Çift',
    open: 'Açık grup',
    partyChat: 'Grup sohbeti',
    pick: 'Şampiyonunu seç',
    preview: 'Loom telefon önizlemesi',
    primary: 'Birincil rol',
    queued: 'Sırada',
    quit: 'Çık',
    ranked: 'Dereceli Tek/Çift',
    search: 'Ara',
    searchLabel: 'Şampiyon ara',
    secondary: 'İkincil rol',
    show: 'Takımları göster',
  },
  meta: {
    description:
      'Telefonundan karşılaşma kabul et, şampiyon seç ve grubunla sohbet et. Sho’ma ücretsiz, açık kaynaklı ve uçtan uca şifrelidir.',
    image: 'Sho’ma Conduit masaüstü köprüsü ve Loom mobil uygulama önizlemesi — League istemcisi, özgürce yanında.',
    title: 'Sho’ma — League of Legends istemcisini telefonundan kontrol et',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'Mod seç, arkadaşlarını davet et ve birincil ile ikincil rollerini belirle.',
        kicker: '01 · Lobi',
        title: 'Grubunu koltuktan kur',
      },
      {
        detail: 'Eşleştirmeyi telefonundan başlat ve canlı sıra sayacını takip et.',
        kicker: '02 · Sıra',
        title: 'Eşleştirme sürerken masadan uzaklaş',
      },
      {
        detail: 'Karşılaşma hazır olduğunda telefonuna sesli veya titreşimli uyarı gelsin.',
        kicker: '03 · Hazır Kontrolü',
        title: 'Tek dokunuşla karşılaşmayı kabul et',
      },
      {
        detail: 'Şampiyon yasakla ve seç, rünleri, büyüleri ve kostümleri değiştir ya da ARAM yedek kulübesinden şampiyon al.',
        kicker: '04 · Şampiyon Seçimi',
        title: 'Masaya dönmeden seçimini kilitle',
      },
    ],
    eyebrow: 'Oyun öncesi her an',
    label: 'Adım adım rehber',
    title: 'Lobi davetinden şampiyon kilitlemeye kadar.',
  },
} as const satisfies LandingMessages<'tr'>
