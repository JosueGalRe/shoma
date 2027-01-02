import { LcuPaths } from '@shoma/protocol-contract'

const paths = new Set([
  '/lol-cosmetics/v1/selection/companion',
  '/lol-catalog/v1/items/EMOTE',
  '/lol-cosmetics/v1/inventories/default/companions',
  '/lol-client-config/v3/client-config/lol.client_settings.tft',
  '/riotclient/region-locale',
  '/lol-summoner/v1/summoners',
])

for (const group of Object.values(LcuPaths)) {
  for (const path of Object.values(group)) {
    if (typeof path === 'string') {
      paths.add(path)
    }
  }
}

// Match whole routes, but return only these constants. Even swap verbs must be allowlisted.
const { session } = LcuPaths.champSelect
const { lobby, receivedInvitations } = LcuPaths.lobby
const templates = [
  '/lol-challenges/v1/summary-player-data/player/:puuid',
  `${session}/actions/:actionId`,
  `${session}/bench/swap/:championId`,
  `${session}/champion-swaps/:tradeId/accept`,
  `${session}/champion-swaps/:tradeId/cancel`,
  `${session}/champion-swaps/:tradeId/decline`,
  `${session}/champion-swaps/:tradeId/request`,
  `${session}/pick-order-swaps/:id/accept`,
  `${session}/pick-order-swaps/:id/decline`,
  `${session}/position-swaps/:id/accept`,
  `${session}/position-swaps/:id/decline`,
  '/lol-champions/v1/inventories/:summonerId/champions/:championId/skins',
  '/lol-champions/v1/inventories/:summonerId/skins-minimal',
  '/lol-champions/v1/inventories/:summonerId/:queueId/champions-minimal-per-queue',
  '/lol-collections/v1/inventories/:summonerId/ward-skins',
  '/lol-game-data/assets/v1/champions/:championId.json',
  `${LcuPaths.gameQueues.queues}/:queueId`,
  '/lol-loadouts/v4/loadouts/:id',
  '/lol-lobby/v2/ags/:activityId/joinCode',
  `${LcuPaths.lobby.customBots}/:botId/:botUuid/:team`,
  `${lobby}/team/:team`,
  `${lobby}/members/:summonerId/grant-invite`,
  `${lobby}/members/:summonerId/kick`,
  `${lobby}/members/:summonerId/promote`,
  `${lobby}/members/:summonerId/revoke-invite`,
  `${LcuPaths.lobby.notifications}/:notificationId`,
  `${receivedInvitations}/:invitationId/accept`,
  `${receivedInvitations}/:invitationId/decline`,
  '/lol-maps/v1/map/:mapId',
  `${LcuPaths.perks.pages}/:pageId`,
  '/lol-perks/v1/quick-play-selections/champion/:championId/position/:position',
  '/lol-perks/v1/recommended-pages/champion/:championId/position/:position/map/:mapId',
  '/lol-platform-config/v1/namespaces/:namespace/:key',
  '/lol-regalia/v2/summoners/:summonerId/regalia',
  LcuPaths.social.conversationMessages(':id'),
  LcuPaths.social.conversationParticipants(':id'),
  '/lol-summoner/v2/summoners/puuid/:puuid',
  '/lol-summoner/v1/summoners/:summonerId',
].map((template) => {
  const pattern = new RegExp(`^${template.replaceAll('.', '[.]').replaceAll(/:\w+/g, '[^/]+')}$`)

  return { pattern, template }
})

export function logPath(path: string): string {
  const [route = ''] = path.split(/[?#]/, 1)

  if (paths.has(route)) {
    return route
  }

  for (const { pattern, template } of templates) {
    if (pattern.test(route)) {
      return template
    }
  }

  for (const prefix of paths) {
    if (route.startsWith(`${prefix}/`)) {
      return `${prefix}/*`
    }
  }

  return 'unknown'
}
