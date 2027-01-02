import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test } from 'vitest'

import {
  ARAM,
  ARENA,
  click,
  find,
  isDisabled,
  pickEmote,
  RADIO,
  readText,
  SAVE,
  settle,
  setupChampSelectCosmeticsHarness,
  SHEET,
  SPELLS,
} from '../helpers/champ-select-cosmetics-harness'

const h = setupChampSelectCosmeticsHarness()

describe('abilities', () => {
  test("show each one's from Picks, and write nothing", async () => {
    await h.open('finalization', ARAM)
    await click('Picks', '[role="tab"]')
    await click('Abilities')

    const keys = [...document.querySelectorAll('[role="dialog"] button[aria-pressed]')].map((tile) => {
      return tile.getAttribute('aria-label')?.split(':')[0]
    })

    expect(keys).toEqual(['Passive', 'Q', 'W', 'E', 'R'])

    const spell = [...document.querySelectorAll('[role="dialog"] button')].find((tile) => {
      return tile.getAttribute('aria-label')?.startsWith('E: ')
    })

    await click(spell?.getAttribute('aria-label') ?? '', '[role="dialog"] button')
    expect(document.querySelector('[role="dialog"] h3')?.textContent).toMatch(/ E$/)
    expect(find('Save', '[role="dialog"] button')).toBeUndefined()
    expect(h.writes).toEqual([])
  })

  test('of a champion to pick in Arena neither hover, pick nor ban it again', async () => {
    await h.open('pick', ARENA)
    expect(isDisabled('Abilities')).toBe(true)

    await click('Champ 7')

    // The tap is what hovers it
    const hovers = h.writes.length

    expect(hovers).toBe(1)
    await click('Abilities')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Champ 7')
    await click('Close', '[role="dialog"] button')
    expect(h.writes).toHaveLength(hovers)
  })

  test('of a champion to ban write nothing, and leave the ban to its button', async () => {
    h.world.jumpToChampSelect('pick', ARENA)

    const { content } = h.world.request('GET', LcuPaths.champSelect.session)
    const session = Object(content)
    const { localPlayerCellId } = session

    // The simulator's Arena has no bans
    h.replies.set(LcuPaths.champSelect.session, {
      content: {
        ...session,
        actions: [
          [
            {
              actorCellId: localPlayerCellId,
              championId: 7,
              completed: false,
              id: 1,
              isAllyAction: true,
              isInProgress: true,
              type: 'ban',
            },
          ],
        ],
      },
      status: 200,
    })

    await h.open('pick', ARENA)
    expect(readText()).toMatch(/ban/i)
    await click('Abilities')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Champ 7')
    await click('Close', '[role="dialog"] button')
    await settle(400)
    expect(h.writes).toEqual([])

    await click('Confirm')

    expect(
      h.writes.map(({ path }) => {
        return path
      }),
    ).toEqual([expect.stringContaining('/session/actions/1')])
  })

  test('of any champion can be looked at with nothing to ban yet, and choose nothing', async () => {
    h.world.jumpToChampSelect('pick', ARENA)

    const session = h.readSession()
    const action = { completed: false, id: 1, isAllyAction: true, isInProgress: true, type: 'ban' }

    h.replies.set(LcuPaths.champSelect.session, {
      content: { ...session, actions: [[{ ...action, actorCellId: session.localPlayerCellId, championId: 0 }]] },
      status: 200,
    })

    await h.open('pick', ARENA)
    expect(isDisabled('Abilities')).toBe(true)

    const info = find('Abilities of Champ 7')

    expect(info?.closest('[aria-pressed]')).toBeNull()
    info?.focus()
    await click('Abilities of Champ 7')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Champ 7')
    await click('Close', '[role="dialog"] button')
    await settle(400)
    expect(document.activeElement).toBe(info)
    expect(h.writes).toEqual([])
    expect(find('Champ 7')?.getAttribute('aria-pressed')).toBe('false')
    expect(isDisabled('Confirm')).toBe(true)

    // The tile itself still chooses, and CONFIRM bans
    await click('Champ 9')
    expect(h.writes).toHaveLength(1)
    expect(h.writes[0]?.body).toMatchObject({ championId: 9, completed: false })
    await click('Confirm')
    expect(h.writes[1]?.body).toMatchObject({ championId: 9, completed: true })
  })

  test('of a champion that cannot be picked can be looked at too', async () => {
    h.replies.set(LcuPaths.champSelect.pickableChampionIds, { content: [9, 10], status: 200 })
    h.world.jumpToChampSelect('pick', ARENA)

    const session = h.readSession()
    const action = { completed: false, id: 1, isAllyAction: true, isInProgress: true, type: 'ban' }

    h.replies.set(LcuPaths.champSelect.bannableChampionIds, { content: [9, 10], status: 200 })

    h.replies.set(LcuPaths.champSelect.session, {
      content: { ...session, actions: [[{ ...action, actorCellId: session.localPlayerCellId, championId: 0 }]] },
      status: 200,
    })

    await h.open('pick', ARENA)
    expect(isDisabled('Champ 7')).toBe(true)
    await click('Abilities of Champ 7')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Champ 7')
    expect(h.writes).toEqual([])
  })

  test('that do not load can be asked for again', async () => {
    await h.open('pick', ARENA)
    await click('Champ 7')
    h.replies.set('/lol-game-data/assets/v1/champions/7.json', { content: { id: 8 }, status: 200 })
    await click('Abilities')
    expect(readText()).toContain('The abilities could not be loaded.')

    h.replies.clear()
    await click('Retry')
    expect(readText()).not.toContain('The abilities could not be loaded.')
  })
})

test('an ability is named under its art and in its text, not over it too', async () => {
  await h.open('finalization', ARAM)
  await click('Picks', '[role="tab"]')
  await click('Abilities')

  const tiles = [...document.querySelectorAll(`${SHEET} [role="group"] button`)]

  expect(tiles).toHaveLength(5)

  for (const tile of tiles) {
    expect(tile.getAttribute('aria-label')).toMatch(/^(?<ability>Passive|[QWER]): ./)
    expect(tile.textContent).toBe('')
  }

  expect(tiles[0]?.getAttribute('aria-pressed')).toBe('true')
})

describe('the focus', () => {
  const focus = {
    // As the others, which focus the button first
    press: async (name: string, selector?: string): Promise<void> => {
      find(name, selector)?.focus()
      await click(name, selector)
    },

    readFocus: (): string | null | undefined => {
      const focused = document.activeElement

      return focused === document.body ? null : (focused?.getAttribute('aria-label') ?? focused?.textContent)
    },

    // As Safari, which focuses nothing by a tap
    tap: async (name: string, selector?: string): Promise<void> => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur()
      }

      flush()
      await click(name, selector)
    },
  }
  const { press, readFocus, tap } = focus
  const ways = [
    ['tapped in Safari', tap],
    ['tapped elsewhere', press],
  ] as const

  describe.each(ways)('%s', (_way, touch) => {
    test.each(['Flash', 'Heal'])('goes back to the Info of %s without selecting it', async (name) => {
      h.replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
      await h.open('finalization', ARAM)
      await click('Spell', '[role="tab"]')

      const info = find(`About ${name}`)
      const pressed = find(name)?.getAttribute('aria-pressed')

      await touch(`About ${name}`)
      await touch('Back', `${SHEET} button`)
      await settle(400)
      expect(document.activeElement).toBe(info)
      expect(find(name)?.getAttribute('aria-pressed')).toBe(pressed)
      expect(h.writes).toEqual([])
    })

    test.each([
      ['Emotes', 'Emotes'],
      ['Tactician', 'Tacticians'],
    ])('goes from %s in Picks to its tab', async (button, tab) => {
      await h.open('finalization', ARAM)
      await click('Picks', '[role="tab"]')

      const pick = [...document.querySelectorAll<HTMLElement>('button:not([role="tab"])')].find((each) => {
        return each.getAttribute('aria-label')?.startsWith(button)
      })

      await touch(pick?.getAttribute('aria-label') ?? '', 'button:not([role="tab"])')

      expect(document.activeElement).toBe(find(tab, '[role="tab"]'))
      expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
    })

    test.each([
      ['Left', 'Sim Emote 05'],
      ['Center', 'Sim Emote 05'],
    ])('goes back to %s, whatever it had', async (slot, emote) => {
      await h.open('finalization', ARAM)
      await click('Emotes', '[role="tab"]')

      const button = [...document.querySelectorAll<HTMLElement>('button')].find((each) => {
        return each.getAttribute('aria-label')?.startsWith(`${slot}: `)
      })
      const before = button?.getAttribute('aria-label') ?? ''

      await touch(before)
      await touch(emote, `${SHEET} button`)
      await touch('Confirm', `${SHEET} button`)
      await settle(400)
      expect(readFocus()).toBe(`${slot}: ${emote}`)
      expect(document.activeElement).toBe(button)

      // And emptied again
      await touch(`${slot}: ${emote}`)
      await touch('None', `${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)
      await touch('Confirm', `${SHEET} button`)
      await settle(400)
      expect(document.activeElement).toBe(button)
      expect(readFocus()).toBe(`${slot}: None`)
    })

    test("goes back to a reaction's button", async () => {
      await h.open('pick', ARENA)
      await click('Emotes', '[role="tab"]')
      await click('Reactions', '[role="tab"]')

      const buttons = [...document.querySelectorAll<HTMLElement>('[role="group"] button')]

      expect(buttons).toHaveLength(4)

      for (const button of buttons) {
        await touch(button.getAttribute('aria-label') ?? '')
        await touch('Sim Emote 05', `${SHEET} button`)
        await touch('Confirm', `${SHEET} button`)
        await settle(400)
        expect(document.activeElement).toBe(button)
      }
    })

    test("goes back to a tactician's info, whose level changed", async () => {
      await h.open('finalization', ARAM)
      await click('Tacticians', '[role="tab"]')

      const info = document.querySelector<HTMLElement>('[role="group"] button[aria-label^="About "]')

      await touch(info?.getAttribute('aria-label') ?? '')

      const level = document.querySelector<HTMLElement>(`${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)

      level?.click()
      flush()

      await touch('Back', `${SHEET} button`)
      await settle(400)
      expect(info).not.toBeNull()
      expect(document.activeElement).toBe(info)
    })

    test.each([
      [
        'Emotes',
        async () => {
          await pickEmote('Left', 'Sim Emote 05')
        },
        async () => {
          await pickEmote('Left', 'Sim Emote 06')
        },
      ],
      [
        'Tacticians',
        async () => {
          await click('Sim Wolf')
        },
        async () => {
          await click('None', RADIO)
        },
      ],
    ])('goes back to CONFIRM if not saved, and to %s once saved or discarded', async (tab, pick, pickAnother) => {
      await h.open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      await touch('Confirm')
      await touch('Cancel', '[role="alertdialog"] button')
      await settle(300)
      expect(readFocus()).toBe('Confirm')

      await touch('Confirm')
      await touch('Save', '[role="alertdialog"] button')
      await settle(500)
      expect(h.writes).toHaveLength(1)
      expect(document.activeElement).toBe(find(tab, '[role="tab"]'))

      await pickAnother()
      await touch('Cancel')
      expect(document.activeElement).toBe(find(tab, '[role="tab"]'))
    })
  })

  test('stays where the player took it, as what they picked is being saved', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()

    await h.open('finalization', ARAM)
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    h.holds.set(SAVE, promise)
    await press('Confirm')
    await press('Save', '[role="alertdialog"] button')
    await settle(300)
    find('Show teams')?.focus()
    expect(readFocus()).toBe('Show teams')
    resolve()
    await settle(500)
    expect(h.writes).toHaveLength(1)
    expect(readFocus()).toBe('Show teams')
  })

  test('is not taken from what opens over the rest as the dialog leaves', async () => {
    const over = document.createElement('button')

    await h.open('finalization', ARAM)
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    await press('Confirm')
    document.body.append(over)
    over.focus()
    flush()

    // The PC starts the game under it
    const session = h.readSession()

    h.replies.set(LcuPaths.champSelect.session, {
      content: { ...session, timer: { ...Object(session.timer), phase: 'GAME_STARTING' } },
      status: 200,
    })

    await h.say(LcuPaths.champSelect.session, h.replies.get(LcuPaths.champSelect.session)?.content)
    await settle(300)
    expect(find('Save', '[role="alertdialog"] button')).toBeUndefined()
    expect(document.activeElement).toBe(over)
  })

  test('leaves no active emote shortcut or hidden confirmation when the game starts', async () => {
    await h.open('finalization', ARAM)
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    await press('Confirm')
    expect(readFocus()).toBe('Cancel')

    const session = h.readSession()

    await h.say(LcuPaths.champSelect.session, { ...session, timer: { ...Object(session.timer), phase: 'GAME_STARTING' } })
    await settle(300)
    expect(document.activeElement?.closest('[role="alertdialog"], [hidden], [inert]')).toBeNull()
    expect(isDisabled('Emotes')).toBe(true)

    find('Emotes')?.click()
    flush()

    expect(find('Left: Sim Emote 05')).toBeUndefined()
    expect(h.writes).toEqual([])
  })
})
