import { minLength, minValue, number, object, pipe, string } from 'valibot'

import { parseOrNull } from '@/core/lcu/parsers/base'

import { contradictsQueue, findLocalMember } from './loadout-access'

import type { ChampSelectSession } from './champ-select-actions'
import type { GameflowSession } from '@/core/lcu/parsers/gameflow'

const PuuidSchema = object({ puuid: pipe(string(), minLength(1)) })
const SummonerIdSchema = object({ summonerId: pipe(number(), minValue(1)) })

// Whose account it is and in which game, as the player decides it
export interface SaveTarget {
  cellId: number
  // The client may not say it
  gameId: number | undefined
  // Undefined when nothing says it
  gameMode: string | undefined
  puuid: string
  queueId: number
  // The client may not say it either
  summonerId: number | undefined
}

// Whose champ select the screen is in
export interface ChampSelectContext {
  // Null while the client doesn't say it
  puuid: string | null
  // How many times the connection came back
  reconnections: number
  session: ChampSelectSession
}

// The client's 0, -1 and '' are none
function isKnown(value: number | string | null | undefined): boolean {
  return typeof value === 'number' ? value > 0 : Boolean(value)
}

function agrees(left: number | string | null | undefined, right: number | string | null | undefined): boolean {
  return !isKnown(left) || !isKnown(right) || left === right
}

function readPlayer(player: unknown) {
  const puuid = parseOrNull(PuuidSchema, player)?.puuid
  const summonerId = parseOrNull(SummonerIdSchema, player)?.summonerId

  return { puuid, summonerId }
}

export function readPuuid(summoner: unknown): string | null {
  return readPlayer(summoner).puuid ?? null
}

// Whether nothing they say tells any of them apart, all together: one that doesn't say may agree with two that aren't the
// Same. What privacy leaves out ('' or 0) says nothing
export function isOnePlayer(players: readonly unknown[]): boolean {
  const known = players.map(readPlayer)

  return [
    known.flatMap(({ puuid }) => {
      return puuid ?? []
    }),
    known.flatMap(({ summonerId }) => {
      return summonerId ?? []
    }),
  ].every((ids) => {
    return new Set<number | string>(ids).size < 2
  })
}

// Whether the account's player may be the one in the player's place in the team
export function isLocalPlayer(session: ChampSelectSession | null, summoner: unknown): boolean {
  const local = session ? findLocalMember(session) : undefined

  return local !== undefined && isOnePlayer([local, summoner])
}

// Null until it's known whose account it is, and that it's the one in the game
export function readSaveTarget(
  session: ChampSelectSession | null,
  summoner: unknown,
  gameMode: string | undefined,
): SaveTarget | null {
  const { gameId, localPlayerCellId, queueId } = session ?? {}
  const { puuid, summonerId = readPlayer(session && findLocalMember(session)).summonerId } = readPlayer(summoner)

  return puuid && localPlayerCellId !== undefined && queueId !== undefined && isLocalPlayer(session, summoner)
    ? { cellId: localPlayerCellId, gameId, gameMode, puuid, queueId, summonerId }
    : null
}

export function isTargetAccount(summoner: unknown, target: SaveTarget): boolean {
  return readPuuid(summoner) === target.puuid && isOnePlayer([summoner, target])
}

export function isTargetSession(session: ChampSelectSession, target: SaveTarget): boolean {
  return (
    session.gameId === target.gameId &&
    session.queueId === target.queueId &&
    session.localPlayerCellId === target.cellId &&
    isLocalPlayer(session, target)
  )
}

// Whether the game the client is in may be the one it was decided in: nothing it says is of another, nor that champ select is
// Over there
export function isTargetGame({ gameId, phase, queue }: GameflowSession, target: SaveTarget): boolean {
  return (
    agrees(phase, 'ChampSelect') &&
    agrees(gameId, target.gameId) &&
    agrees(queue?.id, target.queueId) &&
    agrees(queue?.gameMode, target.gameMode) &&
    !contradictsQueue(target.queueId, queue?.gameMode)
  )
}

// Whether nothing says it's of another account or another champ select, whatever its turn
export function isLikeContext(before: ChampSelectContext, now: ChampSelectContext): boolean {
  const from = findLocalMember(before.session)
  const to = findLocalMember(now.session)

  return (
    agrees(before.session.gameId, now.session.gameId) &&
    before.session.queueId === now.session.queueId &&
    before.session.localPlayerCellId === now.session.localPlayerCellId &&
    from !== undefined &&
    to !== undefined &&
    isOnePlayer([from, to]) &&
    agrees(before.puuid, now.puuid)
  )
}

// After a lost connection it has to be surely the same one
export function isSameContext(before: ChampSelectContext, now: ChampSelectContext): boolean {
  const isSure = before.puuid !== null && isKnown(before.session.gameId) && isKnown(now.session.gameId)

  return isLikeContext(before, now) && (isSure || before.reconnections === now.reconnections)
}

// With what it says now and didn't before, so one that didn't say isn't the same as every other
export function learnContext(before: ChampSelectContext, now: ChampSelectContext): ChampSelectContext {
  const session = isKnown(before.session.gameId) || !isKnown(now.session.gameId) ? before.session : now.session
  const puuid = before.puuid ?? now.puuid

  return session === before.session && puuid === before.puuid ? before : { ...before, puuid, session }
}
