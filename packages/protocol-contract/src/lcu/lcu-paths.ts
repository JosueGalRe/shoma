export const LcuPaths = {
  assetServing: {
    regalia: '/lol-game-data/assets/v1/regalia.json',
    summonerSpells: '/lol-game-data/assets/v1/summoner-spells.json',
  },
  challenges: {
    playerSummary(puuid: string) {
      return `/lol-challenges/v1/summary-player-data/player/${encodeURIComponent(puuid)}`
    },
  },
  champSelect: {
    action(actionId: number) {
      return `/lol-champ-select/v1/session/actions/${actionId}`
    },
    bannableChampionIds: '/lol-champ-select/v1/bannable-champion-ids',
    benchSwap(championId: number) {
      return `/lol-champ-select/v1/session/bench/swap/${championId}`
    },
    // POST, by the id of the ally's entry in the session's `trades`
    championSwap(tradeId: number, call: 'accept' | 'cancel' | 'decline' | 'request') {
      return `/lol-champ-select/v1/session/champion-swaps/${tradeId}/${call}`
    },
    mySelection: '/lol-champ-select/v1/session/my-selection',
    mySelectionReroll: '/lol-champ-select/v1/session/my-selection/reroll',
    ongoingChampionSwap: '/lol-champ-select/v1/ongoing-champion-swap',
    pickOrderSwap(id: number, call: 'accept' | 'decline') {
      return `/lol-champ-select/v1/session/pick-order-swaps/${id}/${call}`
    },
    pickableChampionIds: '/lol-champ-select/v1/pickable-champion-ids',
    pickableSkinIds: '/lol-champ-select/v1/pickable-skin-ids',
    positionSwap(id: number, call: 'accept' | 'decline') {
      return `/lol-champ-select/v1/session/position-swaps/${id}/${call}`
    },
    session: '/lol-champ-select/v1/session',
    subsetChampionList: '/lol-lobby-team-builder/champ-select/v1/subset-champion-list',
  },
  championMastery: {
    localPlayer: '/lol-champion-mastery/v1/local-player/champion-mastery',
  },
  champions: {
    championSkins(summonerId: number, championId: number) {
      return `/lol-champions/v1/inventories/${summonerId}/champions/${championId}/skins`
    },
    inventorySkinsMinimal(summonerId: number) {
      return `/lol-champions/v1/inventories/${summonerId}/skins-minimal`
    },
    queueChampionsMinimal(summonerId: number, queueId: number) {
      return `/lol-champions/v1/inventories/${summonerId}/${queueId}/champions-minimal-per-queue`
    },
  },
  clash: {
    // The player's Clash teams and their group chats (multiUserChatId), which the client joins on its own
    chatRosters: '/lol-clash/v1/player/chat-rosters',
    tournaments: '/lol-clash/v1/all-tournaments',
    visible: '/lol-clash/v1/visible',
  },
  collections: {
    wardSkins(summonerId: number) {
      return `/lol-collections/v1/inventories/${summonerId}/ward-skins`
    },
  },
  endOfGame: {
    dismissStats: '/lol-end-of-game/v1/state/dismiss-stats',
  },
  gameQueues: {
    queue(queueId: number) {
      return `/lol-game-queues/v1/queues/${queueId}`
    },
    queues: '/lol-game-queues/v1/queues',
  },
  gameflow: {
    phase: '/lol-gameflow/v1/gameflow-phase',
    session: '/lol-gameflow/v1/session',
  },
  honor: {
    ballot: '/lol-honor-v2/v1/ballot',
    ballotRefresh: '/lol-honor-v2/v1/ballot/refresh',
    config: '/lol-honor-v2/v1/config',
    honorPlayer: '/lol-honor/v1/honor',
    submitBallot: '/lol-honor/v1/ballot',
  },
  loadouts: {
    account: '/lol-loadouts/v4/loadouts/scope/account',
    loadout(id: string) {
      return `/lol-loadouts/v4/loadouts/${id}`
    },
  },
  lobby: {
    agsActivityId: '/lol-lobby/v2/ags/agsActivityId',
    agsJoinCode(activityId: string) {
      return `/lol-lobby/v2/ags/${encodeURIComponent(activityId)}/joinCode`
    },
    customAvailableBots: '/lol-lobby/v2/lobby/custom/available-bots',
    customBots: '/lol-lobby/v1/lobby/custom/bots',
    // The one a custom game's lobby uses, as the client does: a first lane and FILL
    customPositionPreferences: '/lol-lobby/v1/lobby/members/localMember/position-preferences',
    customStartChampSelect: '/lol-lobby/v1/lobby/custom/start-champ-select',
    // A custom game's teams: TEAM1, TEAM2 or SPECTATOR
    customTeam(team: string) {
      return `/lol-lobby/v2/lobby/team/${team}`
    },
    invitations: '/lol-lobby/v2/lobby/invitations',
    lobby: '/lol-lobby/v2/lobby',
    localMemberPlayerSlots: '/lol-lobby/v1/lobby/members/localMember/player-slots',
    localMemberPositionPreferences: '/lol-lobby/v2/lobby/members/localMember/position-preferences',
    matchmakingSearch: '/lol-lobby/v2/lobby/matchmaking/search',
    memberGrantInvite(summonerId: number) {
      return `/lol-lobby/v2/lobby/members/${summonerId}/grant-invite`
    },
    memberKick(summonerId: number) {
      return `/lol-lobby/v2/lobby/members/${summonerId}/kick`
    },
    memberPromote(summonerId: number) {
      return `/lol-lobby/v2/lobby/members/${summonerId}/promote`
    },
    memberRevokeInvite(summonerId: number) {
      return `/lol-lobby/v2/lobby/members/${summonerId}/revoke-invite`
    },
    notification(notificationId: string) {
      return `/lol-lobby/v2/notifications/${encodeURIComponent(notificationId)}`
    },
    notifications: '/lol-lobby/v2/notifications',
    partyType: '/lol-lobby/v2/lobby/partyType',
    quickplayMemberData: '/lol-lobby/v2/lobby/quickplayMemberData',
    receivedInvitationAccept(invitationId: string) {
      return `/lol-lobby/v2/received-invitations/${encodeURIComponent(invitationId)}/accept`
    },
    receivedInvitationDecline(invitationId: string) {
      return `/lol-lobby/v2/received-invitations/${encodeURIComponent(invitationId)}/decline`
    },
    receivedInvitations: '/lol-lobby/v2/received-invitations',
    // Arena's slots: the local player moves to { subteamIndex, intraSubteamPosition }, swapping with whoever sat there
    subteamData: '/lol-lobby/v2/lobby/subteamData',
  },
  maps: {
    map(mapId: number) {
      return `/lol-maps/v1/map/${mapId}`
    },
    maps: '/lol-maps/v2/maps',
  },
  matchHistory: {
    recentPlayers: '/lol-match-history/v1/recently-played-summoners',
  },
  matchmaking: {
    readyCheck: '/lol-matchmaking/v1/ready-check',
    readyCheckAccept: '/lol-matchmaking/v1/ready-check/accept',
    readyCheckDecline: '/lol-matchmaking/v1/ready-check/decline',
    search: '/lol-matchmaking/v1/search',
  },
  perks: {
    currentPage: '/lol-perks/v1/currentpage',
    page(pageId: number) {
      return `/lol-perks/v1/pages/${pageId}`
    },
    pages: '/lol-perks/v1/pages',
    perks: '/lol-perks/v1/perks',
    quickPlaySelection(championId: number, position: string) {
      return `/lol-perks/v1/quick-play-selections/champion/${championId}/position/${encodeURIComponent(position)}`
    },
    recommendedChampionPositions: '/lol-perks/v1/recommended-champion-positions',
    recommendedPages(championId: number, position: string, mapId: number) {
      return `/lol-perks/v1/recommended-pages/champion/${championId}/position/${encodeURIComponent(position)}/map/${mapId}`
    },
    styles: '/lol-perks/v1/styles',
  },
  platformConfig: {
    namespaceKey(namespace: string, key: string) {
      return `/lol-platform-config/v1/namespaces/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`
    },
  },
  preEndOfGame: {
    skip: '/lol-pre-end-of-game/v1/skip-pre-end-of-game',
  },
  regalia: {
    summoner(summonerId: number) {
      return `/lol-regalia/v2/summoners/${summonerId}/regalia`
    },
  },
  settings: {
    // The client's champ select account settings: the last skin and spells per champion
    champSelect: '/lol-settings/v1/account/champ-select',
    // Its champ select preferences: the favorite champions per position
    champSelectPreferences: '/lol-settings/v2/account/LCUPreferences/lol-champ-select',
  },
  social: {
    // The conversation on screen, { id }: the LCU doesn't count it unread. DELETE when none is
    activeConversation: '/lol-chat/v1/conversations/active',
    conversationMessages(conversationId: string) {
      return `/lol-chat/v1/conversations/${conversationId}/messages`
    },
    // Who is in a group chat right now
    conversationParticipants(conversationId: string) {
      return `/lol-chat/v1/conversations/${conversationId}/participants`
    },
    conversations: '/lol-chat/v1/conversations',
    friendGroups: '/lol-chat/v1/friend-groups',
    friendRequests: '/lol-chat/v2/friend-requests',
    friends: '/lol-chat/v1/friends',
    me: '/lol-chat/v1/me',
    // The friend list's order and grouping, written whole
    settings: '/lol-chat/v1/settings',
  },
  suggestedPlayers: {
    suggestedPlayers: '/lol-suggested-players/v1/suggested-players',
  },
  summoner: {
    byPuuid(puuid: string) {
      return `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(puuid)}`
    },
    currentSummoner: '/lol-summoner/v1/current-summoner',
    currentSummonerRerollPoints: '/lol-summoner/v1/current-summoner/rerollPoints',
    summoner(summonerId: number) {
      return `/lol-summoner/v1/summoners/${summonerId}`
    },
    summonersByName(name: string) {
      return `/lol-summoner/v1/summoners?name=${encodeURIComponent(name)}`
    },
  },
} as const

export const LcuPathPatterns = {
  gameQueue: /^\/lol-game-queues\/v1\/queues\/(?<queueId>\d+)$/,
  map: /^\/lol-maps\/v1\/map\/(?<mapId>\d+)$/,
} as const

export type LcuPath = string
