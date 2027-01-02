import { LcuPaths } from '@shoma/protocol-contract'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  accountLoadoutDescriptor,
  bannerSkinsDescriptor,
  championAbilitiesDescriptor,
  COMPANION_SELECTION_PATH,
  companionInventoryDescriptor,
  disabledCompanionsDescriptor,
  emoteCatalogDescriptor,
  lobbySessionDescriptor,
  summonerRegaliaDescriptor,
} from '@/core/lcu/queries'
import { readSelectedCompanionId } from '@/features/champ-select/account-save'
import { getMemberRegalia } from '@/screens/lobby/components/lobby-party-utils'

import { SIM_COSMETICS } from './sim-cosmetics'
import { SimWorld } from './sim-world'

describe('the made-up cosmetics', () => {
  let world: SimWorld

  beforeEach(() => {
    world = new SimWorld({ captures: SIM_COSMETICS, initialTeammates: 2 })
  })

  afterEach(() => {
    world.dispose()
  })

  function readCompanion() {
    const inventory = companionInventoryDescriptor.parse(world.request('GET', companionInventoryDescriptor.path).content)

    return inventory && readSelectedCompanionId(inventory)
  }

  it('provide a lobby banner without a captured player summary', () => {
    const { content } = world.request('GET', bannerSkinsDescriptor.path)
    const regalia = getMemberRegalia(null, bannerSkinsDescriptor.parse(content))

    expect(regalia.bannerUrl).toMatch(/\/bannerskins\/default\.png$/u)
  })

  it('serve distinct crests for the local player and ready teammates by summoner ID', () => {
    const response = world.request('POST', LcuPaths.lobby.lobby, { queueId: 480 })
    const lobby = lobbySessionDescriptor.parse(response.content)

    const members = lobby.members.map(({ summonerId, isQuickPlayReady }) => {
      const descriptor = summonerRegaliaDescriptor(summonerId)
      const { content } = world.request('GET', descriptor.path)

      return { crest: getMemberRegalia(null, null, descriptor.parse(content)).crest, isQuickPlayReady }
    })

    expect(lobby.mode).toBe('swiftplay')

    expect(members).toMatchObject([
      { crest: { kind: 'prestige', theme: 5 }, isQuickPlayReady: false },
      { crest: { kind: 'ranked', tier: 'challenger' }, isQuickPlayReady: true },
      { crest: { kind: 'ranked', tier: 'iron' }, isQuickPlayReady: true },
    ])
  })

  it('are what loom reads of the client', () => {
    const { content } = world.request('GET', emoteCatalogDescriptor.path)

    expect(emoteCatalogDescriptor.parse(content)).toHaveLength(24)

    expect(disabledCompanionsDescriptor.parse(world.request('GET', disabledCompanionsDescriptor.path).content)).toEqual({
      450: ['sim-companion-122'],
    })

    expect(championAbilitiesDescriptor(7).parse(world.request('GET', championAbilitiesDescriptor(7).path).content)?.id).toBe(7)
  })

  it('take a companion the account has, tell of it, and go back to none', () => {
    const paths: string[] = []

    world.onEvent(({ path }) => {
      paths.push(path)
    })

    expect(world.request('PUT', COMPANION_SELECTION_PATH, 121).status).toBe(204)
    expect(readCompanion()).toBe(121)
    expect(paths).toContain(companionInventoryDescriptor.path)
    // One only in the store
    expect(world.request('PUT', COMPANION_SELECTION_PATH, 123).status).toBe(400)
    expect(readCompanion()).toBe(121)
    world.request('DELETE', COMPANION_SELECTION_PATH)
    expect(readCompanion()).toBe(0)
  })

  it('change the emotes they are sent and keep the rest', () => {
    world.request('PATCH', LcuPaths.loadouts.loadout('sim-loadout'), { loadout: { EMOTES_ACE: { itemId: 9010 } } })

    expect(accountLoadoutDescriptor.parse(world.request('GET', LcuPaths.loadouts.account).content)?.emotes).toMatchObject({
      EMOTES_ACE: 9010,
      EMOTES_WHEEL_UPPER: 8999,
    })
  })
})
