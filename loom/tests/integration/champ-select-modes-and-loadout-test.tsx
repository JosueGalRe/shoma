import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test } from 'vitest'

import {
  companionInventoryDescriptor,
  companionPickerDescriptor,
  emoteButtonDescriptor,
  emoteCatalogDescriptor,
  gameflowSessionDescriptor,
} from '@/core/lcu/queries'

import {
  ARAM,
  ARENA,
  click,
  DRAFT,
  find,
  isDisabled,
  OTHER_MAP,
  pickButtons,
  pickEmote,
  pickLabel,
  readArt,
  readTabs,
  readText,
  settle,
  setupChampSelectCosmeticsHarness,
  SHEET,
  SPELLS,
} from '../helpers/champ-select-cosmetics-harness'

const h = setupChampSelectCosmeticsHarness()

function playIn(gameMode: string, id = ARAM) {
  return {
    content: { gameData: { gameId: 0, queue: { gameMode, id, mapId: 12 } }, map: { id: 12 }, phase: 'ChampSelect' },
    status: 200,
  }
}

async function pairSpells(first: string, second: string) {
  const selectedTiles = [...document.querySelectorAll<HTMLElement>('[role="group"] button[aria-pressed="true"]')]

  for (const tile of selectedTiles) {
    await click(tile.textContent ?? '')
  }

  await click(first)
  await click(second)
}

describe('the sections of each mode', () => {
  test('Mayhem never offers runes while the map is pending, including from Picks', async () => {
    const map = Promise.withResolvers<void>()
    const seen: string[] = []
    const observer = new MutationObserver(() => {
      if (readTabs().includes('Rune')) {
        seen.push('Rune')
      }
    })

    h.holds.set(`GET ${gameflowSessionDescriptor.path}`, map.promise)
    observer.observe(document.body, { childList: true, subtree: true })

    try {
      await h.open('finalization', 2400)
      expect(h.readSession()).toMatchObject({ queueId: 2400 })
      expect(seen).toEqual([])
      expect(readTabs()).toContain('Spell')

      const session = h.readSession()
      const team = Array.isArray(session.myTeam) ? session.myTeam : []

      await h.say(LcuPaths.champSelect.session, {
        ...session,
        myTeam: team.map((member) => {
          return member.cellId === session.localPlayerCellId ? { ...member, spell1Id: 7, spell2Id: 4 } : member
        }),
      })

      await click('Picks', '[role="tab"]')
      expect(pickButtons().map(pickLabel)).not.toContain('Rune')
      expect(isDisabled('Next')).toBe(true)
      await click('Spell 1')
      expect(find('Spell', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    } finally {
      observer.disconnect()
      h.holds.clear()
      map.resolve()
      await settle()
    }

    expect(readTabs()).not.toContain('Rune')
    expect(h.writes).toEqual([])
  })

  test("ARAM has companions where others have wards, and emotes, without asking for the store's catalog", async () => {
    await h.open('finalization', ARAM)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Tacticians', 'Emotes'])
    expect(h.reads.get(emoteCatalogDescriptor.path)).toBeUndefined()
  })

  test('Arena has emotes, and neither companions nor wards', async () => {
    await h.open('pick', ARENA)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Emotes'])
    expect(h.reads.get(companionInventoryDescriptor.path)).toBeUndefined()
  })

  test('the draft stays as it was, and asks for none of it', async () => {
    await h.open('pick', DRAFT)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Wards'])
    expect(find('Abilities')).toBeUndefined()
    expect(h.reads.get(emoteButtonDescriptor.path)).toBeUndefined()
    expect(h.reads.get(companionPickerDescriptor.path)).toBeUndefined()
  })

  test('what the client turned off is not there', async () => {
    h.replies.set(emoteButtonDescriptor.path, { content: false, status: 200 })
    h.replies.set(companionPickerDescriptor.path, { content: null, status: 404 })
    await h.open('finalization', ARAM)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune'])
  })
})

describe('the mode', () => {
  test('of a queue on a map of its own keeps the wards it had', async () => {
    await h.open('pick', OTHER_MAP)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Wards'])
  })

  test("is the game's own without the queues", async () => {
    h.replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    h.replies.set(gameflowSessionDescriptor.path, playIn('ARAM'))
    await h.open('finalization', ARAM)

    expect(readTabs()).toContain('Tacticians')
  })

  test("is not another queue's", async () => {
    h.replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    h.replies.set(gameflowSessionDescriptor.path, playIn('ARAM', 2400))
    await h.open('finalization', ARAM)

    expect(readTabs()).not.toContain('Tacticians')
  })

  test('saves nothing while the queues and the game say different ones', async () => {
    h.replies.set(gameflowSessionDescriptor.path, playIn('CHERRY'))
    await h.open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    await click('Sim Wolf')
    expect(isDisabled('Confirm')).toBe(true)
    expect(readText()).toContain('We could not tell which mode this is')

    await h.say(gameflowSessionDescriptor.path, playIn('ARAM').content)
    expect(isDisabled('Confirm')).toBe(false)
  })

  test("of the game against the queue's known one leaves tacticians out of Arena, and saves nothing", async () => {
    h.replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    h.replies.set(gameflowSessionDescriptor.path, playIn('ARAM', ARENA))
    await h.open('pick', ARENA)
    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Emotes'])

    await click('Champ 7')
    await click('Lock in')
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    expect(isDisabled('Confirm')).toBe(true)
    expect(readText()).toContain('We could not tell which mode this is')

    await h.say(gameflowSessionDescriptor.path, playIn('CHERRY', ARENA).content)
    expect(isDisabled('Confirm')).toBe(false)
  })

  test('that comes late takes away the spells picked for another', async () => {
    const both = ['CLASSIC', 'CHERRY']
    const spells = [
      { gameModes: ['CLASSIC'], id: 11, name: 'Smite' },
      { gameModes: ['CLASSIC'], id: 12, name: 'Teleport' },
      { gameModes: both, id: 4, name: 'Flash' },
      { gameModes: both, id: 7, name: 'Heal' },
    ]
    const send = async () => {
      await click('Confirm')

      return h.writes.splice(0)
    }

    h.replies.set(LcuPaths.assetServing.summonerSpells, { content: spells, status: 200 })
    h.replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    h.replies.set(gameflowSessionDescriptor.path, playIn('CLASSIC', OTHER_MAP))
    await h.open('finalization', OTHER_MAP)
    await click('Spell', '[role="tab"]')
    await pairSpells('Smite', 'Flash')
    expect(isDisabled('Confirm')).toBe(false)

    await h.say(gameflowSessionDescriptor.path, playIn('CHERRY', OTHER_MAP).content)
    expect(find('Smite')).toBeUndefined()
    expect(find('Flash')?.getAttribute('aria-pressed')).toBe('true')
    expect(readText()).toContain('1 out of 2')
    expect(isDisabled('Confirm')).toBe(true)

    // The one that stays with another of this mode, on its keys
    await click('Heal')
    expect(await send()).toMatchObject([{ body: { spell1Id: 7, spell2Id: 4 } }])
  })

  test('that comes late leaves the spells it has too', async () => {
    h.replies.set(LcuPaths.assetServing.summonerSpells, {
      content: [4, 7].map((id) => {
        return { gameModes: ['CLASSIC', 'CHERRY'], id, name: `Spell ${id}` }
      }),
      status: 200,
    })

    h.replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    h.replies.set(gameflowSessionDescriptor.path, playIn('CLASSIC', OTHER_MAP))
    await h.open('finalization', OTHER_MAP)
    await click('Spell', '[role="tab"]')

    for (const name of ['Spell 4', 'Spell 7']) {
      if (find(name)?.getAttribute('aria-pressed') !== 'true') {
        await click(name)
      }
    }

    await h.say(gameflowSessionDescriptor.path, playIn('CHERRY', OTHER_MAP).content)
    expect(isDisabled('Confirm')).toBe(false)
    await click('Confirm')
    expect(h.writes).toHaveLength(1)
  })
})

describe('without a say in the loadout', () => {
  const tacticians = 'Tacticians'
  const emotes = 'Emotes'

  function offered() {
    return readTabs().filter((tab) => {
      return tab === tacticians || tab === emotes
    })
  }

  test.each([[undefined], [false]])('who spectates has no editors, with isSpectating %s', async (isSpectating) => {
    h.world.jumpToChampSelect('finalization', ARAM)

    h.replies.set(LcuPaths.champSelect.session, {
      content: { ...h.readSession(), isSpectating, localPlayerCellId: -1 },
      status: 200,
    })

    await h.open('finalization', ARAM)

    expect(offered()).toEqual([])
  })

  test("nor has the player while ARAM's cards are picked, and has them after", async () => {
    h.world.jumpToChampSelect('finalization', ARAM)

    const session = h.readSession()
    const cards = { ...session, allowSubsetChampionPicks: true, timer: { ...Object(session.timer), phase: 'BAN_PICK' } }

    h.replies.set(LcuPaths.champSelect.session, { content: cards, status: 200 })
    await h.open('finalization', ARAM)
    expect(offered()).toEqual([])

    h.replies.clear()
    await h.say(LcuPaths.champSelect.session, session)
    expect(offered()).toEqual(['Tacticians', 'Emotes'])
  })
})

test.each([
  ['Arena', ARENA, ['Emotes']],
  ['ARAM', ARAM, ['Rune', 'Tactician: Sim Dragon', 'Emotes']],
  ['Draft', DRAFT, ['Rune', 'Ward skin']],
] as const)('%s keeps every pick read-only when the game starts', async (_mode, queue, extra) => {
  const labels = ['Champion', 'Cosmetics', 'Spell 1', 'Spell 2', ...extra]

  await h.open(queue === ARENA ? 'pick' : 'finalization', queue)
  await click('Picks', '[role="tab"]')
  expect(pickButtons().map(pickLabel)).toEqual(labels)

  expect(
    pickButtons().filter((button) => {
      return button.disabled
    }),
  ).toHaveLength(0)

  await click('Spell 1')
  expect(find('Spell', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')

  let save: HTMLElement | undefined

  if (queue === ARAM) {
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    await click('Confirm')
    save = find('Save', '[role="alertdialog"] button')
    expect(save).toBeDefined()
    expect(document.activeElement).toBe(find('Cancel', '[role="alertdialog"] button'))
  } else {
    await click('Picks', '[role="tab"]')
    find('Spell 2')?.focus()
    expect(document.activeElement).toBe(find('Spell 2'))
  }

  const session = h.readSession()

  await h.say(LcuPaths.champSelect.session, { ...session, timer: { ...Object(session.timer), phase: 'GAME_STARTING' } })
  await settle(300)
  expect(readTabs()).toEqual([])
  expect(find('Next')).toBeUndefined()
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()

  const picks = pickButtons()

  expect(picks.map(pickLabel)).toEqual(labels)

  save?.click()

  for (const button of picks) {
    button.click()
  }

  flush()

  await settle()
  expect(pickButtons()).toEqual(picks)
  expect(document.querySelector('[role="dialog"], [role="alertdialog"], [role="tab"]')).toBeNull()
  expect(h.writes).toEqual([])

  expect(
    picks
      .filter((button) => {
        return !button.matches(':disabled')
      })
      .map(pickLabel),
  ).toEqual([])

  expect(document.activeElement?.closest(':disabled, [hidden], [inert]')).toBeNull()
})

test.each(['Spell', 'Rune', 'Picks'])(
  'ARAM cards close loadout access from %s and leave the chosen spells alone',
  async (tab) => {
    h.replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
    await h.open('finalization', ARAM)

    const session = h.readSession()
    const team = Array.isArray(session.myTeam) ? session.myTeam : []
    const locked = {
      ...session,
      allowSubsetChampionPicks: true,
      myTeam: team.map((member) => {
        return member.cellId === session.localPlayerCellId ? { ...member, spell1Id: 7, spell2Id: 4 } : member
      }),
    }
    const cards = { ...locked, timer: { ...Object(session.timer), phase: 'BAN_PICK' } }

    await h.say(LcuPaths.champSelect.session, locked)
    await click('Picks', '[role="tab"]')

    const first = readArt(find('Spell 1')).src
    const second = readArt(find('Spell 2')).src

    expect(first).not.toBe(second)
    await click(tab, '[role="tab"]')
    expect(find(tab, '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    await h.say(LcuPaths.champSelect.session, cards)
    expect(readTabs()).toEqual(['Champion', 'Picks'])
    expect(find('Picks', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    expect(pickButtons().map(pickLabel)).toEqual(['Champion', 'Cosmetics'])
    expect(isDisabled('Next')).toBe(true)
    expect(find('Confirm')).toBeUndefined()
    expect(find('Flash')).toBeUndefined()
    expect(readText()).not.toContain('Select runes')
    expect(readText()).not.toContain('Select spells')
    expect(document.activeElement?.closest(':disabled, [hidden], [inert]')).toBeNull()
    await click('Abilities')
    expect(document.querySelector(SHEET)).not.toBeNull()
    await click('Close', `${SHEET} button`)
    await settle(400)
    await h.say(LcuPaths.champSelect.session, locked)
    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Tacticians', 'Emotes'])
    expect(find('Picks', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    expect(readArt(find('Spell 1')).src).toBe(first)
    expect(readArt(find('Spell 2')).src).toBe(second)
    await click('Rune', 'button:not([role="tab"])')
    expect(find('Rune', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    await click('Spell', '[role="tab"]')
    expect(find('Flash')?.getAttribute('aria-pressed')).toBe('true')
    expect(find('Heal')?.getAttribute('aria-pressed')).toBe('true')
    expect(h.writes).toEqual([])
  },
)

test('ordinary BAN_PICK without cards keeps spell, rune and ward shortcuts', async () => {
  await h.open('pick', DRAFT)
  expect(h.readSession()).toMatchObject({ allowSubsetChampionPicks: false, timer: { phase: 'BAN_PICK' } })
  expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Wards'])
  await click('Picks', '[role="tab"]')
  expect(isDisabled('Spell 1')).toBe(false)
  expect(isDisabled('Spell 2')).toBe(false)
  expect(isDisabled('Ward skin')).toBe(false)
  await click('Rune', 'button:not([role="tab"])')
  expect(find('Rune', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
  expect(h.writes).toEqual([])
})
