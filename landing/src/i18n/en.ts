import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

export const en = {
  architecture: {
    conduit: {
      description: 'Asks you to approve each new phone and sends your actions to the local League Client API.',
      label: 'Desktop · Native Rust',
    },
    eyebrow: 'End-to-end encryption',
    features: [
      {
        description: 'Create lobbies, switch queues, invite friends, and set lane preferences before sitting down.',
        title: 'Lobby & Party Setup',
      },
      {
        description: 'Start matchmaking, track live queue timers, and accept ready checks with audio and vibration alerts.',
        title: 'Queue & Ready Check',
      },
      {
        description: 'Show your pick intent, ban a champion and lock in your choice in queues that support those actions.',
        title: 'Bans & Champion Pick',
      },
      {
        description: 'Swap rune pages, adjust summoner spells, and pick skins before the loading screen starts.',
        title: 'Runes, Spells & Skins',
      },
      {
        description: 'Request pick-order or champion swaps and grab bench picks in ARAM without sprinting to your desk.',
        title: 'Swaps & ARAM Bench',
      },
      {
        description: 'Read party chat, accept incoming lobby invites, and check which friends are online from your phone.',
        title: 'Social & Party Chat',
      },
    ],
    lead: 'Only your phone and computer can read your picks and party chat. You don’t need to open a public port on your computer.',
    leyline: {
      description: 'Connects the two devices and routes encrypted messages without the session key.',
      label: 'Relay · WebSocket',
    },
    loom: {
      description: 'Runs in your phone’s browser and encrypts your actions before sending them.',
      label: 'Mobile · Web app',
    },
    title: 'Your client traffic stays between your devices.',
  },
  conduit: {
    close: 'Close',
    code: 'Connection code',
    copied: 'Copied!',
    copy: 'Copy code',
    devices: 'Devices',
    failed: 'Not copied',
    language: 'Language · English',
    league: 'LoL connected',
    linked: 'Linked devices · No authorized devices.',
    preview: 'Conduit desktop preview',
    qr: 'QR code to connect your phone',
    relay: 'Relay connected',
    scan: 'Scan with the app',
    settings: 'Settings',
  },
  download: {
    eyebrow: 'Ready in 30 seconds',
    lead: 'Run Conduit on your League computer. Scan its QR code with your phone and approve the connection.',
    macos: 'Download for macOS',
    qr: 'Scan to open Loom mobile app',
    securityWarning: 'Windows or macOS security warning?',
    source: 'Inspect source on GitHub',
    title: 'Install Conduit. Scan with Loom.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 & macOS Apple Silicon`,
    windows: 'Download for Windows',
  },
  faq: {
    entries: [
      {
        answer: `Conduit is an independent open-source app (MIT). We don’t yet sign the installers with paid code-signing certificates for Windows or macOS, so your system can’t verify the publisher. Conduit checks the Minisign signature on every automatic update. You can inspect the code on GitHub or build it yourself.\n\nOnly continue if you trust the official download.\nWindows (SmartScreen): More info → Run anyway.\nmacOS 14+ (Gatekeeper): Try opening Conduit from Applications, then go to System Settings → Privacy & Security → Open Anyway. Or run this in Terminal:\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Why does Windows or macOS show a security warning when I install Conduit?',
      },
      {
        answer:
          'Conduit uses the local League Client API for pre-game actions. It doesn’t read game memory or control gameplay. Sho’ma is an independent project and Riot Games hasn’t endorsed it.',
        question: 'How does Sho’ma interact with League of Legends?',
      },
      {
        answer:
          'You sign in through the League client on your computer. Loom and Conduit encrypt game data end to end. Leyline, the Elysia relay, routes the encrypted messages without receiving the session key.',
        question: 'Can the relay server see my Riot credentials or game data?',
      },
      {
        answer:
          'No. Open app.shoma.lol in Safari or Chrome. You can add Loom to your home screen for quicker access. Only Conduit needs a desktop install.',
        question: 'Do I have to install an app on my phone?',
      },
      {
        answer:
          'Conduit runs on Windows (x64) and macOS (Apple Silicon). It’s a native Rust app built with NSH and lives in your system tray or menu bar.',
        question: 'What platforms does Conduit support?',
      },
      {
        answer:
          'Yes. The SolidJS 2 web app, native desktop bridge and Elysia relay are all available on GitHub under the MIT license.',
        question: 'Is Sho’ma open source?',
      },
    ],
    eyebrow: 'Questions',
    title: 'Before you queue up',
  },
  footer: {
    disclaimer:
      'Sho’ma isn’t endorsed by Riot Games and doesn’t reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. League of Legends and Riot Games are trademarks or registered trademarks of Riot Games, Inc.',
    loom: 'Loom Web App',
    releases: 'Releases',
    resources: 'Resources',
  },
  header: {
    download: 'Download',
    faq: 'FAQ',
    'how-it-works': 'How it works',
    language: 'Language',
    open: 'Open Loom',
    primary: 'Primary',
    security: 'Security',
  },
  hero: {
    download: 'Download Conduit',
    hints: {
      'champ-select': 'Choose a champion and lock in your pick.',
      lobby: 'Select Find match to try another ready check.',
      'match-found': 'Select Accept on the phone to jump into Champ Select.',
      queue: 'Select Quit to return to the lobby.',
    },
    lead: 'Accept queue pops, pick and ban champions, swap runes, and chat with your party from your phone. Sho’ma connects you to the League client on your computer.',
    open: 'Open Loom on phone',
    preview: 'Interactive preview',
    security: 'End-to-end encrypted · MIT',
    title: 'The League client, untethered.',
    version: `Conduit ${CONDUIT_VERSION} · Windows & macOS`,
  },
  locale: 'en',
  loom: {
    accept: 'Accept',
    allies: 'Your team',
    back: 'Back to lobby',
    cancel: 'Cancel invitation',
    champions: 'Champions',
    chat: ['Ready to queue?', 'Ready!'],
    clear: 'Clear search',
    closed: 'Closed party',
    confirmed: 'Champion locked',
    decline: 'Decline',
    empty: 'No champions found',
    enemies: 'Enemy team',
    estimated: 'Estimated 01:30',
    filter: 'Filter champions by position',
    find: 'Find match',
    finding: 'Finding match',
    found: 'Match found',
    hide: 'Hide teams',
    invite: 'Invite a friend',
    lanes: { All: 'All', Bot: 'Bot', Bottom: 'Bottom', Jungle: 'Jungle', Mid: 'Mid', Support: 'Support', Top: 'Top' },
    lock: 'Lock in',
    locked: 'Locked',
    map: 'Summoner’s Rift',
    mode: '• S.R • Ranked Solo/Duo',
    open: 'Open party',
    partyChat: 'Party chat',
    pick: 'Pick your champion',
    preview: 'Loom phone preview',
    primary: 'Primary role',
    queued: 'In queue',
    quit: 'Quit',
    ranked: 'Ranked Solo/Duo',
    search: 'Search',
    searchLabel: 'Search champions',
    secondary: 'Secondary role',
    show: 'Show teams',
  },
  meta: {
    description:
      'Accept ready checks, pick champions and chat with your party from your phone. Sho’ma is free, open source and end-to-end encrypted.',
    image: 'Sho’ma Conduit desktop bridge and Loom mobile app preview — The League client, untethered.',
    title: 'Sho’ma — Control the League of Legends client from your phone',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'Pick a mode, invite friends, and set your primary and secondary roles.',
        kicker: '01 · Lobby',
        title: 'Build your party from the couch',
      },
      {
        detail: 'Start matchmaking from your phone and follow the live queue timer.',
        kicker: '02 · Queue',
        title: 'Step away while matchmaking runs',
      },
      {
        detail: 'Get a sound or vibration alert on your phone when a match is ready.',
        kicker: '03 · Ready Check',
        title: 'Accept the pop in one tap',
      },
      {
        detail: 'Ban and pick champions, swap runes, spells and skins, or take a champion from the ARAM bench.',
        kicker: '04 · Champ Select',
        title: 'Lock in before you walk back',
      },
    ],
    eyebrow: 'Every pre-game moment',
    label: 'Walkthrough chapters',
    title: 'From lobby invite to champion lock-in.',
  },
} as const
