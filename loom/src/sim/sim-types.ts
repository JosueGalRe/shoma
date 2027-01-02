export interface SimResponse {
  content: unknown
  status: number
}

// What the LCU would push for a path; 404 with null content when it's gone
export interface SimEvent {
  content: unknown
  path: string
  status: number
}

// A real client's answers by path, from scripts/capture-sim-data.ts
export type SimCaptures = Record<string, SimResponse>

export interface SimPerson {
  gameName: string
  iconId: number
  level: number
  puuid: string
  summonerId: number
  tagLine: string
}

export interface SimMember {
  // Invite privileges the owner granted (Grant Invites); the owner and an open party's members have them anyway
  canInvite?: boolean
  firstPosition: string
  isLeader: boolean
  // Swift Play's party ready
  isReady: boolean
  playerSlots: unknown[]
  secondPosition: string
  // The Arena slot the player moved to, [subteamIndex, intraSubteamPosition]; the lobby seats the rest in the free ones
  subteam?: [number, number]
  summonerId: number
  // A custom game's team; 100 when left out
  team?: 100 | 200
}

export interface SimBot {
  championId: number
  difficulty: string
  position: string
  team: 100 | 200
  uuid: string
}

// A custom game's lobby as created, and the bots added to it
export interface SimCustomGame {
  bots: SimBot[]
  mutatorName: string
  name: string
  teamSize: number
}

export interface SimSentInvitation {
  acceptAt: number
  state: string
  summonerId: number
}

export interface SimLobby {
  custom?: SimCustomGame
  invitations: SimSentInvitation[]
  isCustom: boolean
  members: SimMember[]
  partyId: string
  partyType: string
  queueId: number
}

export interface SimReceivedInvitation {
  fromSummonerId: number
  invitationId: string
  queueId: number
  timestamp: number
}

export interface SimChatMessage {
  body: string
  fromPid: string
  id: string
  timestamp: number
}

export interface SimFriendRequest {
  gameName: string
  puuid: string
  tagLine: string
}

export interface SimChat {
  // The conversation on screen, which the LCU doesn't count unread; optional for state saved before it
  active?: string
  // In a Clash team (panel), whose group chat the client joins; the account has none to capture
  clash?: boolean
  // Conversations loom opened with a friend who had none, by id (the friend's pid)
  conversations: string[]
  friendRequests: SimFriendRequest[]
  // By conversation id. One the world hasn't touched shows only the last message of its capture
  messages: Record<string, SimChatMessage[]>
  // A friend answers a moment after a message
  replies: { conversationId: string; dueAt: number }[]
  unread: Record<string, number>
}

export interface SimReadyCheck {
  acceptedAt: number | null
  poppedAt: number
  response: 'Accepted' | 'None'
}

export interface SimSearch {
  // When the match pops on its own; null waits for the panel
  popAt: number | null
  startedAt: number
}

export interface SimChampSelectCell {
  // ARAM: the champion cards dealt to this player, one of which they pick
  cards: number[]
  cellId: number
  championId: number
  // The hover or planned pick, until the pick locks
  intent: number
  // Kept for the other team too, which the client hides
  position: string
  skinId: number
  spell1Id: number
  spell2Id: number
  // 0 for the other team
  summonerId: number
  // ARAM: when the bot playing this cell swaps its champion with one on the bench
  swapAt: number | null
  team: number
  wardSkinId: number
}

export interface SimChampSelectAction {
  actorCellId: number
  // When the bot playing this cell hovers and locks, set as its turn starts
  bot: { hoverAt: number; lockAt: number } | null
  championId: number
  completed: boolean
  id: number
  type: 'ban' | 'pick' | 'ten_bans_reveal'
}

export type SimChampSwapEnd = 'ACCEPTED' | 'DECLINED' | 'CANCELLED'

// A champion trade between the local player and an ally, from the local player's side
export interface SimChampSwap {
  cellId: number
  // When a waiting swap ends on its own: the bot's answer, or the requester's client cancelling at 15 s.
  // Once ended, when the client clears it
  dueAt: number
  isLocalRequester: boolean
  // How a waiting swap ends at dueAt
  outcome: SimChampSwapEnd
  // As they were asked for, kept once traded
  requesterChampionId: number
  responderChampionId: number
  state: 'SENT' | 'RECEIVED' | SimChampSwapEnd
}

export interface SimChampSelect {
  actions: SimChampSelectAction[][]
  // ARAM: the local team's cards nobody picked, which any of them can swap for their champion
  bench: number[]
  cells: SimChampSelectCell[]
  championSwap: SimChampSwap | null
  counter: number
  // When the phase or the turn in progress runs out
  deadline: number
  gameId: number
  // ARAM (AllRandomPickStrategy): cards and a bench instead of a draft
  hasCards: boolean
  id: string
  localCellId: number
  phase: 'PLANNING' | 'BAN_PICK' | 'FINALIZATION' | 'GAME_STARTING'
  queueId: number
  // Swift Play: the client skips champ select and goes straight to the game
  skipped: boolean
  // Arena (SimulPickStrategy): how many players make a team, 0 for the rest. Every player is a cell of the local
  // Team, which only sees its own subteam
  subteamSize: number
  // When the LCU last refreshed the timer, sent as internalNowInEpochMs
  timerAt: number
  timerTotal: number
  // The actions group in progress
  turn: number
}

export interface SimGame {
  phase: 'GameStart' | 'InProgress' | 'WaitingForStats' | 'PreEndOfGame' | 'EndOfGame'
  startedAt: number
}

export interface SimHonorCandidate {
  botPlayer: boolean
  championId: number
  championName: string
  gameName: string
  puuid: string
  role: 'BOTTOM' | 'JUNGLE' | 'MIDDLE' | 'TOP' | 'UTILITY'
  skinSplashPath: string
  summonerId: number
  summonerName: string
}

export interface SimHonorBallot {
  eligibleAllies: SimHonorCandidate[]
  eligibleOpponents: SimHonorCandidate[]
  gameId: number
  honoredPlayers: { honorType: string; recipientPuuid: string }[]
  votePool: { votes: number }
}

// One of /lol-lobby/v2/notifications, shaped as the generated schema: no recording has one
export interface SimLobbyNotification {
  notificationId: string
  notificationReason: string
  summonerIds: number[]
  timestamp: number
}

// Plain JSON, so it survives a reload in sessionStorage
export interface SimState {
  autoPopMs: number | null
  chat: SimChat
  champSelect: SimChampSelect | null
  // From the game's start until play again; the lobby stays hidden meanwhile
  game: SimGame | null
  honorBallot: SimHonorBallot | null
  joinCodes: Record<string, unknown>
  lobby: SimLobby | null
  lobbyNotifications: SimLobbyNotification[]
  // Bodies loom PUT or PATCHed on paths the world doesn't model, answered back on GET
  overrides: Record<string, unknown>
  perkPages: unknown[] | null
  readyCheck: SimReadyCheck | null
  receivedInvitations: SimReceivedInvitation[]
  search: SimSearch | null
}

export interface SimWorldOptions {
  captures: SimCaptures
  initialTeammates?: number
  // Bots' choices and timing; tests pass a fixed one
  random?: () => number
  state?: SimState
}
