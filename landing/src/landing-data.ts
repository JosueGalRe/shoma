export const CONDUIT_VERSION = __CONDUIT_VERSION__
export const MACOS_QUARANTINE_COMMAND = 'xattr -dr com.apple.quarantine "/Applications/Shoma Conduit.app"'

const github = 'https://github.com/JosueGalRe/shoma'

export const LINKS = {
  app: 'https://app.shoma.lol',
  download: '/download',
  github,
  macos: '/download/macos',
  releases: `${github}/releases/latest`,
  windows: '/download/windows',
} as const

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
