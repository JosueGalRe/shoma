import type { IconName } from '@shoma/ui/icon'

export const CONDUIT_VERSION = 'v0.4.0'

const github = 'https://github.com/JosueGalRe/shoma'
const installer = `${github}/releases/download/conduit-${CONDUIT_VERSION}/Shoma.Conduit_${CONDUIT_VERSION.slice(1)}`

export const LINKS = {
  app: 'https://app.shoma.lol',
  github,
  macos: `${installer}_aarch64.dmg`,
  releases: `${github}/releases/latest`,
  windows: `${installer}_x64-setup.exe`,
} as const

export interface FeatureCoverage {
  readonly description: string
  readonly icon: IconName
  readonly title: string
}

export const FEATURE_COVERAGE: readonly FeatureCoverage[] = [
  {
    description: 'Create lobbies, switch queues, invite friends, and set lane preferences before sitting down.',
    icon: 'dashboard',
    title: 'Lobby & Party Setup',
  },
  {
    description: 'Start matchmaking, track live queue timers, and accept ready checks with audio and vibration alerts.',
    icon: 'success',
    title: 'Queue & Ready Check',
  },
  {
    description: 'Show your pick intent, ban a champion and lock in your choice in queues that support those actions.',
    icon: 'champion',
    title: 'Bans & Champion Pick',
  },
  {
    description: 'Swap rune pages, adjust summoner spells, and pick skins before the loading screen starts.',
    icon: 'rune',
    title: 'Runes, Spells & Skins',
  },
  {
    description: 'Request pick-order or champion swaps and grab bench picks in ARAM without sprinting to your desk.',
    icon: 'switch',
    title: 'Swaps & ARAM Bench',
  },
  {
    description: 'Read party chat, accept incoming lobby invites, and check which friends are online from your phone.',
    icon: 'chat',
    title: 'Social & Party Chat',
  },
]

export interface FaqEntry {
  readonly answer: string
  readonly question: string
}

export const FAQ_ENTRIES: readonly FaqEntry[] = [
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
]

export const RIOT_DISCLAIMER =
  'Sho’ma isn’t endorsed by Riot Games and doesn’t reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. League of Legends and Riot Games are trademarks or registered trademarks of Riot Games, Inc.'

export const SIM_CHAMPIONS = [
  { lane: 'Jungle', name: 'Vi' },
  { lane: 'Bot', name: 'Jinx' },
  { lane: 'Mid', name: 'Hwei' },
  { lane: 'Mid', name: 'Zed' },
  { lane: 'Support', name: 'Morgana' },
  { lane: 'Mid', name: 'Ahri' },
  { lane: 'Bot', name: 'Ashe' },
  { lane: 'Jungle', name: 'Lee Sin' },
  { lane: 'Support', name: 'Thresh' },
  { lane: 'Top', name: 'Garen' },
  { lane: 'Support', name: 'Blitzcrank' },
  { lane: 'Jungle', name: 'Viego' },
] as const
