import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const pl = {
  architecture: {
    conduit: {
      description:
        'Prosi o zatwierdzenie każdego nowego telefonu i przekazuje twoje działania do lokalnego API klienta League.',
      label: 'Komputer · Natywny Rust',
    },
    eyebrow: 'Szyfrowanie end-to-end',
    features: [
      {
        description: 'Twórz poczekalnie, zmieniaj kolejki, zapraszaj znajomych i wybieraj pozycje, zanim usiądziesz do gry.',
        title: 'Poczekalnia i grupa',
      },
      {
        description:
          'Uruchamiaj dobieranie graczy, śledź czas w kolejce i akceptuj mecze dzięki powiadomieniom dźwiękowym oraz wibracjom.',
        title: 'Kolejka i gotowość',
      },
      {
        description:
          'Wskazuj bohatera, którym chcesz zagrać, banuj i zatwierdzaj swój wybór w kolejkach obsługujących te akcje.',
        title: 'Bany i wybór bohatera',
      },
      {
        description: 'Zmieniaj strony run, dobieraj czary przywoływacza i wybieraj skórki jeszcze przed ekranem ładowania.',
        title: 'Runy, czary i skórki',
      },
      {
        description:
          'Proś o zamianę kolejności wyboru lub bohatera i zgarniaj bohaterów z ławki w ARAM bez biegania do biurka.',
        title: 'Zamiany i ławka ARAM',
      },
      {
        description:
          'Czytaj czat grupy, akceptuj zaproszenia do poczekalni i sprawdzaj na telefonie, którzy znajomi są online.',
        title: 'Znajomi i czat grupy',
      },
    ],
    lead: 'Tylko twój telefon i komputer mogą odczytać twoje wybory oraz czat grupy. Nie musisz otwierać żadnych publicznych portów na komputerze.',
    leyline: {
      description: 'Łączy oba urządzenia i przekazuje zaszyfrowane wiadomości bez dostępu do klucza sesji.',
      label: 'Przekaźnik · WebSocket',
    },
    loom: {
      description: 'Działa w przeglądarce na telefonie i szyfruje twoje akcje przed ich wysłaniem.',
      label: 'Telefon · Aplikacja webowa',
    },
    title: 'Ruch klienta pozostaje wyłącznie między twoimi urządzeniami.',
  },
  conduit: {
    close: 'Zamknij',
    code: 'Kod połączenia',
    copied: 'Skopiowano!',
    copy: 'Kopiuj kod',
    devices: 'Urządzenia',
    failed: 'Nie skopiowano',
    language: 'Język · Polski',
    league: 'LoL połączony',
    linked: 'Połączone urządzenia · Brak autoryzowanych urządzeń.',
    preview: 'Podgląd aplikacji Conduit na komputerze',
    qr: 'Kod QR do połączenia telefonu',
    relay: 'Relay połączony',
    scan: 'Zeskanuj w aplikacji',
    settings: 'Ustawienia',
  },
  download: {
    eyebrow: 'Gotowe w 30 sekund',
    lead: 'Uruchom Conduit na komputerze z League. Zeskanuj kod QR telefonem i zatwierdź połączenie.',
    macos: 'Pobierz dla macOS',
    qr: 'Zeskanuj, aby otworzyć aplikację mobilną Loom',
    securityWarning: 'Alert zabezpieczeń w Windows lub macOS?',
    source: 'Zobacz kod źródłowy na GitHubie',
    title: 'Zainstaluj Conduit. Zeskanuj w Loom.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 i macOS Apple Silicon`,
    windows: 'Pobierz dla Windows',
  },
  faq: {
    entries: [
      {
        answer: `Conduit to niezależna aplikacja o otwartym kodzie źródłowym na licencji MIT. Nie podpisujemy jeszcze instalatorów płatnymi certyfikatami dla Windows i macOS, więc system nie może zweryfikować wydawcy. Przy każdej automatycznej aktualizacji Conduit sprawdza podpis Minisign. Kod możesz przejrzeć na GitHubie lub samodzielnie skompilować.\n\nKontynuuj tylko wtedy, gdy ufasz plikowi z oficjalnej strony.\nWindows (SmartScreen): Więcej informacji → Uruchom mimo to.\nmacOS 14 lub nowszy (Gatekeeper): Spróbuj otworzyć Conduit w folderze Aplikacje, a następnie wybierz Ustawienia systemowe → Prywatność i ochrona → Otwórz mimo to. Możesz też wykonać w Terminalu polecenie:\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Dlaczego Windows lub macOS wyświetla ostrzeżenie o zabezpieczeniach podczas instalacji Conduit?',
      },
      {
        answer:
          'Conduit korzysta z lokalnego API klienta League do czynności przed meczem. Nie odczytuje pamięci gry ani nie steruje rozgrywką. Sho’ma to niezależny projekt, który nie jest wspierany przez Riot Games.',
        question: 'Jak Sho’ma współpracuje z League of Legends?',
      },
      {
        answer:
          'Logujesz się przez klienta League na swoim komputerze. Loom i Conduit szyfrują dane gry end-to-end. Leyline, przekaźnik oparty na Elysia, przesyła zaszyfrowane wiadomości bez otrzymywania klucza sesji.',
        question: 'Czy serwer przekaźnikowy widzi moje dane logowania Riot lub dane gry?',
      },
      {
        answer:
          'Nie. Otwórz app.shoma.lol w Safari lub Chrome. Możesz dodać Loom do ekranu głównego, aby mieć szybszy dostęp. Instalacji na komputerze wymaga tylko Conduit.',
        question: 'Czy muszę instalować aplikację na telefonie?',
      },
      {
        answer:
          'Conduit działa na systemach Windows (x64) oraz macOS (Apple Silicon). To natywna aplikacja w Rust zbudowana z NSH, działająca w zasobniku systemowym lub na pasku menu.',
        question: 'Jakie platformy obsługuje Conduit?',
      },
      {
        answer:
          'Tak. Aplikacja webowa w SolidJS 2, natywny mostek desktopowy oraz przekaźnik w Elysia są dostępne na GitHubie na licencji MIT.',
        question: 'Czy Sho’ma jest open source?',
      },
    ],
    eyebrow: 'Pytania',
    title: 'Zanim wejdziesz do kolejki',
  },
  footer: {
    disclaimer:
      'Sho’ma nie jest wspierane przez Riot Games i nie odzwierciedla poglądów ani opinii Riot Games ani nikogo oficjalnie zaangażowanego w tworzenie lub zarządzanie produktami Riot Games. League of Legends i Riot Games są znakami towarowymi lub zastrzeżonymi znakami towarowymi Riot Games, Inc.',
    loom: 'Aplikacja webowa Loom',
    releases: 'Wydania',
    resources: 'Zasoby',
  },
  header: {
    download: 'Pobierz',
    faq: 'FAQ',
    'how-it-works': 'Jak to działa',
    language: 'Język',
    open: 'Otwórz Loom',
    primary: 'Nawigacja główna',
    security: 'Bezpieczeństwo',
  },
  hero: {
    download: 'Pobierz Conduit',
    hints: {
      'champ-select': 'Wybierz bohatera i zatwierdź swój wybór.',
      lobby: 'Wybierz „Znajdź mecz”, aby wypróbować kolejne sprawdzenie gotowości.',
      'match-found': 'Wybierz „Akceptuj” na telefonie, aby przejść do wyboru bohaterów.',
      queue: 'Wybierz „Wyjdź”, aby wrócić do poczekalni.',
    },
    lead: 'Akceptuj mecze, wybieraj i banuj bohaterów, zmieniaj runy i rozmawiaj z grupą na czacie z telefonu. Sho’ma łączy cię z klientem League na twoim komputerze.',
    open: 'Otwórz Loom na telefonie',
    preview: 'Interaktywny podgląd',
    security: 'Szyfrowanie end-to-end · MIT',
    title: 'Klient League bez ograniczeń.',
    version: `Conduit ${CONDUIT_VERSION} · Windows i macOS`,
  },
  locale: 'pl',
  loom: {
    accept: 'Akceptuj',
    allies: 'Twoja drużyna',
    back: 'Powrót do poczekalni',
    cancel: 'Anuluj zaproszenie',
    champions: 'Bohaterowie',
    chat: ['Gotowi do kolejki?', 'Gotowy!'],
    clear: 'Wyczyść wyszukiwanie',
    closed: 'Zamknięta grupa',
    confirmed: 'Bohater zatwierdzony',
    decline: 'Odrzuć',
    empty: 'Nie znaleziono bohaterów',
    enemies: 'Drużyna przeciwna',
    estimated: 'Szacowany czas: 01:30',
    filter: 'Filtruj bohaterów według pozycji',
    find: 'Znajdź mecz',
    finding: 'Szukanie meczu',
    found: 'Znaleziono mecz',
    hide: 'Ukryj drużyny',
    invite: 'Zaproś znajomego',
    lanes: {
      All: 'Wszystkie',
      Bot: 'Dół',
      Bottom: 'Dół',
      Jungle: 'Dżungla',
      Mid: 'Środek',
      Support: 'Wsparcie',
      Top: 'Góra',
    },
    lock: 'Zatwierdź',
    locked: 'Zatwierdzono',
    map: 'Summoner’s Rift',
    mode: 'Rankingowa Solo/Duet',
    open: 'Otwarta grupa',
    partyChat: 'Czat grupy',
    pick: 'Wybierz swojego bohatera',
    preview: 'Podgląd Loom na telefonie',
    primary: 'Główna pozycja',
    queued: 'W kolejce',
    quit: 'Wyjdź',
    ranked: 'Rankingowa Solo/Duet',
    search: 'Szukaj',
    searchLabel: 'Szukaj bohaterów',
    secondary: 'Druga pozycja',
    show: 'Pokaż drużyny',
  },
  meta: {
    description:
      'Akceptuj sprawdzenia gotowości, wybieraj bohaterów i rozmawiaj z grupą z telefonu. Sho’ma jest darmowe, open source i szyfrowane end-to-end.',
    image: 'Podgląd mostka desktopowego Sho’ma Conduit i aplikacji mobilnej Loom — Klient League bez ograniczeń.',
    title: 'Sho’ma — Steruj klientem League of Legends z telefonu',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'Wybierz tryb, zaproś znajomych i ustaw główną oraz drugą pozycję.',
        kicker: '01 · Poczekalnia',
        title: 'Zbierz grupę z kanapy',
      },
      {
        detail: 'Uruchom dobieranie graczy z telefonu i obserwuj czas w kolejce na żywo.',
        kicker: '02 · Kolejka',
        title: 'Odejdź od komputera podczas szukania meczu',
      },
      {
        detail: 'Otrzymaj sygnał dźwiękowy lub wibrację na telefonie, gdy mecz będzie gotowy.',
        kicker: '03 · Gotowość',
        title: 'Akceptuj mecz jednym dotknięciem',
      },
      {
        detail: 'Banuj i wybieraj bohaterów, zmieniaj runy, czary oraz skórki lub weź bohatera z ławki w ARAM.',
        kicker: '04 · Wybór bohaterów',
        title: 'Zatwierdź wybór, zanim wrócisz do biurka',
      },
    ],
    eyebrow: 'Każda chwila przed meczem',
    label: 'Etapy przewodnika',
    title: 'Od zaproszenia do poczekalni aż po zatwierdzenie bohatera.',
  },
} as const satisfies LandingMessages<'pl'>
