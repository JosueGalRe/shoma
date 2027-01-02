import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test } from 'vitest'

import {
  COMPANION_SELECTION_PATH,
  companionInventoryDescriptor,
  disabledCompanionsDescriptor,
  emoteCatalogDescriptor,
} from '@/core/lcu/queries'

import {
  ARAM,
  ARENA,
  click,
  find,
  isDisabled,
  loseConnection,
  pickEmote,
  RADIO,
  readArt,
  readText,
  SAVE,
  settle,
  setupChampSelectCosmeticsHarness,
  SHEET,
  TAKE,
} from '../helpers/champ-select-cosmetics-harness'

const h = setupChampSelectCosmeticsHarness()

describe('emotes', () => {
  const tabName = 'Emotes'

  async function openEmotes(queueId = ARAM): Promise<void> {
    await h.open('finalization', queueId)
    await click(tabName, '[role="tab"]')
  }

  test('are a draft until confirmed, saying what changes in the account', async () => {
    await openEmotes()
    expect(readText()).toContain('4 out of 9')
    expect(isDisabled('Confirm')).toBe(true)

    await pickEmote('Left', 'Sim Emote 05')
    expect(readText()).toContain('5 out of 9')
    expect(h.writes).toEqual([])

    await click('Confirm')
    expect(readText()).toContain('Left: None → Sim Emote 05')
    expect(readText()).toContain('affect your other games')
    expect(h.writes).toEqual([])

    await click('Save', '[role="alertdialog"] button')
    await settle(500)

    expect(
      h.writes.map(({ path }) => {
        return path
      }),
    ).toEqual([SAVE])

    expect(h.readSlot('EMOTES_WHEEL_LEFT')).toBe(9005)
    // One that isn't in the catalog stays, and so does the repeated one
    expect(h.readSlot('EMOTES_WHEEL_UPPER')).toBe(8999)
    expect(h.readSlot('EMOTES_WHEEL_RIGHT')).toBe(9003)
    expect(readText()).toContain('Emotes saved')
    expect(isDisabled('Confirm')).toBe(true)
  })

  test('cancelled write nothing, before or in the dialog', async () => {
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    await click('Confirm')
    await click('Cancel', '[role="alertdialog"] button')
    await settle(400)
    expect(readText()).toContain('5 out of 9')
    await click('Cancel')
    expect(readText()).toContain('4 out of 9')
    expect(h.writes).toEqual([])
  })

  test('keep their draft through the other sections', async () => {
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    await click('Picks', '[role="tab"]')
    await click('Emotes', '[role="tab"]')

    expect(find('Left: Sim Emote 05')).toBeDefined()
  })

  test('are not offered when only the store has them', async () => {
    await openEmotes()
    await click('Left: None')

    expect(find('Sim Emote 22')).toBeDefined()
    expect(find('Sim Emote 23')).toBeUndefined()
  })

  test('go out once for two taps', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()

    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    await click('Confirm')
    h.holds.set(SAVE, promise)

    const save = find('Save', '[role="alertdialog"] button')

    save?.click()
    save?.click()
    flush()

    await settle()
    expect(isDisabled('Confirm')).toBe(true)
    expect(isDisabled('Cancel')).toBe(true)
    resolve()
    await settle(500)
    expect(h.writes).toHaveLength(1)
  })

  test('stay as picked when the client does not take them, and can be sent again', async () => {
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    h.replies.set(SAVE, { content: null, status: 500 })
    await click('Confirm')
    await click('Save', '[role="alertdialog"] button')
    await settle(1200)
    expect(readText()).toContain('The client did not take the change.')
    expect(find('Left: Sim Emote 05')).toBeDefined()

    h.replies.clear()
    await click('Confirm')
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(h.readSlot('EMOTES_WHEEL_LEFT')).toBe(9005)
  })

  test('changed on the PC meanwhile are asked about again', async () => {
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    await click('Confirm')

    h.world.request('PATCH', LcuPaths.loadouts.loadout('sim-loadout'), { loadout: { EMOTES_WHEEL_LEFT: { itemId: 9010 } } })
    flush()

    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(h.writes).toEqual([])
    expect(readText()).toContain('This was changed on your PC.')

    await click('Confirm')
    expect(readText()).toContain('Left: Sim Emote 10 → Sim Emote 05')
  })

  describe('with an old answer after what the PC changed', () => {
    const ACCOUNT = LcuPaths.loadouts.account
    const dialogButton = '[role="alertdialog"] button'

    async function changeOnPc(slot: string): Promise<void> {
      h.freeze(ACCOUNT)
      h.world.request('PATCH', LcuPaths.loadouts.loadout('sim-loadout'), { loadout: { [slot]: { itemId: 9010 } } })
      flush()
    }

    async function save(): Promise<void> {
      await click('Save', dialogButton)
      await settle(500)
    }

    test.each([
      ['another slot', 'EMOTES_ACE', false],
      ['the same slot', 'EMOTES_WHEEL_LEFT', false],
      ['another slot, and a reconnection', 'EMOTES_ACE', true],
    ])('nothing is sent over %s', async (_name, slot, isReconnected) => {
      await openEmotes()
      await pickEmote('Left', 'Sim Emote 05')
      await click('Confirm')
      await changeOnPc(slot)

      if (isReconnected) {
        await loseConnection()
        await h.reconnect()
        await click('Confirm')
      }

      expect(h.writes).toEqual([])
      await save()
      expect(h.writes).toEqual([])
      expect(readText()).toContain('This was changed on your PC.')
      expect(h.readSlot(slot)).toBe(9010)

      // Nothing goes on its own once the client answers well
      h.replies.clear()
      await loseConnection()
      await h.reconnect()
      await settle(500)
      expect(h.writes).toEqual([])
      expect(find('Left: Sim Emote 05')).toBeDefined()

      await click('Confirm')
      await save()

      expect(h.writes).toMatchObject([{ path: SAVE }])
      expect(h.readSlot('EMOTES_WHEEL_LEFT')).toBe(9005)

      if (slot === 'EMOTES_ACE') {
        expect(h.readSlot('EMOTES_ACE')).toBe(9010)
      }
    })

    test("nothing is sent over a place that isn't on screen by insisting after a reconnection", async () => {
      await openEmotes()
      await pickEmote('Left', 'Sim Emote 05')
      await click('Confirm')
      await changeOnPc('EMOTES_ACE')
      await loseConnection()
      await h.reconnect()
      await click('Confirm')
      await save()
      expect(h.writes).toEqual([])
      expect(readText()).toContain('This was changed on your PC.')

      for (let attempt = 1; attempt <= 2; attempt += 1) {
        // From another section and with the dialog left too
        await click('Picks', '[role="tab"]')
        await click('Emotes', '[role="tab"]')
        await click('Confirm')
        await click('Cancel', '[role="alertdialog"] button')
        expect(document.querySelector('[role="alertdialog"]:not([data-closed])')).toBeNull()
        expect(h.writes).toEqual([])
        await click('Confirm')
        await save()
        expect(h.writes).toEqual([])
        expect(readText()).toContain('This was changed on your PC.')
      }

      h.replies.clear()
      await click('Confirm')
      expect(h.writes).toEqual([])
      await save()
      expect(h.writes).toMatchObject([{ path: SAVE }])
      expect(h.readSlot('EMOTES_ACE')).toBe(9010)
      expect(h.readSlot('EMOTES_WHEEL_LEFT')).toBe(9005)
    })

    test('nothing is sent either from another section, nor when asked again', async () => {
      await openEmotes()
      await pickEmote('Left', 'Sim Emote 05')
      await click('Picks', '[role="tab"]')
      await changeOnPc('EMOTES_ACE')
      await click('Emotes', '[role="tab"]')

      for (let attempt = 1; attempt <= 2; attempt += 1) {
        await click('Confirm')
        await save()
        expect(h.writes).toEqual([])
        expect(readText()).toContain('This was changed on your PC.')
      }
    })

    test('nothing is sent of an emote the account lost', async () => {
      await openEmotes()
      await pickEmote('Left', 'Sim Emote 05')
      await click('Confirm')

      const { content } = h.world.request('GET', emoteCatalogDescriptor.path)

      await h.say(
        emoteCatalogDescriptor.path,
        (Array.isArray(content) ? content : []).filter(({ itemId }) => {
          return itemId !== 9005
        }),
      )

      await save()
      expect(h.writes).toEqual([])
      expect(readText()).toContain('Something you picked is no longer available.')
    })
  })

  test('that did not come whole cannot be changed', async () => {
    h.replies.set(LcuPaths.loadouts.account, {
      content: [{ id: 'sim-loadout', loadout: { EMOTES_ACE: { itemId: 1 } } }],
      status: 200,
    })

    await openEmotes()
    expect(readText()).toContain('they cannot be changed safely')
    expect(isDisabled('Confirm')).toBe(true)

    h.replies.clear()
    await click('Retry')
    expect(readText()).toContain('4 out of 9')
  })

  test('wait to know whose account it is, then can be saved', async () => {
    h.replies.set(LcuPaths.summoner.currentSummoner, { content: null, status: 500 })
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    expect(isDisabled('Confirm')).toBe(true)
    expect(readText()).toContain('Checking whose account this is...')

    h.replies.clear()
    await settle(3300)
    expect(isDisabled('Confirm')).toBe(false)
  })

  test("wait for the player's pick in Arena, where they have reactions too", async () => {
    await h.open('pick', ARENA)
    await click('Emotes', '[role="tab"]')
    await click('Reactions', '[role="tab"]')

    expect(
      [...document.querySelectorAll('[role="group"] button[aria-label*=": "]')].map((slot) => {
        return slot.getAttribute('aria-label')
      }),
    ).toEqual(['Start: Sim Emote 01', 'First blood: None', 'Ace: None', 'Victory: Sim Emote 02'])

    await pickEmote('Ace', 'Sim Emote 05')
    expect(isDisabled('Confirm')).toBe(true)
    expect(readText()).toContain('once your champion is locked in')

    await click('Champion', '[role="tab"]')
    await click('Champ 7')
    await click('Lock in')
    await click('Emotes', '[role="tab"]')
    await click('Confirm')
    expect(readText()).toContain('Ace: None → Sim Emote 05')
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(h.readSlot('EMOTES_ACE')).toBe(9005)
    expect(h.readSlot('EMOTES_VICTORY')).toBe(9002)
  })
})

test('an emote without art shows its name in the catalog', async () => {
  const name = 'Fern – Extraordinarily Long Celebration Without Artwork'
  const { content, status } = h.world.request('GET', emoteCatalogDescriptor.path)
  const list = Array.isArray(content) ? content : []

  h.replies.set(emoteCatalogDescriptor.path, {
    content: list.map((emote) => {
      if (emote.name === 'Sim Emote 07') {
        return { ...emote, imagePath: '', name }
      }

      return emote.name === 'Sim Emote 05' ? { ...emote, imagePath: '' } : emote
    }),
    status,
  })

  await h.open('finalization', ARAM)
  await click('Emotes', '[role="tab"]')

  const [slot] = document.querySelectorAll<HTMLElement>('[role="group"] button')

  await click(slot?.getAttribute('aria-label') ?? '')
  expect(find(name, `${SHEET} button`)?.getAttribute('aria-label')).toBe(name)
  expect(find(name, `${SHEET} button`)?.textContent).toBe(name)
  expect(find('Sim Emote 05', `${SHEET} button`)?.querySelector('img')).toBeNull()
  expect(find('Sim Emote 06', `${SHEET} button`)?.querySelector('img')).not.toBeNull()
})

test('a failed emote image shows one name like missing art and recovers on a new URL', async () => {
  const { path, queryKey } = emoteCatalogDescriptor
  const { content, status } = h.world.request('GET', path)
  const list = Array.isArray(content) ? content : []

  function catalog(imagePath: string) {
    return list.map((emote) => {
      if (emote.name === 'Sim Emote 05') {
        return { ...emote, imagePath, name: 'Cloud' }
      }

      return emote.name === 'Sim Emote 06' ? { ...emote, imagePath: '', name: 'Elm' } : emote
    })
  }

  h.replies.set(path, { content: catalog('/cloud.png'), status })
  await h.open('finalization', ARAM)
  await click('Emotes', '[role="tab"]')
  await click('Left: None')

  const cloud = find('Cloud', `${SHEET} button`)
  const elm = find('Elm', `${SHEET} button`)
  const first = readArt(cloud)

  expect(elm?.getAttribute('aria-label')).toBe('Elm')
  expect(cloud?.getAttribute('aria-pressed')).toBe('false')
  expect(cloud?.getAttribute('aria-label')).toBeNull()
  expect(cloud?.lastElementChild?.className).not.toBe(elm?.lastElementChild?.className)

  cloud?.focus()
  first.dispatchEvent(new Event('error'))
  flush()

  expect(document.activeElement).toBe(cloud)
  expect(cloud?.getAttribute('aria-label')).toBe('Cloud')
  expect(cloud?.textContent).toBe('Cloud')
  expect(cloud?.querySelector('img')).toBeNull()
  expect(cloud?.lastElementChild?.className).toBe(elm?.lastElementChild?.className)
  await click('Cloud', `${SHEET} button`)
  expect(cloud?.getAttribute('aria-pressed')).toBe('true')
  expect(cloud?.textContent).toBe('Cloud')
  h.replies.set(path, { content: catalog('/sun.png'), status })
  await h.queryClient.invalidateQueries({ queryKey })
  flush()

  await settle()

  const next = readArt(cloud)
  const pending = next.className

  expect(next.src).toContain('sun.png')
  expect(cloud?.getAttribute('aria-label')).toBeNull()
  expect(cloud?.lastElementChild?.className).not.toBe(elm?.lastElementChild?.className)
  first.dispatchEvent(new Event('error'))
  next.dispatchEvent(new Event('load'))
  flush()

  expect(readArt(cloud)).toBe(next)
  expect(next.className).not.toBe(pending)
  expect(cloud?.textContent).toBe('Cloud')
  expect(h.writes).toEqual([])
})

test.each(['wheel', 'reaction', 'Picks'])('a failed emote image keeps the %s button named and marked', async (place) => {
  await h.open('pick', ARENA)
  await click('Emotes', '[role="tab"]')

  let label = 'Right: Sim Emote 03'

  if (place === 'reaction') {
    await click('Reactions', '[role="tab"]')
    label = 'Start: Sim Emote 01'
  }

  if (place === 'Picks') {
    await click('Picks', '[role="tab"]')
    label = 'Emotes'
  }

  const button = find(label, 'button:not([role="tab"])')
  const image = readArt(button)

  expect(button?.querySelector('svg')).toBeNull()
  image.dispatchEvent(new Event('error'))
  flush()

  expect(find(label, 'button:not([role="tab"])')).toBe(button)
  expect(button?.querySelector('img')).toBeNull()
  expect(button?.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
  expect(button?.textContent).toBe('')

  if (place === 'wheel') {
    expect(readArt(find('Center: Sim Emote 03')).src).toBe(image.src)
    await pickEmote('Right', 'Sim Emote 05')
    expect(find('Right: Sim Emote 05')).toBe(button)
    expect(readArt(button).src).not.toBe(image.src)
    expect(button?.querySelector('svg')).toBeNull()
  }

  expect(h.writes).toEqual([])
})

describe('companions', () => {
  const tabName = 'Tacticians'

  async function openCompanions(): Promise<void> {
    await h.open('finalization', ARAM)
    await click(tabName, '[role="tab"]')
  }

  test("are the player's own, but those the queue leaves out", async () => {
    await openCompanions()

    expect(find('Sim Dragon')?.getAttribute('aria-pressed')).toBe('true')
    expect(isDisabled('Sim Wolf')).toBe(false)
    expect(isDisabled('Sim Bear')).toBe(true)
    expect(find('Sim Fox')).toBeUndefined()
    expect(find('Sim Sprite')).toBeUndefined()
  })

  test('are taken once confirmed, and left for none', async () => {
    await openCompanions()
    await click('Sim Wolf')
    await click('Confirm')
    expect(readText()).toContain('Tactician: Sim Dragon, level 2 → Sim Wolf, level 1')
    expect(h.writes).toEqual([])
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(h.writes).toEqual([{ body: 121, path: TAKE }])

    await click('None', RADIO)
    await click('Confirm')
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(h.writes[1]).toEqual({ body: undefined, path: `DELETE ${COMPANION_SELECTION_PATH}` })
  })

  test('have the levels the player owns in their info', async () => {
    await openCompanions()
    await click('About Sim Dragon')
    expect(find('Level 3', `${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)).toBeUndefined()
    await click('Level 1', `${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)
    await click('Back', '[role="dialog"] button')
    await settle(400)
    await click('Confirm')

    expect(readText()).toContain('Sim Dragon, level 2 → Sim Dragon, level 1')
  })

  test("are not taken once the PC says the level is not the player's, whatever an old answer says", async () => {
    await openCompanions()
    await click('Sim Wolf')
    await click('Confirm')

    const { path } = companionInventoryDescriptor
    const { content } = h.world.request('GET', path)

    h.freeze(path)

    await h.say(
      path,
      JSON.parse(
        JSON.stringify(content, (_key, value) => {
          return value?.itemId === 121 ? { ...value, owned: false } : value
        }),
      ),
    )

    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(h.writes).toEqual([])
    expect(readText()).toContain('This was changed on your PC.')
  })

  test('are not left when the queue leaves none out too', async () => {
    h.replies.set(disabledCompanionsDescriptor.path, { content: { [ARAM]: { contentIds: ['NONE_OPTION'] } }, status: 200 })
    await openCompanions()

    expect(isDisabled('None', RADIO)).toBe(true)
    expect(isDisabled('Sim Wolf')).toBe(false)
  })

  test('are not left without knowing what the queue leaves out, until it can be read', async () => {
    h.replies.set(disabledCompanionsDescriptor.path, { content: null, status: 500 })
    await openCompanions()
    await click('None', RADIO)
    expect(find('Confirm')).toBeUndefined()
    expect(readText()).toContain('We could not check which tacticians this queue allows.')

    h.replies.clear()
    await click('Retry')
    await click('Confirm')
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(h.writes).toEqual([{ body: undefined, path: `DELETE ${COMPANION_SELECTION_PATH}` }])
  })

  test('cannot be taken without knowing what the queue leaves out', async () => {
    h.replies.set(disabledCompanionsDescriptor.path, { content: null, status: 500 })
    await openCompanions()
    await click('Sim Wolf')
    expect(readText()).toContain('We could not check which tacticians this queue allows.')
    expect(find('Confirm')).toBeUndefined()

    h.replies.clear()
    await click('Retry')
    expect(isDisabled('Confirm')).toBe(false)
    expect(h.writes).toEqual([])
  })
})
