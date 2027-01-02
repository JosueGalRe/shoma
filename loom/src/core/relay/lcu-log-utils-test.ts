import { LcuPaths } from '@shoma/protocol-contract'
import { expect, test } from 'vitest'

import { logPath } from './lcu-log-utils'

const { champSelect, champions, lobby, perks, social, summoner } = LcuPaths
const id = 987_654
const secret = 'private/id?#'

test.each([
  [LcuPaths.challenges.playerSummary(secret), '/lol-challenges/v1/summary-player-data/player/:puuid'],
  [champSelect.action(id), '/lol-champ-select/v1/session/actions/:actionId'],
  [champSelect.benchSwap(id), '/lol-champ-select/v1/session/bench/swap/:championId'],
  [champSelect.championSwap(id, 'request'), '/lol-champ-select/v1/session/champion-swaps/:tradeId/request'],
  [champSelect.championSwap(id, 'accept'), '/lol-champ-select/v1/session/champion-swaps/:tradeId/accept'],
  [champSelect.championSwap(id, 'decline'), '/lol-champ-select/v1/session/champion-swaps/:tradeId/decline'],
  [champSelect.championSwap(id, 'cancel'), '/lol-champ-select/v1/session/champion-swaps/:tradeId/cancel'],
  [champSelect.pickOrderSwap(id, 'accept'), '/lol-champ-select/v1/session/pick-order-swaps/:id/accept'],
  [champSelect.pickOrderSwap(id, 'decline'), '/lol-champ-select/v1/session/pick-order-swaps/:id/decline'],
  [champSelect.positionSwap(id, 'accept'), '/lol-champ-select/v1/session/position-swaps/:id/accept'],
  [champSelect.positionSwap(id, 'decline'), '/lol-champ-select/v1/session/position-swaps/:id/decline'],
  [champions.championSkins(id, 7), '/lol-champions/v1/inventories/:summonerId/champions/:championId/skins'],
  [champions.inventorySkinsMinimal(id), '/lol-champions/v1/inventories/:summonerId/skins-minimal'],
  [champions.queueChampionsMinimal(id, 450), '/lol-champions/v1/inventories/:summonerId/:queueId/champions-minimal-per-queue'],
  [LcuPaths.collections.wardSkins(id), '/lol-collections/v1/inventories/:summonerId/ward-skins'],
  [LcuPaths.gameQueues.queue(id), '/lol-game-queues/v1/queues/:queueId'],
  [LcuPaths.loadouts.loadout('private'), '/lol-loadouts/v4/loadouts/:id'],
  [lobby.agsJoinCode(secret), '/lol-lobby/v2/ags/:activityId/joinCode'],
  [lobby.customTeam('TEAM1'), '/lol-lobby/v2/lobby/team/:team'],
  [lobby.memberGrantInvite(id), '/lol-lobby/v2/lobby/members/:summonerId/grant-invite'],
  [lobby.memberKick(id), '/lol-lobby/v2/lobby/members/:summonerId/kick'],
  [lobby.memberPromote(id), '/lol-lobby/v2/lobby/members/:summonerId/promote'],
  [lobby.memberRevokeInvite(id), '/lol-lobby/v2/lobby/members/:summonerId/revoke-invite'],
  [lobby.notification(secret), '/lol-lobby/v2/notifications/:notificationId'],
  [lobby.receivedInvitationAccept(secret), '/lol-lobby/v2/received-invitations/:invitationId/accept'],
  [lobby.receivedInvitationDecline(secret), '/lol-lobby/v2/received-invitations/:invitationId/decline'],
  [LcuPaths.maps.map(id), '/lol-maps/v1/map/:mapId'],
  [perks.page(id), '/lol-perks/v1/pages/:pageId'],
  [perks.quickPlaySelection(id, secret), '/lol-perks/v1/quick-play-selections/champion/:championId/position/:position'],
  [
    perks.recommendedPages(id, secret, 11),
    '/lol-perks/v1/recommended-pages/champion/:championId/position/:position/map/:mapId',
  ],
  [LcuPaths.platformConfig.namespaceKey(secret, secret), '/lol-platform-config/v1/namespaces/:namespace/:key'],
  [LcuPaths.regalia.summoner(id), '/lol-regalia/v2/summoners/:summonerId/regalia'],
  [social.conversationMessages('private'), '/lol-chat/v1/conversations/:id/messages'],
  [social.conversationParticipants('private'), '/lol-chat/v1/conversations/:id/participants'],
  [summoner.byPuuid(secret), '/lol-summoner/v2/summoners/puuid/:puuid'],
  [summoner.summoner(id), '/lol-summoner/v1/summoners/:summonerId'],
  [summoner.summonersByName(secret), '/lol-summoner/v1/summoners'],
  [`${lobby.customBots}/private/private/100`, '/lol-lobby/v1/lobby/custom/bots/:botId/:botUuid/:team'],
  ['/lol-game-data/assets/v1/champions/7.json', '/lol-game-data/assets/v1/champions/:championId.json'],
  [`${champSelect.session}/champion-swaps/123/private`, '/lol-champ-select/v1/session/*'],
  [`${lobby.lobby}/members/123/private`, '/lol-lobby/v2/lobby/*'],
  ['/lol-regalia/v2/summoners/private/regalia/extra', 'unknown'],
  ['/private', 'unknown'],
])('logs only the static template for %s', (path, template) => {
  expect(logPath(`${path}?token=private#private`)).toBe(template)
})

test.each([
  '/lol-cosmetics/v1/selection/companion',
  '/lol-catalog/v1/items/EMOTE',
  '/lol-cosmetics/v1/inventories/default/companions',
  '/lol-client-config/v3/client-config/lol.client_settings.tft',
  '/riotclient/region-locale',
  LcuPaths.loadouts.account,
])('recognizes the exact descriptor path %s without fragments', (path) => {
  expect(logPath(`${path}#private`)).toBe(path)
})
