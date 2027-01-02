import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { onlineManager } from '@tanstack/solid-query'
import { describe, expect, test, vi } from 'vitest'

import { ChampionGrid } from '@/features/champ-select/components/champion-grid'
import { i18n } from '@/i18n'
import { QuickPlayScreen } from '@/screens/quick-play/quick-play-screen'

import {
  changeFromPc,
  click,
  clickInSheet,
  createDraftLobby,
  createSwiftLobby,
  emit,
  findButton,
  getActiveTransport,
  hold,
  holdNextRead,
  HOW,
  lobbyHarness,
  openPositionPicker,
  openScreen,
  pressOption,
  queryRadios,
  readAlerts,
  readCalls,
  readChampionTiles,
  readRadioLabel,
  readScreen,
  readSearchField,
  readSearchSuggestions,
  readSheetSearchField,
  render,
  settle,
  setupLobbyHarness,
  setWindowHeight,
  typeIntoField,
} from '../helpers/lobby-harness'
import { testPicker } from '../helpers/lobby-picker-suite'

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return getActiveTransport()
      }
    },
  }
})

setupLobbyHarness()

describe('the champion grid', () => {
  const CHAMPIONS = ['Ahri', 'Vi', 'Viktor', 'Zed'].map((name, index) => {
    return { id: index + 1, name }
  })

  function Swift() {
    return <ChampionGrid isLoaded suggests options={CHAMPIONS} value={0} onPick={() => {}} />
  }

  function Draft() {
    return <ChampionGrid isLoaded options={CHAMPIONS} value={0} onPick={() => {}} />
  }

  test.each(['en', 'es'])(
    'in Swift Play filters as it is typed, and its sheet suggests over the same search (%s)',
    async (language) => {
      await i18n.changeLanguage(language)
      await render(Swift)
      // Short for a small phone, but not its name
      expect(readSearchField()?.placeholder).toBe(i18n.t('lobby.quickPlay.searchSheet'))
      expect(readSearchField()?.getAttribute('aria-label')).toBe(i18n.t('lobby.quickPlay.search'))
      await typeIntoField(readSearchField(), 'vi')
      expect(readChampionTiles()).toEqual(['Vi', 'Viktor'])

      const opener = findButton(i18n.t('lobby.quickPlay.searchSuggestions'))

      opener?.focus()
      await click(i18n.t('lobby.quickPlay.searchSuggestions'))
      expect(readSheetSearchField()?.value).toBe('vi')
      expect(readSearchSuggestions()).toEqual(['Vi', 'Viktor'])

      // The grid waits for SEARCH
      await typeIntoField(readSheetSearchField(), 'z')
      expect(readSearchSuggestions()).toEqual(['Zed'])
      expect(readChampionTiles()).toEqual(['Vi', 'Viktor'])

      await clickInSheet(i18n.t('lobby.quickPlay.searchSheet'))
      await settle(600)
      expect(readChampionTiles()).toEqual(['Zed'])
      expect(readSearchField()?.value).toBe('z')
      expect(readSheetSearchField()).toBeNull()
      expect(document.activeElement).toBe(opener)
    },
  )

  test('goes over the keyboard as it opens on the search, once', async () => {
    const scrolled: (string | undefined)[] = []

    Object.assign(HTMLElement.prototype, {
      scrollIntoView(this: HTMLElement, { block }: ScrollIntoViewOptions) {
        scrolled.push(this.querySelector('input') === readSearchField() ? block : undefined)
      },
    })

    try {
      await render(Swift)
      setWindowHeight(277)
      setWindowHeight(640)
      expect(scrolled).toEqual([])

      readSearchField()?.focus()
      setWindowHeight(277)
      expect(scrolled).toEqual(['start'])

      // Its suggestions bar, a letter: nothing pulls it back from where the player scrolls
      setWindowHeight(260)
      await typeIntoField(readSearchField(), 'vi')
      expect(scrolled).toHaveLength(1)
      setWindowHeight(640)
      setWindowHeight(277)
      expect(scrolled).toHaveLength(2)
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    }
  })

  test('a suggestion searches its name, Enter does what SEARCH does, and closing changes nothing', async () => {
    await render(Swift)
    await click('Search suggestions')
    await clickInSheet('Viktor')
    expect(readChampionTiles()).toEqual(['Viktor'])

    await click('Search suggestions')
    await typeIntoField(readSheetSearchField(), 'zzz')
    expect(document.querySelector('[role="dialog"] [role="status"]')?.textContent).toBe('No champions match your search.')
    document.querySelector<HTMLElement>('[role="dialog"] button[aria-label="Back"]')?.click()
    flush()
    await settle()
    expect(readChampionTiles()).toEqual(['Viktor'])

    await click('Search suggestions')
    expect(readSheetSearchField()?.value).toBe('Viktor')
    await typeIntoField(readSheetSearchField(), '')
    readSheetSearchField()?.form?.requestSubmit()
    flush()
    await settle()
    expect(readChampionTiles()).toEqual(['Ahri', 'Vi', 'Viktor', 'Zed'])
  })

  test.each(['en', 'es'])('says there is no match only once the champions came (%s)', async (language) => {
    await i18n.changeLanguage(language)

    const path = LcuPaths.champions.queueChampionsMinimal(9, 480)

    lobbyHarness.transport.setState(
      path,
      CHAMPIONS.map((champion) => {
        return { ...champion, ownership: { owned: true } }
      }),
    )

    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, createSwiftLobby({}))

    const release = hold(`GET ${path}`)

    await openScreen(QuickPlayScreen, '/connected/quick-play?option=0&part=champion&slot=first')
    await click(i18n.t('lobby.quickPlay.searchSuggestions'))
    await typeIntoField(readSheetSearchField(), 'vi')

    const status = document.querySelector('[role="dialog"] [role="status"]')

    expect(status?.textContent).toBe('')
    await release()
    expect(status?.textContent).toBe('')
    expect(readSearchSuggestions()).toEqual(['Vi', 'Viktor'])
    await typeIntoField(readSheetSearchField(), 'zzz')
    expect(status?.textContent).toBe(i18n.t('lobby.quickPlay.noChampions'))
  })

  test.each([
    ['en', 'Search', 'Search champions'],
    ['es', 'Buscar', 'Buscar campeones'],
  ])('has no sheet in champ select, where the search filters all the same (%s)', async (language, placeholder, name) => {
    await i18n.changeLanguage(language)
    await render(Draft)
    expect(findButton(i18n.t('lobby.quickPlay.searchSuggestions'))).toBeUndefined()
    expect(readSearchField()?.placeholder).toBe(placeholder)
    expect(readSearchField()?.getAttribute('aria-label')).toBe(name)
    await typeIntoField(readSearchField(), 'vi')
    expect(readChampionTiles()).toEqual(['Vi', 'Viktor'])
  })

  test.each([
    ['Sort by mastery', 'Sort by, most mastery first'],
    ['Sort by favorite', 'Sort by, favorites first'],
  ])('says it is in another order (%s), until it is cleared', async (order, name) => {
    await render(Swift)
    await click('Sort by')

    queryRadios(document.querySelector('[role="dialog"]') ?? document)
      .find((radio) => {
        return readRadioLabel(radio) === order
      })
      ?.click()

    flush()
    await clickInSheet('Apply')
    expect(findButton(name)).toBeDefined()
    expect(findButton('Sort by')).toBeUndefined()

    await click(name)
    await clickInSheet('Clear')
    expect(findButton('Sort by')).toBeDefined()
  })

  test('remembers the last selected position and sort filters when remounting while keeping search fresh', async () => {
    lobbyHarness.transport.setState(LcuPaths.perks.recommendedChampionPositions, {
      1: { recommendedPositions: ['MIDDLE'] },
      2: { recommendedPositions: ['JUNGLE'] },
      3: { recommendedPositions: ['MIDDLE'] },
      4: { recommendedPositions: ['MIDDLE'] },
    })

    lobbyHarness.transport.setState(LcuPaths.championMastery.localPlayer, [
      { championId: 1, championLevel: 5, championPoints: 1000 },
      { championId: 3, championLevel: 7, championPoints: 9000 },
      { championId: 4, championLevel: 6, championPoints: 5000 },
    ])

    await render(Draft)
    await typeIntoField(readSearchField(), 'ah')
    expect(readChampionTiles()).toEqual(['Ahri'])
    await typeIntoField(readSearchField(), '')

    const positionTrigger = findButton('Position')

    positionTrigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    flush()
    await settle()

    const middleOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => {
      return option.textContent?.trim() === 'Middle'
    })

    middleOption?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    middleOption?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }))
    middleOption?.click()
    flush()
    await settle()
    expect(readChampionTiles()).toEqual(['Ahri', 'Viktor', 'Zed'])

    await click('Sort by')

    queryRadios(document.querySelector('[role="dialog"]') ?? document)
      .find((radio) => {
        return readRadioLabel(radio) === 'Sort by mastery'
      })
      ?.click()

    flush()
    await clickInSheet('Apply')
    expect(readChampionTiles()).toEqual(['Viktor', 'Zed', 'Ahri'])

    await typeIntoField(readSearchField(), 'vi')
    expect(readChampionTiles()).toEqual(['Viktor'])

    // Remounting ChampionGrid restores both position and sort, while search resets to empty.
    await render(Draft)
    expect(readSearchField()?.value).toBe('')
    expect(findButton('Sort by, most mastery first')).toBeDefined()
    expect(readChampionTiles()).toEqual(['Viktor', 'Zed', 'Ahri'])
  })
})

describe('the positions, left open', () => {
  const ROLES = `PUT ${LcuPaths.lobby.localMemberPositionPreferences}`

  test('a pending save cannot go back again after leaving the picker', async () => {
    await openPositionPicker()

    const release = hold(ROLES)

    await click('Confirm')
    expect(readCalls()).toEqual([ROLES])
    await click('Back')
    await lobbyHarness.goTo('/connected/create-lobby')
    await release()
    expect(readScreen()).toBe('/connected/create-lobby')
  })

  test('leaving before the lobby answers cancels the position write', async () => {
    await openPositionPicker()

    const release = holdNextRead(LcuPaths.lobby.lobby)

    await click('Confirm')
    await lobbyHarness.goTo('/connected/create-lobby')
    await release()
    expect(lobbyHarness.calls).toEqual([])
  })

  testPicker(
    openPositionPicker,
    async () => {},
    (queueId, flags) => {
      return createDraftLobby({}, { queueId, ...flags })
    },
  )

  test('are saved, and it goes to the lobby even if their event comes first', async () => {
    await openPositionPicker()

    const release = hold(ROLES)

    await click('Confirm')

    expect(lobbyHarness.calls).toEqual([
      { body: expect.objectContaining({ firstPreference: 'TOP', secondPreference: 'MIDDLE' }), path: ROLES },
    ])

    await emit(LcuPaths.lobby.lobby, createDraftLobby({ firstPositionPreference: 'TOP', secondPositionPreference: 'MIDDLE' }))
    await release()
    expect(readScreen()).toBe('/connected/lobby')
    expect(lobbyHarness.calls).toHaveLength(1)
  })

  test.each(HOW)('are not over ones changed from the PC, heard of %s', async (how) => {
    await openPositionPicker()
    await changeFromPc(createDraftLobby({ firstPositionPreference: 'BOTTOM', secondPositionPreference: 'UTILITY' }), how)

    if (how === 'when asked again') {
      await click('Confirm')
      await settle(100)
      expect(lobbyHarness.calls).toEqual([])
      expect(readAlerts()).toHaveLength(1)
    }

    await pressOption('Jungle')
    await click('Confirm')

    expect(lobbyHarness.calls).toEqual([
      { body: expect.objectContaining({ firstPreference: 'JUNGLE', secondPreference: 'UTILITY' }), path: ROLES },
    ])
  })

  describe.each(HOW)('with the queue changed from the PC, heard of %s', (how) => {
    test.each([
      ['ARAM', { gameMode: 'ARAM', mapId: 12, queueId: 450 }],
      ['Co-op vs. AI', { gameMode: 'SWIFTPLAY', queueId: 870, showPositionSelector: false, showQuickPlaySlotSelection: false }],
      ['Swift Play', { gameMode: 'SWIFTPLAY', queueId: 480, showQuickPlaySlotSelection: true }],
      ['a queue whose catalog says it has none', { gameMode: 'CLASSIC', queueId: 900 }],
    ])('to %s, it goes back to the lobby and writes nothing', async (_name, gameConfig) => {
      await openPositionPicker()
      await changeFromPc(createDraftLobby({}, gameConfig), how)

      if (how === 'when asked again') {
        await click('Confirm')
        await settle(100)
      }

      expect(lobbyHarness.calls).toEqual([])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test.each([
      ['Nexus Blitz', { gameMode: 'NEXUSBLITZ', queueId: 1300, showPositionSelector: true }],
      ['a queue whose catalog asks for them', { gameMode: 'BRAWL', queueId: 901 }],
    ])('to %s, it stays, and asks for them again', async (_name, gameConfig) => {
      await openPositionPicker()
      await changeFromPc(createDraftLobby({}, gameConfig), how)

      if (how === 'when asked again') {
        await click('Confirm')
        await settle(100)
        expect(lobbyHarness.calls).toEqual([])
      }

      expect(findButton('Confirm')?.disabled).toBe(true)
      await pressOption('Top')
      await pressOption('Middle')
      await click('Confirm')
      expect(readCalls()).toEqual([ROLES])
    })
  })

  test('are not left for later with the phone offline, nor sent over a search once back', async () => {
    await openPositionPicker()

    const release = hold(`GET ${LcuPaths.lobby.lobby} #${(lobbyHarness.reads.get(LcuPaths.lobby.lobby) ?? 0) + 1}`)

    try {
      await click('Confirm')
      onlineManager.setOnline(false)
      await release()
      await settle(100)
      expect(readCalls()).toEqual([ROLES])
    } finally {
      onlineManager.setOnline(true)
      flush()
    }

    await settle(100)
    expect(readCalls()).toEqual([ROLES])
  })

  test('champ select has its own way out', async () => {
    await openPositionPicker()
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await emit(LcuPaths.lobby.lobby, null, 404)
    expect(readScreen()).not.toBe('/connected/lobby')
  })
})
