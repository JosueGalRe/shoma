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
