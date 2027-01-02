import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const it = {
  architecture: {
    conduit: {
      description: 'Ti chiede di approvare ogni nuovo telefono e invia le tue azioni all’API locale del client di League.',
      label: 'Desktop · Rust nativo',
    },
    eyebrow: 'Crittografia end-to-end',
    features: [
      {
        description: 'Crea lobby, cambia coda, invita amici e imposta i ruoli preferiti prima ancora di sederti al PC.',
        title: 'Lobby e gruppo',
      },
      {
        description:
          'Avvia il matchmaking, segui il timer della coda in tempo reale e accetta la partita con avvisi sonori e vibrazione.',
        title: 'Coda e conferma',
      },
      {
        description:
          'Mostra il campione che vuoi giocare, banna un campione e conferma la tua scelta nelle code che lo supportano.',
        title: 'Ban e scelta campioni',
      },
      {
        description:
          'Cambia pagina di rune, regola gli incantesimi dell’evocatore e scegli un aspetto prima della schermata di caricamento.',
        title: 'Rune, incantesimi e aspetti',
      },
      {
        description:
          'Richiedi scambi di turno o di campione e prendi i campioni dalla panchina ARAM senza correre alla scrivania.',
        title: 'Scambi e panchina ARAM',
      },
      {
        description:
          'Leggi la chat del gruppo, accetta gli inviti alla lobby e controlla quali amici sono online dal telefono.',
        title: 'Social e chat di gruppo',
      },
    ],
    lead: 'Solo il tuo telefono e il tuo computer possono leggere le tue scelte e la chat di gruppo. Non devi aprire nessuna porta pubblica sul computer.',
    leyline: {
      description: 'Collega i due dispositivi e instrada i messaggi crittografati senza mai ricevere la chiave di sessione.',
      label: 'Relay · WebSocket',
    },
    loom: {
      description: 'Gira nel browser del tuo telefono e crittografa le tue azioni prima di inviarle.',
      label: 'Mobile · App web',
    },
    title: 'Il traffico del client resta tra i tuoi dispositivi.',
  },
  conduit: {
    close: 'Chiudi',
    code: 'Codice di connessione',
    copied: 'Copiato!',
    copy: 'Copia codice',
    devices: 'Dispositivi',
    failed: 'Non copiato',
    language: 'Lingua · Italiano',
    league: 'LoL connesso',
    linked: 'Dispositivi collegati · Nessun dispositivo autorizzato.',
    preview: 'Anteprima desktop di Conduit',
    qr: 'Codice QR per collegare il telefono',
    relay: 'Relay connesso',
    scan: 'Scansiona con l’app',
    settings: 'Impostazioni',
  },
  download: {
    eyebrow: 'Pronto in 30 secondi',
    lead: 'Avvia Conduit sul computer su cui giochi a League. Scansiona il codice QR con il telefono e approva la connessione.',
    macos: 'Scarica per macOS',
    qr: 'Scansiona per aprire l’app mobile Loom',
    securityWarning: 'Avviso di sicurezza su Windows o macOS?',
    source: 'Esamina il codice su GitHub',
    title: 'Installa Conduit. Scansiona con Loom.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 e macOS Apple Silicon`,
    windows: 'Scarica per Windows',
  },
  faq: {
    entries: [
      {
        answer: `Conduit è un’app indipendente e open source con licenza MIT. Non firmiamo ancora i programmi di installazione con certificati a pagamento per Windows o macOS, quindi il sistema non può verificare l’identità dell’autore. Conduit verifica la firma Minisign di ogni aggiornamento automatico. Puoi esaminare il codice su GitHub o compilarlo tu stesso.\n\nProcedi solo se ti fidi del file scaricato dal sito ufficiale.\nWindows (SmartScreen): Ulteriori informazioni → Esegui comunque.\nmacOS 14+ (Gatekeeper): Prova ad aprire Conduit dalla cartella Applicazioni, poi vai in Impostazioni di Sistema → Privacy e Sicurezza → Apri comunque. In alternativa, esegui questo comando in Terminale:\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Perché Windows o macOS mostra un avviso di sicurezza quando installo Conduit?',
      },
      {
        answer:
          'Conduit usa l’API locale del client di League per le azioni pre-partita. Non legge la memoria di gioco né controlla il gameplay. Sho’ma è un progetto indipendente e non è approvato da Riot Games.',
        question: 'Come interagisce Sho’ma con League of Legends?',
      },
      {
        answer:
          'Accedi tramite il client di League sul tuo computer. Loom e Conduit crittografano i dati end-to-end. Leyline, il relay Elysia, instrada i messaggi crittografati senza ricevere la chiave di sessione.',
        question: 'Il server relay può vedere le mie credenziali Riot o i dati di gioco?',
      },
      {
        answer:
          'No. Apri app.shoma.lol su Safari o Chrome. Puoi aggiungere Loom alla schermata Home per accedervi più velocemente. Solo Conduit richiede un’installazione su desktop.',
        question: 'Devo installare un’app sul telefono?',
      },
      {
        answer:
          'Conduit funziona su Windows (x64) e macOS (Apple Silicon). È un’app nativa in Rust sviluppata con NSH che resta nella barra delle applicazioni o nella barra dei menu.',
        question: 'Quali piattaforme supporta Conduit?',
      },
      {
        answer:
          'Sì. L’app web in SolidJS 2, il bridge desktop nativo e il relay Elysia sono tutti disponibili su GitHub con licenza MIT.',
        question: 'Sho’ma è open source?',
      },
    ],
    eyebrow: 'Domande',
    title: 'Prima di metterti in coda',
  },
  footer: {
    disclaimer:
      'Sho’ma non è approvato da Riot Games e non riflette i punti di vista o le opinioni di Riot Games né di chiunque sia ufficialmente coinvolto nella produzione o gestione delle proprietà di Riot Games. League of Legends e Riot Games sono marchi commerciali o marchi registrati di Riot Games, Inc.',
    loom: 'App web Loom',
    releases: 'Versioni',
    resources: 'Risorse',
  },
  header: {
    download: 'Download',
    faq: 'FAQ',
    'how-it-works': 'Come funziona',
    language: 'Lingua',
    open: 'Apri Loom',
    primary: 'Navigazione principale',
    security: 'Sicurezza',
  },
  hero: {
    download: 'Scarica Conduit',
    hints: {
      'champ-select': 'Scegli un campione e tocca Conferma.',
      lobby: 'Tocca Trova partita per provare un’altra conferma.',
      'match-found': 'Tocca Accetta sul telefono per passare alla selezione campioni.',
      queue: 'Tocca Esci per tornare alla lobby.',
    },
    lead: 'Accetta le partite, scegli e banna campioni, cambia rune e chatta con il tuo gruppo dal telefono. Sho’ma ti collega al client di League sul tuo computer.',
    open: 'Apri Loom sul telefono',
    preview: 'Anteprima interattiva',
    security: 'Crittografia end-to-end · MIT',
    title: 'Il client di League, senza vincoli.',
    version: `Conduit ${CONDUIT_VERSION} · Windows e macOS`,
  },
  locale: 'it',
  loom: {
    accept: 'Accetta',
    allies: 'La tua squadra',
    back: 'Torna alla lobby',
    cancel: 'Annulla invito',
    champions: 'Campioni',
    chat: ['Pronti per la coda?', 'Pronto!'],
    clear: 'Cancella ricerca',
    closed: 'Gruppo chiuso',
    confirmed: 'Campione confermato',
    decline: 'Rifiuta',
    empty: 'Nessun campione trovato',
    enemies: 'Squadra nemica',
    estimated: 'Stimato 01:30',
    filter: 'Filtra campioni per posizione',
    find: 'Trova partita',
    finding: 'Ricerca partita',
    found: 'Partita trovata',
    hide: 'Nascondi squadre',
    invite: 'Invita un amico',
    lanes: {
      All: 'Tutte',
      Bot: 'Inferiore',
      Bottom: 'Inferiore',
      Jungle: 'Giungla',
      Mid: 'Centrale',
      Support: 'Supporto',
      Top: 'Superiore',
    },
    lock: 'Conferma',
    locked: 'Confermato',
    map: 'Landa degli Evocatori',
    mode: 'Classificata Solo/Duo',
    open: 'Gruppo aperto',
    partyChat: 'Chat di gruppo',
    pick: 'Scegli il tuo campione',
    preview: 'Anteprima telefono di Loom',
    primary: 'Ruolo primario',
    queued: 'In coda',
    quit: 'Esci',
    ranked: 'Classificata Solo/Duo',
    search: 'Cerca',
    searchLabel: 'Cerca campioni',
    secondary: 'Ruolo secondario',
    show: 'Mostra squadre',
  },
  meta: {
    description:
      'Accetta le partite, scegli i campioni e chatta con il tuo gruppo dal telefono. Sho’ma è gratuito, open source e crittografato end-to-end.',
    image: 'Anteprima del bridge desktop Conduit e dell’app mobile Loom di Sho’ma — Il client di League, senza vincoli.',
    title: 'Sho’ma — Controlla il client di League of Legends dal telefono',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'Scegli una modalità, invita gli amici e imposta ruolo primario e secondario.',
        kicker: '01 · Lobby',
        title: 'Crea il tuo gruppo dal divano',
      },
      {
        detail: 'Avvia il matchmaking dal telefono e segui il timer della coda in tempo reale.',
        kicker: '02 · Coda',
        title: 'Allontanati mentre cerca la partita',
      },
      {
        detail: 'Ricevi un avviso sonoro o una vibrazione sul telefono quando la partita è pronta.',
        kicker: '03 · Conferma',
        title: 'Accetta con un tocco',
      },
      {
        detail: 'Banna e scegli campioni, cambia rune, incantesimi e aspetti oppure prendi un campione dalla panchina ARAM.',
        kicker: '04 · Selezione campioni',
        title: 'Conferma prima di tornare al PC',
      },
    ],
    eyebrow: 'Ogni istante pre-partita',
    label: 'Capitoli della guida',
    title: 'Dall’invito in lobby alla conferma del campione.',
  },
} as const satisfies LandingMessages<'it'>
