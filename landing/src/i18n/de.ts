import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const de = {
  architecture: {
    conduit: {
      description: 'Lässt dich jedes neue Smartphone freigeben und sendet deine Aktionen an die lokale League-Client-API.',
      label: 'Desktop · Natives Rust',
    },
    eyebrow: 'Ende-zu-Ende-Verschlüsselung',
    features: [
      {
        description: 'Erstelle Lobbys, wechsle Warteschlangen, lade Freunde ein und wähle deine Positionen schon vorher.',
        title: 'Lobby & Gruppe',
      },
      {
        description: 'Starte das Matchmaking, verfolge die Wartezeit live und nimm Spiele per Ton- und Vibrationshinweis an.',
        title: 'Warteschlange & Bereitschaftscheck',
      },
      {
        description:
          'Zeige deinen Wunsch-Champion, banne Champions und logge deine Wahl in allen unterstützten Warteschlangen ein.',
        title: 'Banns & Championwahl',
      },
      {
        description: 'Wechsle Runenseiten, passe Beschwörerzauber an und wähle Skins noch vor dem Ladebildschirm.',
        title: 'Runen, Zauber & Skins',
      },
      {
        description:
          'Tausche Wahlreihenfolge oder Champions mit Teamkollegen und greife auf die ARAM-Bank zu, ohne zum PC zu sprinten.',
        title: 'Tausch & ARAM-Bank',
      },
      {
        description: 'Lies den Gruppenchat, nimm Lobby-Einladungen an und sieh auf dem Smartphone, welche Freunde online sind.',
        title: 'Freunde & Gruppenchat',
      },
    ],
    lead: 'Nur dein Smartphone und dein Computer können deine Auswahl und den Gruppenchat lesen. Du musst keinen öffentlichen Port auf deinem PC öffnen.',
    leyline: {
      description: 'Verbindet beide Geräte und leitet verschlüsselte Nachrichten ohne den Sitzungsschlüssel weiter.',
      label: 'Relay · WebSocket',
    },
    loom: {
      description: 'Läuft im Browser deines Smartphones und verschlüsselt deine Aktionen vor dem Senden.',
      label: 'Mobil · Web-App',
    },
    title: 'Dein Client-Datenverkehr bleibt zwischen deinen Geräten.',
  },
  conduit: {
    close: 'Schließen',
    code: 'Verbindungscode',
    copied: 'Kopiert!',
    copy: 'Code kopieren',
    devices: 'Geräte',
    failed: 'Nicht kopiert',
    language: 'Sprache · Deutsch',
    league: 'LoL verbunden',
    linked: 'Verknüpfte Geräte · Keine autorisierten Geräte.',
    preview: 'Conduit-Desktop-Vorschau',
    qr: 'QR-Code zum Verbinden deines Smartphones',
    relay: 'Relay verbunden',
    scan: 'Mit der App scannen',
    settings: 'Einstellungen',
  },
  download: {
    eyebrow: 'In 30 Sekunden bereit',
    lead: 'Starte Conduit auf deinem League-Computer. Scanne den QR-Code mit deinem Smartphone und bestätige die Verbindung.',
    macos: 'Für macOS herunterladen',
    qr: 'Scannen, um die mobile Loom-App zu öffnen',
    securityWarning: 'Sicherheitswarnung unter Windows oder macOS?',
    source: 'Quellcode auf GitHub ansehen',
    title: 'Conduit installieren. Mit Loom scannen.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 & macOS Apple Silicon`,
    windows: 'Für Windows herunterladen',
  },
  faq: {
    entries: [
      {
        answer: `Conduit ist eine unabhängige Open-Source-App unter der MIT-Lizenz. Wir signieren die Installationspakete noch nicht mit kostenpflichtigen Zertifikaten für Windows oder macOS. Deshalb kann dein System den Herausgeber nicht überprüfen. Conduit prüft bei jedem automatischen Update die Minisign-Signatur. Du kannst den Quellcode auf GitHub einsehen und selbst kompilieren.\n\nFahre nur fort, wenn du dem offiziellen Download vertraust.\nWindows (SmartScreen): Weitere Informationen → Trotzdem ausführen.\nmacOS 14+ (Gatekeeper): Versuche, Conduit im Ordner „Programme“ zu öffnen. Gehe dann zu Systemeinstellungen → Datenschutz & Sicherheit → Dennoch öffnen. Alternativ kannst du im Terminal diesen Befehl ausführen:\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Warum zeigt Windows oder macOS bei der Installation von Conduit eine Sicherheitswarnung an?',
      },
      {
        answer:
          'Conduit nutzt die lokale League-Client-API für Aktionen vor dem Spiel. Es liest keinen Spielspeicher aus und steuert kein Gameplay. Sho’ma ist ein unabhängiges Projekt und wird nicht von Riot Games unterstützt.',
        question: 'Wie interagiert Sho’ma mit League of Legends?',
      },
      {
        answer:
          'Du meldest dich im League-Client auf deinem Computer an. Loom und Conduit verschlüsseln Spieldaten Ende zu Ende. Leyline, das Elysia-Relay, leitet verschlüsselte Nachrichten weiter, ohne den Sitzungsschlüssel zu erhalten.',
        question: 'Kann der Relay-Server meine Riot-Zugangsdaten oder Spieldaten sehen?',
      },
      {
        answer:
          'Nein. Öffne app.shoma.lol in Safari oder Chrome. Für schnelleren Zugriff kannst du Loom zum Startbildschirm hinzufügen. Nur Conduit muss auf dem PC installiert werden.',
        question: 'Muss ich eine App auf meinem Smartphone installieren?',
      },
      {
        answer:
          'Conduit läuft unter Windows (x64) und macOS (Apple Silicon). Es ist eine native Rust-App auf Basis von NSH und sitzt im Infobereich oder in der Menüleiste.',
        question: 'Welche Plattformen unterstützt Conduit?',
      },
      {
        answer:
          'Ja. Die Web-App in SolidJS 2, die native Desktop-Bridge und das Elysia-Relay stehen alle unter der MIT-Lizenz auf GitHub bereit.',
        question: 'Ist Sho’ma Open Source?',
      },
    ],
    eyebrow: 'Fragen',
    title: 'Bevor du in die Warteschlange gehst',
  },
  footer: {
    disclaimer:
      'Sho’ma wird nicht von Riot Games unterstützt und spiegelt nicht die Ansichten oder Meinungen von Riot Games oder Personen wider, die offiziell an der Produktion oder Verwaltung von Riot-Games-Produkten beteiligt sind. League of Legends und Riot Games sind Marken oder eingetragene Marken von Riot Games, Inc.',
    loom: 'Loom Web-App',
    releases: 'Versionen',
    resources: 'Ressourcen',
  },
  header: {
    download: 'Herunterladen',
    faq: 'FAQ',
    'how-it-works': 'So funktioniert’s',
    language: 'Sprache',
    open: 'Loom öffnen',
    primary: 'Hauptnavigation',
    security: 'Sicherheit',
  },
  hero: {
    download: 'Conduit herunterladen',
    hints: {
      'champ-select': 'Wähle einen Champion und tippe auf „Einloggen“.',
      lobby: 'Tippe auf „Spiel suchen“, um den Bereitschaftscheck erneut zu testen.',
      'match-found': 'Tippe auf „Annehmen“ am Smartphone, um zur Championauswahl zu springen.',
      queue: 'Tippe auf „Abbrechen“, um zur Lobby zurückzukehren.',
    },
    lead: 'Nimm gefundene Spiele an, wähle und banne Champions, wechsle Runen und chatte mit deiner Gruppe vom Smartphone aus. Sho’ma verbindet dich mit dem League-Client auf deinem PC.',
    open: 'Loom am Smartphone öffnen',
    preview: 'Interaktive Vorschau',
    security: 'Ende-zu-Ende-verschlüsselt · MIT',
    title: 'Der League-Client, ganz ohne Kabel.',
    version: `Conduit ${CONDUIT_VERSION} · Windows & macOS`,
  },
  locale: 'de',
  loom: {
    accept: 'Annehmen',
    allies: 'Dein Team',
    back: 'Zurück zur Lobby',
    cancel: 'Einladung abbrechen',
    champions: 'Champions',
    chat: ['Bereit für die Suche?', 'Bereit!'],
    clear: 'Suche leeren',
    closed: 'Geschlossene Gruppe',
    confirmed: 'Champion eingeloggt',
    decline: 'Ablehnen',
    empty: 'Keine Champions gefunden',
    enemies: 'Gegnerisches Team',
    estimated: 'Geschätzt: 01:30',
    filter: 'Champions nach Position filtern',
    find: 'Spiel suchen',
    finding: 'Spiel wird gesucht',
    found: 'Spiel gefunden',
    hide: 'Teams ausblenden',
    invite: 'Freund einladen',
    lanes: {
      All: 'Alle',
      Bot: 'Unten',
      Bottom: 'Unten',
      Jungle: 'Dschungel',
      Mid: 'Mitte',
      Support: 'Support',
      Top: 'Oben',
    },
    lock: 'Einloggen',
    locked: 'Eingeloggt',
    map: 'Kluft der Beschwörer',
    mode: '• KdB • Rangliste Solo/Duo',
    open: 'Offene Gruppe',
    partyChat: 'Gruppenchat',
    pick: 'Wähle deinen Champion',
    preview: 'Loom-Smartphone-Vorschau',
    primary: 'Primärposition',
    queued: 'In Warteschlange',
    quit: 'Abbrechen',
    ranked: 'Rangliste Solo/Duo',
    search: 'Suchen',
    searchLabel: 'Champions suchen',
    secondary: 'Sekundärposition',
    show: 'Teams anzeigen',
  },
  meta: {
    description:
      'Nimm Spiele an, wähle Champions und chatte mit deiner Gruppe vom Smartphone aus. Sho’ma ist kostenlos, Open Source und Ende-zu-Ende-verschlüsselt.',
    image: 'Vorschau der Desktop-Bridge Sho’ma Conduit und der mobilen Loom-App — Der League-Client, ganz ohne Kabel.',
    title: 'Sho’ma — Steuere den League-of-Legends-Client vom Smartphone aus',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'Wähle einen Modus, lade Freunde ein und lege deine Primär- und Sekundärposition fest.',
        kicker: '01 · Lobby',
        title: 'Stelle deine Gruppe vom Sofa aus zusammen',
      },
      {
        detail: 'Starte die Spielsuche am Smartphone und behalte die Wartezeit live im Blick.',
        kicker: '02 · Warteschlange',
        title: 'Lehn dich zurück, während das Matchmaking läuft',
      },
      {
        detail: 'Erhalte Ton- oder Vibrationshinweise am Smartphone, sobald ein Spiel bereit ist.',
        kicker: '03 · Bereitschaftscheck',
        title: 'Mit einem Tippen annehmen',
      },
      {
        detail: 'Banne und wähle Champions, wechsle Runen, Zauber und Skins oder schnapp dir einen Champion von der ARAM-Bank.',
        kicker: '04 · Championauswahl',
        title: 'Einloggen, bevor du zurück am Schreibtisch bist',
      },
    ],
    eyebrow: 'Jeder Moment vor dem Spiel',
    label: 'Kapitel des Rundgangs',
    title: 'Von der Lobby-Einladung bis zum Einloggen.',
  },
} as const satisfies LandingMessages<'de'>
