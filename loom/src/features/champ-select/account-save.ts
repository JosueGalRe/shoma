import { LcuHttpMethod, type LcuHttpMethodValue, LcuPaths } from '@shoma/protocol-contract'

import { parseAccountLoadout } from '@/core/lcu/parsers/champ-select'
import {
  type CatalogEmote,
  type CompanionInventory,
  type CompanionLevel,
  EMOTE_SLOTS,
  type EmoteLoadout,
  type EmoteSlot,
  EMPTY_EMOTE_ID,
} from '@/core/lcu/parsers/cosmetics'
import {
  accountLoadoutDescriptor,
  champSelectSessionDescriptor,
  COMPANION_SELECTION_PATH,
  companionPickerDescriptor,
  currentSummonerDescriptor,
  emoteButtonDescriptor,
  emotePanelDescriptor,
  type FollowedLcu,
  gameflowPhaseDescriptor,
  gameflowSessionDescriptor,
  type LcuQueryDescriptor,
  readLcuNow,
  watchLcu,
} from '@/core/lcu/queries'

import { canChangeEmotes, canChangeLoadout, findLocalMember } from './loadout-access'
import { isOnePlayer, isTargetAccount, isTargetGame, isTargetSession, type SaveTarget } from './save-context'

import type { ChampSelectSession } from './champ-select-actions'
import type { AccountLoadout } from '@/core/lcu/parsers/champ-select'
import type { GameflowSession } from '@/core/lcu/parsers/gameflow'
import type { LcuTransport } from '@/core/relay/lcu-transport'

// Why something isn't saved. `changed`: it was changed elsewhere since the player saw it. `closed`: another account, another
// Game, or it can no longer be changed in this one. `failed`: nothing was sent. `refused`: the client didn't take it.
// `unavailable`: something picked can't be taken anymore. `unsure`: it was sent, and the client doesn't show it
export type SaveProblem = 'changed' | 'closed' | 'failed' | 'refused' | 'unavailable' | 'unsure'
export type SaveOutcome = SaveProblem | 'saved'

// What the client said, for the screen to show
export type OnRead = <TDomain>(descriptor: LcuQueryDescriptor<TDomain>, content: TDomain) => void

export interface EmoteChange {
  from: number
  slot: EmoteSlot
  to: number
}

export interface EmoteDecision {
  changes: EmoteChange[]
  loadoutId: string
  target: SaveTarget
}

export interface CompanionDecision {
  from: number
  target: SaveTarget
  // 0 for none
  to: number
}

interface AccountSave<TContent> {
  check: (now: TContent) => 'changed' | 'saved' | 'unavailable' | 'writable'
  // What it's saved in
  followed: FollowedLcu<TContent>
  isOpen: (session: ChampSelectSession) => boolean
  // Whether both say the same of all that's written, and of all it depends on
  isSame: (left: TContent, right: TContent) => boolean
  // What else it depends on, before the last word on what it goes over
  prepare: (onRead: OnRead) => Promise<SaveProblem | null>
  request: (now: TContent) => { body?: unknown; method: LcuHttpMethodValue; path: string }
  // What the client would have after it
  result: (now: TContent) => TContent
  target: SaveTarget
}

type Told<TContent> = Pick<FollowedLcu<TContent>, 'isUnread' | 'last'>

// Where the player is, since the section is offered
export interface FollowedPlace {
  game: Told<GameflowSession>
  phase: Told<string>
  session: Told<ChampSelectSession>
  summoner: Told<Record<string, unknown>>
}

export interface SaveTools {
  onRead: OnRead
  place: FollowedPlace
  // Aborted once the player leaves the screen it was decided in, even if they come back
  signal: AbortSignal
  transport: LcuTransport
}

const READS = 3
const CONFIRM_WAIT_MS = 400

async function readStrictly<TDomain>(descriptor: LcuQueryDescriptor<TDomain>, transport: LcuTransport): Promise<TDomain> {
  const content = await readLcuNow({ ...descriptor, strict: true }, transport)

  if (content === null) {
    throw new TypeError(`Nothing to read: ${descriptor.path}`)
  }

  return content
}

async function areOn(descriptors: readonly LcuQueryDescriptor<boolean>[], transport: LcuTransport): Promise<boolean> {
  const switches = await Promise.all(
    descriptors.map((descriptor) => {
      return readStrictly(descriptor, transport)
    }),
  )

  return switches.every(Boolean)
}

// The last word on a resource: a read nothing was changed during, that says the same as its last update. Null when they say
// Otherwise, and then the screen gets the update: nothing tells which is newer, however many times it's asked. An update that
// Couldn't be read counts as another change, for the player to see what's read before anything is sent over it
async function readLastWord<TContent>(
  followed: FollowedLcu<TContent>,
  isSame: (left: TContent, right: TContent) => boolean,
  { alongside, onRead, transport }: { alongside?: () => Promise<unknown>; onRead: OnRead; transport: LcuTransport },
): Promise<TContent | null> {
  const { descriptor } = followed

  for (let attempt = 0; attempt < READS; attempt += 1) {
    const { count } = followed
    const [content] = await Promise.all([readStrictly(descriptor, transport), alongside?.()])

    if (followed.count === count) {
      const { isUnread, last, sent } = followed
      const isOurs = sent !== undefined && isSame(sent, content)

      if (last !== undefined && !isOurs && !isSame(last, content)) {
        onRead(descriptor, last)

        return null
      }

      if (isUnread || isOurs) {
        followed.learn(content)
      }

      onRead(descriptor, content)

      return isUnread ? null : content
    }
  }

  return null
}

// Whether something read before still holds, with what came since
function stillAllows<TContent>({ isUnread, last }: Told<TContent>, isAllowed: (content: TContent) => boolean): boolean {
  return !isUnread && (last === undefined || isAllowed(last))
}

// The last update of it, and null after one that couldn't be read
function recall<TContent>({ isUnread, last }: Told<TContent>): (TContent | null)[] {
  return [...(last === undefined ? [] : [last]), ...(isUnread ? [null] : [])]
}

// A write to the account goes out only over what the player saw, for the account and the game they decided it in, and it's
// Saved only when the client shows it so. Nothing the client offers makes the read and the write one: what the PC changes
// In between, without its event here yet, is lost
async function saveToAccount<TContent>(save: AccountSave<TContent>, tools: SaveTools): Promise<SaveOutcome> {
  const { check, followed, isSame, target } = save
  const { place, signal, transport } = tools
  const { descriptor } = followed
  const unfollow = followed.follow()
  // The client's word on where the player is: each has to allow it, whatever the others say
  const session = watchLcu(champSelectSessionDescriptor, transport)
  const summoner = watchLcu({ ...currentSummonerDescriptor, strict: true }, transport)
  const phase = watchLcu({ ...gameflowPhaseDescriptor, strict: true }, transport)
  const game = watchLcu({ ...gameflowSessionDescriptor, strict: true }, transport)
  const watched = [session, summoner, phase, game]
  // How many updates were already old when the screen was last told of it
  let told = followed.count
  let status: number | null = null
  let canPublish = true

  const onRead: OnRead = (read, content) => {
    if (!canPublish || !isStillOpen()) {
      return
    }

    if (read.path === descriptor.path) {
      told = followed.count
    }

    tools.onRead(read, content)
  }

  // What was told before is as good as what's told now: nothing says which is newer
  function isStillOpen() {
    const sessions = [...recall(place.session), ...session.said]
    const summoners = [...recall(place.summoner), ...summoner.said]
    const games = [...recall(place.game), ...game.said]
    const gameIds = games.flatMap((said) => {
      return said?.gameId && said.gameId > 0 ? [said.gameId] : []
    })

    return (
      !signal.aborted &&
      sessions.every((said) => {
        return said !== null && isTargetSession(said, target) && !said.isSpectating && said.timer?.phase !== 'GAME_STARTING'
      }) &&
      // The turns that passed don't count
      session.said.every((said) => {
        return said !== null && save.isOpen(said)
      }) &&
      summoners.every((said) => {
        return isTargetAccount(said, target)
      }) &&
      isOnePlayer([
        target,
        ...summoners,
        ...sessions.map((said) => {
          return said && findLocalMember(said)
        }),
      ]) &&
      [...recall(place.phase), ...phase.said].every((said) => {
        return said === 'ChampSelect'
      }) &&
      new Set(gameIds).size < 2 &&
      games.every((said) => {
        return said !== null && isTargetGame(said, target)
      })
    )
  }

  // Whether the client shows it saved, which may take a moment after answering. Null when it can't be asked
  async function isShown(sentAt: number): Promise<boolean | null> {
    const answeredAt = followed.count
    let shown: boolean | null = null

    for (let attempt = 0; attempt < READS && !shown; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) => {
          setTimeout(resolve, CONFIRM_WAIT_MS)
        })
      }

      if (!isStillOpen()) {
        return null
      }

      try {
        const { count } = followed
        const content = await readStrictly(descriptor, transport)

        // These resources carry no owner. A matching value after a lost answer may belong to the next account.
        await summoner.refresh()

        if (!isStillOpen()) {
          return null
        }

        canPublish = true

        const isNews = followed.count > answeredAt

        // One asked for before an event may be older than it
        if (followed.count === count) {
          onRead(descriptor, content)
        }

        shown =
          check(content) === 'saved' &&
          (!isNews || (!followed.isUnread && followed.last !== undefined && check(followed.last) === 'saved'))

        if (shown && followed.count === sentAt) {
          followed.learn(content)
        }
      } catch {
        // The next one may answer
      }
    }

    return shown
  }

  try {
    const sentAt = await (async () => {
      const problem = await save.prepare(onRead)

      if (problem) {
        return problem
      }

      const now = await readLastWord(followed, isSame, {
        alongside: () => {
          return Promise.all(
            watched.map(({ refresh }) => {
              return refresh()
            }),
          )
        },
        onRead,
        transport,
      })

      if (!isStillOpen()) {
        return 'closed'
      }

      if (now === null) {
        return 'changed'
      }

      const state = check(now)

      // One that was unsure may have gone through
      if (state !== 'writable') {
        return state
      }

      const { body, method, path } = save.request(now)
      const { count } = followed

      followed.send(save.result(now))
      canPublish = false

      try {
        ;({ status } = await transport.request(path, method, body))
      } catch {
        // It may have gone through all the same: what the client shows says so
      }

      return count
    })().catch(() => {
      return 'failed' as const
    })

    if (typeof sentAt !== 'number') {
      return sentAt
    }

    const shown = await isShown(sentAt)

    if (shown && isStillOpen()) {
      return 'saved'
    }

    return status !== null && (status < 200 || status >= 300) && shown === false ? 'refused' : 'unsure'
  } finally {
    // With its section closed nobody else tells the screen
    if (followed.count > told && followed.last !== undefined) {
      onRead(descriptor, followed.last)
    }

    unfollow()

    for (const { stop } of watched) {
      stop()
    }
  }
}

export function isEquippable(emote: CatalogEmote): boolean {
  return emote.ownershipType !== undefined
}

type WholeLoadout = AccountLoadout & { emotes: EmoteLoadout }

// The account's loadout with its 13 emotes, or nothing
export const emoteLoadoutDescriptor = {
  ...accountLoadoutDescriptor,
  parse: (content: unknown) => {
    const { emotes = null, ...loadout } = parseAccountLoadout(content) ?? {}

    return emotes && 'id' in loadout ? { ...loadout, emotes } : null
  },
  strict: true,
} satisfies LcuQueryDescriptor<WholeLoadout>

export interface FollowedEmotes {
  catalog: FollowedLcu<CatalogEmote[]>
  loadout: FollowedLcu<WholeLoadout>
}

function canEquip(emotes: readonly CatalogEmote[], id: number) {
  return emotes.some((emote) => {
    return emote.itemId === id && isEquippable(emote)
  })
}

// All 13 emote slots at once, as the client's own panel sends them: the ones it doesn't change, as they're now. Nothing else
// Of the loadout goes with them
export function saveEmotes(
  { changes, loadoutId, target }: EmoteDecision,
  { catalog, loadout }: FollowedEmotes,
  tools: SaveTools,
): Promise<SaveOutcome> {
  const { transport } = tools
  const picked = changes.flatMap(({ to }) => {
    return to === EMPTY_EMOTE_ID ? [] : [to]
  })

  function canEquipAll(emotes: readonly CatalogEmote[]) {
    return picked.every((id) => {
      return canEquip(emotes, id)
    })
  }

  return saveToAccount<WholeLoadout>(
    {
      check: ({ emotes, id }) => {
        if (id !== loadoutId) {
          return 'changed'
        }

        if (
          changes.every(({ slot, to }) => {
            return emotes[slot] === to
          })
        ) {
          return 'saved'
        }

        const isAsSeen = changes.every(({ from, slot, to }) => {
          return emotes[slot] === from || emotes[slot] === to
        })

        if (!isAsSeen) {
          return 'changed'
        }

        return picked.length === 0 || stillAllows(catalog, canEquipAll) ? 'writable' : 'unavailable'
      },
      followed: loadout,
      isOpen: canChangeEmotes,
      isSame: (left, right) => {
        return (
          left.id === right.id &&
          EMOTE_SLOTS.every((slot) => {
            return left.emotes[slot] === right.emotes[slot]
          })
        )
      },
      prepare: async (onRead) => {
        if (!(await areOn([emoteButtonDescriptor, emotePanelDescriptor], transport))) {
          return 'closed'
        }

        if (picked.length === 0) {
          return null
        }

        const now = await readLastWord(
          catalog,
          (left, right) => {
            return picked.every((id) => {
              return canEquip(left, id) === canEquip(right, id)
            })
          },
          { onRead, transport },
        )

        return now && canEquipAll(now) ? null : 'unavailable'
      },
      request: ({ emotes, id }) => {
        const itemIds = new Map(
          changes.map(({ slot, to }) => {
            return [slot, to]
          }),
        )

        return {
          body: {
            loadout: Object.fromEntries(
              EMOTE_SLOTS.map((slot) => {
                return [slot, { inventoryType: 'EMOTE', itemId: itemIds.get(slot) ?? emotes[slot] }]
              }),
            ),
          },
          method: LcuHttpMethod.PATCH,
          path: LcuPaths.loadouts.loadout(id),
        }
      },
      result: (now) => {
        return {
          ...now,
          emotes: {
            ...now.emotes,
            ...Object.fromEntries(
              changes.map(({ slot, to }) => {
                return [slot, to]
              }),
            ),
          },
        }
      },
      target,
    },
    tools,
  )
}

export function findCompanionLevel(inventory: CompanionInventory, itemId: number): CompanionLevel | undefined {
  return inventory.groups
    .flatMap(({ items }) => {
      return items.flatMap((companion) => {
        return [companion, ...companion.upgrades]
      })
    })
    .find((level) => {
      return level.itemId === itemId
    })
}

// The companion in use, or 0 for none: the default one is what the client goes back to without any
export function readSelectedCompanionId({ defaultItemId, selectedLoadoutItem }: CompanionInventory): number {
  return selectedLoadoutItem.itemId === defaultItemId ? 0 : selectedLoadoutItem.itemId
}

// What the client calls taking none, which a queue may leave out as any other
export const NO_COMPANION_CONTENT_ID = 'NONE_OPTION'

export interface FollowedCompanions {
  disabled: FollowedLcu<Record<string, string[]>>
  inventory: FollowedLcu<CompanionInventory>
}

export function saveCompanion(
  { from, target, to }: CompanionDecision,
  { disabled, inventory }: FollowedCompanions,
  tools: SaveTools,
): Promise<SaveOutcome> {
  const { transport } = tools
  let disabledIds: readonly string[] = []

  function readDisabledIds(queues: Record<string, string[]>) {
    return queues[target.queueId] ?? []
  }

  return saveToAccount<CompanionInventory>(
    {
      check: (now) => {
        const selectedId = readSelectedCompanionId(now)

        if (selectedId === to) {
          return 'saved'
        }

        if (selectedId !== from) {
          return 'changed'
        }

        const level = to === 0 ? { contentId: NO_COMPANION_CONTENT_ID, owned: true } : findCompanionLevel(now, to)
        const isAllowed =
          level?.owned &&
          !disabledIds.includes(level.contentId) &&
          stillAllows(disabled, (queues) => {
            return !readDisabledIds(queues).includes(level.contentId)
          })

        return isAllowed ? 'writable' : 'unavailable'
      },
      followed: inventory,
      isOpen: canChangeLoadout,
      isSame: (left, right) => {
        const leftLevel = findCompanionLevel(left, to)
        const rightLevel = findCompanionLevel(right, to)

        return (
          readSelectedCompanionId(left) === readSelectedCompanionId(right) &&
          leftLevel?.owned === rightLevel?.owned &&
          leftLevel?.contentId === rightLevel?.contentId
        )
      },
      prepare: async (onRead) => {
        if (!(await areOn([companionPickerDescriptor], transport))) {
          return 'closed'
        }

        const now = await readLastWord(
          disabled,
          (left, right) => {
            return readDisabledIds(left).toSorted().join(',') === readDisabledIds(right).toSorted().join(',')
          },
          { onRead, transport },
        )

        if (now === null) {
          return 'unavailable'
        }

        disabledIds = readDisabledIds(now)

        return null
      },
      request: () => {
        return to === 0
          ? { method: LcuHttpMethod.DELETE, path: COMPANION_SELECTION_PATH }
          : { body: to, method: LcuHttpMethod.PUT, path: COMPANION_SELECTION_PATH }
      },
      result: (now) => {
        return { ...now, selectedLoadoutItem: { ...now.selectedLoadoutItem, itemId: to === 0 ? now.defaultItemId : to } }
      },
      target,
    },
    tools,
  )
}
