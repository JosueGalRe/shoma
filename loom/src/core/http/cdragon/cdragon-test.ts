import { afterEach, describe, expect, test, vi } from 'vitest'

import { SpellId } from '@/core/types/branded'
import { resolveCdragonLocale } from '@/i18n/locales'

import {
  getLocalizedChampionAbilities,
  getLocalizedMaps,
  getLocalizedPerks,
  getLocalizedPerkStyles,
  getLocalizedQueues,
  getLocalizedSummonerSpells,
} from './cdragon-fetchers'
import {
  localizeMaps,
  localizePerks,
  localizePerkStyles,
  localizeQueues,
  localizeRecommendedPages,
  localizeSummonerSpells,
} from './cdragon-merge'

import type { GameQueue } from '@/core/lcu/parsers/game-queues'
import type { GameMap } from '@/core/lcu/parsers/maps'
import type { Perk, PerkStyle, RecommendedPage } from '@/core/lcu/parsers/perks'
import type { SummonerSpell } from '@/core/lcu/queries/summoner'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('resolveCdragonLocale', () => {
  test('maps supported languages and passes through qualified CDragon locales', () => {
    expect(resolveCdragonLocale('en')).toBe('default')
    expect(resolveCdragonLocale('es')).toBe('es_mx')
    expect(resolveCdragonLocale('es-419')).toBe('es_mx')
    expect(resolveCdragonLocale('pt-BR')).toBe('pt_br')
    expect(resolveCdragonLocale('ko_KR')).toBe('ko_kr')
    expect(resolveCdragonLocale('en_US')).toBe('default')
    expect(resolveCdragonLocale('')).toBe('default')
  })
})

describe('cdragon merge helpers', () => {
  test('localizeQueues overlays localized description/name while keeping LCU operational fields and fallback', () => {
    const lcuQueues: GameQueue[] = [
      {
        category: 'PvP',
        description: 'Ranked Solo/Duo',
        gameMode: 'CLASSIC',
        id: 420,
        isEnabled: true,
        mapId: 11,
        name: 'Ranked Solo/Duo',
        numPlayersPerTeam: 5,
        queueAvailability: 'Available',
      },
      {
        category: 'PvP',
        description: 'Brand New Event',
        gameMode: 'EVENT',
        id: 9999,
        isEnabled: true,
        mapId: 11,
        name: 'Brand New Event',
        numPlayersPerTeam: 5,
        queueAvailability: 'Available',
      },
    ]

    const localized = new Map([
      [420, { description: 'Clasificatoria Solo/Dúo', id: 420, name: 'Solo/Dúo', shortName: 'Solo/Dúo' }],
    ])

    const merged = localizeQueues(lcuQueues, localized)

    expect(merged[0]).toMatchObject({
      category: 'PvP',
      description: 'Clasificatoria Solo/Dúo',
      id: 420,
      name: 'Solo/Dúo',
      queueAvailability: 'Available',
    })

    expect(merged[1]?.description).toBe('Brand New Event')
  })

  test('localizeMaps overlays map names and falls back to LCU when missing', () => {
    const lcuMaps: GameMap[] = [
      { assets: {}, gameMode: 'CLASSIC', id: 11, name: "Summoner's Rift" },
      { assets: {}, gameMode: 'CUSTOM', id: 99, name: 'Unknown Map' },
    ]
    const localized = new Map([[11, { description: 'Desc', id: 11, name: 'Grieta del Invocador' }]])

    const merged = localizeMaps(lcuMaps, localized)

    expect(merged[0]?.name).toBe('Grieta del Invocador')
    expect(merged[1]?.name).toBe('Unknown Map')
  })

  test('localizeSummonerSpells overlays spell names and descriptions', () => {
    const lcuSpells: SummonerSpell[] = [
      { description: 'Teleport short distance', gameModes: ['CLASSIC'], id: SpellId(4), name: 'Flash' },
      { description: 'Untranslated', gameModes: ['CLASSIC'], id: SpellId(99), name: 'Special' },
    ]
    const localized = new Map([[4, { description: 'Teletransporta a tu campeón', id: 4, name: 'Destello' }]])

    const merged = localizeSummonerSpells(lcuSpells, localized)

    expect(merged[0]).toMatchObject({ description: 'Teletransporta a tu campeón', id: SpellId(4), name: 'Destello' })
    expect(merged[1]?.name).toBe('Special')
  })

  test('localizePerks, localizePerkStyles, and localizeRecommendedPages overlay localized copy by ID', () => {
    const lcuPerks = new Map<number, Perk>([
      [8005, { iconPath: '/p.png', id: 8005, longDesc: 'English desc', name: 'Press the Attack' }],
    ])
    const localizedPerks = new Map([
      [
        8005,
        {
          id: 8005,
          longDesc: 'Descripción en español',
          name: 'Estrategia Ofensiva',
          recommendationDescriptor: 'Daño sostenido',
          shortDesc: 'Corta',
        },
      ],
    ])

    const mergedPerks = localizePerks(lcuPerks, localizedPerks)

    expect(mergedPerks.get(8005)).toEqual({
      iconPath: '/p.png',
      id: 8005,
      longDesc: 'Descripción en español',
      name: 'Estrategia Ofensiva',
    })

    const lcuStyles: PerkStyle[] = [
      { allowedSubStyles: [8100], defaultSubStyle: 8100, iconPath: '/s.png', id: 8000, name: 'Precision', slots: [] },
    ]
    const mergedStyles = localizePerkStyles(lcuStyles, new Map([[8000, { id: 8000, name: 'Precisión' }]]))

    expect(mergedStyles[0]?.name).toBe('Precisión')

    const pages: RecommendedPage[] = [
      {
        descriptor: 'Sustained damage',
        id: 'rec-1',
        perkIds: [8005, 9111],
        primaryStyleId: 8000,
        spellIds: [4, 14],
        subStyleId: 8100,
      },
    ]
    const mergedPages = localizeRecommendedPages(pages, localizedPerks)

    expect(mergedPages[0]?.descriptor).toBe('Daño sostenido')
  })
})

function readRequestUrl(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input
  }

  if (input instanceof URL) {
    return input.href
  }

  return input.url
}

describe('cdragon fetchers', () => {
  test('fetches localized CDragon endpoints and returns empty/null gracefully on failure', async () => {
    const requestedUrls: string[] = []

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = readRequestUrl(input)

        requestedUrls.push(url)

        if (url.endsWith('/v1/queues.json')) {
          return Response.json([{ description: 'Solo/Dúo', id: 420, name: 'Solo/Dúo', shortName: 'Solo' }])
        }

        if (url.endsWith('/v1/maps.json')) {
          return Response.json([{ description: 'SR', id: 11, name: 'Grieta del Invocador' }])
        }

        if (url.endsWith('/v1/summoner-spells.json')) {
          return Response.json([{ description: 'Flash ES', id: 4, name: 'Destello' }])
        }

        if (url.endsWith('/v1/perks.json')) {
          return Response.json([
            {
              id: 8005,
              longDesc: 'Desc ES',
              name: 'Estrategia Ofensiva',
              recommendationDescriptor: 'Daño',
              shortDesc: 'Corta',
            },
          ])
        }

        if (url.endsWith('/v1/perkstyles.json')) {
          return Response.json({ styles: [{ id: 8000, name: 'Precisión' }] })
        }

        if (url.endsWith('/v1/champions/1.json')) {
          return Response.json({
            id: 1,
            name: 'Annie',
            passive: { abilityIconPath: '/p.png', description: 'Pasiva ES', name: 'Piromanía' },
            spells: [{ abilityIconPath: '/q.png', description: 'Q ES', name: 'Desintegrar', spellKey: 'q' }],
            squarePortraitPath: '/annie.png',
            title: 'la Hija de la Oscuridad',
          })
        }

        return new Response('Not Found', { status: 404 })
      }),
    )

    const queues = await getLocalizedQueues('es')
    const maps = await getLocalizedMaps('es')
    const spells = await getLocalizedSummonerSpells('es')
    const perks = await getLocalizedPerks('es')
    const styles = await getLocalizedPerkStyles('es')
    const abilities = await getLocalizedChampionAbilities(1, 'es')

    expect(queues.get(420)?.description).toBe('Solo/Dúo')
    expect(maps.get(11)?.name).toBe('Grieta del Invocador')
    expect(spells.get(4)?.name).toBe('Destello')
    expect(perks.get(8005)?.name).toBe('Estrategia Ofensiva')
    expect(styles.get(8000)?.name).toBe('Precisión')
    expect(abilities?.title).toBe('la Hija de la Oscuridad')

    expect(
      requestedUrls.every((url) => {
        return url.includes('/global/es_mx/v1/')
      }),
    ).toBe(true)

    const missing = await getLocalizedChampionAbilities(99_999, 'es')

    expect(missing).toBeNull()
  })
})
