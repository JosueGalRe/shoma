import { describe, expect, test } from 'vitest'

import {
  DEFAULT_CUSTOM_GAME_FORM,
  findQueueSelection,
  getAramMapOptions,
  getCategoryQueues,
  getCreateLobbyBody,
  getCustomLobbyBody,
  getDefaultOption,
  getGameTypeKey,
  getModeIcon,
  getPvpModes,
  groupCustomQueuesByMode,
  groupQueuesByMode,
  parseQueueIds,
  PRACTICE_TOOL_LOBBY,
} from './create-lobby-utils'

import type { GameMode } from './create-lobby-types'
import type { GameQueue } from '@/core/lcu/parsers/game-queues'

function createQueue(
  overrides: Partial<GameQueue> &
    Pick<GameQueue, 'category' | 'description' | 'gameMode' | 'id' | 'mapId' | 'queueAvailability'>,
): GameQueue {
  return { isEnabled: true, ...overrides }
}

function customQueue({ gameTypeId, ...queue }: Pick<GameQueue, 'gameMode' | 'id' | 'mapId'> & { gameTypeId: number }) {
  return createQueue({
    category: 'Custom',
    description: '',
    gameTypeConfig: { id: gameTypeId },
    queueAvailability: 'Available',
    ...queue,
  })
}

const queues = [
  createQueue({
    category: 'PvP',
    description: 'Classic one',
    gameMode: 'CLASSIC',
    id: 1,
    mapId: 11,
    queueAvailability: 'Available',
  }),
  createQueue({
    category: 'PvP',
    description: 'Classic two',
    gameMode: 'CLASSIC',
    id: 2,
    mapId: 11,
    queueAvailability: 'Available',
  }),
  createQueue({
    category: 'PvP',
    description: 'ARAM',
    gameMode: 'ARAM',
    id: 3,
    mapId: 12,
    queueAvailability: 'Available',
  }),
  createQueue({
    category: 'PvP',
    description: 'TFT',
    gameMode: 'TFT',
    id: 4,
    mapId: 22,
    queueAvailability: 'Available',
  }),
  createQueue({
    category: 'PvP',
    description: 'RGM',
    gameMode: 'URF',
    id: 5,
    mapId: 12_345,
    queueAvailability: 'Available',
  }),
] satisfies GameQueue[]

describe('create-lobby-utils', () => {
  test('parses queue ids from a comma-separated string', () => {
    expect(parseQueueIds('420, 430,440')).toEqual([420, 430, 440])
    expect(parseQueueIds(null)).toEqual([])
  })

  test('groups queues by mode and sorts by default queue order', () => {
    expect(groupQueuesByMode(queues, [2, 1], false)).toEqual([
      expect.objectContaining({ id: 'sr', queues: [queues[1], queues[0]] }),
      expect.objectContaining({ id: 'aram', queues: [queues[2]] }),
      expect.objectContaining({ id: 'arena', queues: [queues[4]] }),
    ])
  })

  test('drops TFT queues: TFT runs in its own client since 2026-11-04', () => {
    const modeIds = groupQueuesByMode(queues, [], false).map((mode) => {
      return mode.id
    })

    expect(modeIds).not.toContain('tft')
  })

  test('groups rotating and training queues into their own modes', () => {
    const trainingQueues = [
      createQueue({
        category: 'PvP',
        description: 'Tutorial',
        gameMode: 'TUTORIAL_MODULE_1',
        id: 10,
        mapId: 11,
        queueAvailability: 'Available',
      }),
      createQueue({
        category: 'PvP',
        description: 'Practice Tool',
        gameMode: 'PRACTICETOOL',
        id: 11,
        mapId: 11,
        queueAvailability: 'Available',
      }),
    ]

    expect(groupQueuesByMode([...queues, ...trainingQueues], [2, 1], false)).toEqual([
      expect.objectContaining({ id: 'sr', queues: [queues[1], queues[0]] }),
      expect.objectContaining({ id: 'aram', queues: [queues[2]] }),
      expect.objectContaining({ id: 'arena', queues: [queues[4]] }),
      expect.objectContaining({ id: 'training', queues: trainingQueues }),
    ])
  })

  test('excludes clash queues when clash is not visible', () => {
    const clashQueues = [
      createQueue({
        category: 'PvP',
        description: 'Torneos',
        gameMode: 'CLASSIC',
        id: 700,
        mapId: 11,
        queueAvailability: 'Available',
      }),
      ...queues,
    ]

    expect(groupQueuesByMode(clashQueues, [2, 1], false)).toEqual([
      expect.objectContaining({ id: 'sr', queues: [queues[1], queues[0]] }),
      expect.objectContaining({ id: 'aram', queues: [queues[2]] }),
      expect.objectContaining({ id: 'arena', queues: [queues[4]] }),
    ])
  })

  test('includes clash queues when clash is visible', () => {
    const clashQueues = [
      createQueue({
        category: 'PvP',
        description: 'Torneos',
        gameMode: 'CLASSIC',
        id: 700,
        mapId: 11,
        queueAvailability: 'Available',
      }),
      ...queues,
    ]

    expect(groupQueuesByMode(clashQueues, [2, 1], true)).toEqual([
      expect.objectContaining({ id: 'sr', queues: [queues[1], queues[0]] }),
      expect.objectContaining({ id: 'aram', queues: [queues[2]] }),
      expect.objectContaining({ id: 'arena', queues: [queues[4]] }),
      expect.objectContaining({ id: 'clash', queues: [clashQueues[0]] }),
    ])
  })

  test('groups jade queues into the classic mode card', () => {
    const jadeQueues = [
      createQueue({
        category: 'PvP',
        description: 'Classic 5v5',
        gameMode: 'JADE',
        id: 4310,
        mapId: 453,
        queueAvailability: 'Available',
        type: 'JADE_RANKED_SOLO_5x5',
      }),
    ]

    expect(groupQueuesByMode(jadeQueues, [], false)).toEqual([expect.objectContaining({ id: 'classic', queues: jadeQueues })])
  })

  test('groups the jade bot queue into the coop card', () => {
    const jadeBotQueue = createQueue({
      category: 'PvP',
      description: 'Cooperativo vs. IA Classic',
      gameMode: 'JADE',
      id: 4320,
      mapId: 453,
      queueAvailability: 'Available',
      type: 'JADE_BOT',
    })

    expect(groupQueuesByMode([jadeBotQueue], [], false)).toEqual([
      expect.objectContaining({ id: 'coop', queues: [jadeBotQueue] }),
    ])
  })

  test('hides rotating clash tournament queues from the rotating mode card', () => {
    const tournamentQueues = [
      createQueue({
        category: 'PvP',
        description: 'Clash de Fuego Ultrarr\u00e1pido Aleatorio',
        gameMode: 'URF',
        id: 740,
        mapId: 11,
        queueAvailability: 'Available',
        type: 'URF_CLASH',
      }),
    ]

    expect(groupQueuesByMode(tournamentQueues, [], false)).toEqual([])
  })

  test('excludes disabled queues even when availability looks fine', () => {
    const disabledQueues = [
      createQueue({
        category: 'PvP',
        description: 'URF',
        gameMode: 'URF',
        id: 900,
        isEnabled: false,
        mapId: 11,
        queueAvailability: 'Available',
      }),
    ]

    expect(groupQueuesByMode(disabledQueues, [], false)).toEqual([])
  })

  test('dedupes queues that resolve to the same visible name', () => {
    const duplicatedQueues = [
      createQueue({
        category: 'PvP',
        description: 'Same name',
        gameMode: 'URF',
        id: 900,
        mapId: 11,
        queueAvailability: 'Available',
      }),
      createQueue({
        category: 'PvP',
        description: 'Same name',
        gameMode: 'URF',
        id: 1900,
        mapId: 11,
        queueAvailability: 'Available',
      }),
    ]

    expect(groupQueuesByMode(duplicatedQueues, [], false)).toEqual([
      expect.objectContaining({ id: 'arena', queues: [duplicatedQueues[0]] }),
    ])
  })

  test('merges active rotating queues into the arena card', () => {
    const arenaQueue = createQueue({
      category: 'PvP',
      description: 'Arena 3x6',
      gameMode: 'CHERRY',
      id: 1700,
      mapId: 30,
      queueAvailability: 'Available',
    })
    const urfQueue = createQueue({
      category: 'PvP',
      description: 'Fuego Ultrarr\u00e1pido',
      gameMode: 'URF',
      id: 1900,
      mapId: 11,
      queueAvailability: 'Available',
    })

    expect(groupQueuesByMode([arenaQueue, urfQueue], [1700], false)).toEqual([
      expect.objectContaining({
        id: 'arena',
        nameKey: 'createLobby.modes.arenaRgm',
        queues: [arenaQueue, urfQueue],
      }),
    ])
  })

  test('groups kiwi-jade queues into the aram card', () => {
    const clasicardoQueue = createQueue({
      category: 'PvP',
      description: 'ARAM Caos: Clasicardo',
      gameMode: 'KIWI_JADE',
      id: 2450,
      mapId: 12,
      queueAvailability: 'Available',
      type: 'KIWI',
    })

    expect(groupQueuesByMode([clasicardoQueue], [], false)).toEqual([
      expect.objectContaining({ id: 'aram', queues: [clasicardoQueue] }),
    ])
  })

  test('splits the modes by create-lobby category', () => {
    const modes: GameMode[] = [
      { id: 'sr', nameKey: 'createLobby.modes.sr', queues: [queues[0], queues[1]] },
      { id: 'aram', nameKey: 'createLobby.modes.aram', queues: [queues[2]] },
      { id: 'coop', nameKey: 'createLobby.modes.coopVsAi', queues: [queues[3]] },
      { id: 'training', nameKey: 'createLobby.modes.training', queues: [queues[4]] },
    ]

    expect(
      getPvpModes(modes).map((mode) => {
        return mode.id
      }),
    ).toEqual(['sr', 'aram'])

    expect(getCategoryQueues(modes, 'pvp', 'sr')).toEqual([queues[0], queues[1]])
    expect(getCategoryQueues(modes, 'pvp', undefined)).toEqual([])
    expect(getCategoryQueues(modes, 'coop', 'sr')).toEqual([queues[3]])
    expect(getDefaultOption('pvp', [queues[1]])).toBe(2)
    expect(getDefaultOption('pvp', [])).toBeUndefined()
    expect(getDefaultOption('training', [queues[4]])).toBe('practice-tool')
  })

  test("finds the steps that lead to the lobby's queue", () => {
    const modes: GameMode[] = [
      { id: 'sr', nameKey: 'createLobby.modes.sr', queues: [queues[0], queues[1]] },
      { id: 'coop', nameKey: 'createLobby.modes.coopVsAi', queues: [queues[3]] },
    ]
    const customModes: GameMode[] = [{ id: 'custom-aram', nameKey: 'createLobby.modes.randomMap', queues: [queues[2]] }]

    expect(findQueueSelection(modes, customModes, 2)).toEqual({ category: 'pvp', modeId: 'sr', option: 2 })
    expect(findQueueSelection(modes, customModes, 4)).toEqual({ category: 'coop', modeId: 'coop', option: 4 })
    expect(findQueueSelection(modes, customModes, 3)).toEqual({ category: 'custom', modeId: 'custom-aram', option: 3 })

    expect(findQueueSelection(modes, customModes, PRACTICE_TOOL_LOBBY.queueId)).toEqual({
      category: 'training',
      modeId: 'training',
      option: 'practice-tool',
    })

    expect(findQueueSelection(modes, customModes, 99)).toBeUndefined()
    expect(findQueueSelection(modes, customModes, null)).toBeUndefined()
  })

  test('creates the practice tool as a custom game and the rest by queue', () => {
    expect(getCreateLobbyBody('practice-tool')).toBe(PRACTICE_TOOL_LOBBY)

    expect(PRACTICE_TOOL_LOBBY).toMatchObject({
      customGameLobby: { configuration: { gameMode: 'PRACTICETOOL', mapId: 11, mutators: { id: 19 } } },
      isCustom: true,
      queueId: 3140,
    })

    expect(getCreateLobbyBody(420)).toEqual({ queueId: 420 })
  })

  test('takes a mode icon from the map of its first queue that has one', () => {
    const sruPath = 'lol-game-data/assets/content/src/LeagueClient/GameModeAssets/Classic_SRU'
    const maps = [
      { assets: {}, gameMode: 'SWIFTPLAY', id: 11 },
      {
        assets: {
          'game-select-icon-active': `${sruPath}/img/game-select-icon-active.png`,
          'game-select-icon-active-video': `${sruPath}/video/game-select-icon-active.webm`,
          'game-select-icon-default': `${sruPath}/img/game-select-icon-default.png`,
          'game-select-icon-hover': `${sruPath}/img/game-select-icon-hover.png`,
        },
        gameMode: 'CLASSIC',
        id: 11,
      },
    ]
    const swiftplay = { ...queues[0], gameMode: 'SWIFTPLAY', id: 480 }
    const cdragon =
      'https://api.shoma.lol/cdragon/latest/plugins/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/classic_sru'

    expect(getModeIcon({ id: 'sr', nameKey: 'createLobby.modes.sr', queues: [swiftplay, queues[0]] }, maps)).toEqual({
      active: `${cdragon}/img/game-select-icon-active.png`,
      activeVideo: `${cdragon}/video/game-select-icon-active.webm`,
      default: `${cdragon}/img/game-select-icon-default.png`,
      hover: `${cdragon}/img/game-select-icon-hover.png`,
      introVideo: undefined,
    })

    expect(getModeIcon({ id: 'aram', nameKey: 'createLobby.modes.aram', queues: [queues[2]] }, maps)).toBeUndefined()
  })

  describe('custom games', () => {
    // The client's custom queues (patch of 2026-11), in its order
    const srDraft = customQueue({ gameMode: 'CLASSIC', gameTypeId: 18, id: 3110, mapId: 11 })
    const srBlind = customQueue({ gameMode: 'CLASSIC', gameTypeId: 19, id: 3100, mapId: 11 })
    const practice = customQueue({ gameMode: 'PRACTICETOOL', gameTypeId: 19, id: 3140, mapId: 11 })
    const aramBlind = customQueue({ gameMode: 'ARAM', gameTypeId: 19, id: 3200, mapId: 12 })
    const mayhem = { ...customQueue({ gameMode: 'KIWI', gameTypeId: 19, id: 3270, mapId: 12 }), description: 'ARAM: Mayhem' }
    const jade = customQueue({ gameMode: 'JADE', gameTypeId: 19, id: 3260, mapId: 453 })
    const tft = {
      ...customQueue({ gameMode: 'TFT', gameTypeId: 19, id: 3000, mapId: 22 }),
      queueAvailability: 'PlatformDisabled',
    }

    test('groups the open custom queues by map, leaving the practice tool to Training', () => {
      const modes = groupCustomQueuesByMode([srDraft, practice, srBlind, aramBlind, mayhem, jade, tft, queues[0]])

      expect(
        modes.map(({ id, queues: modeQueues }) => {
          return [
            id,
            modeQueues.map(({ id: queueId }) => {
              return queueId
            }),
          ]
        }),
      ).toEqual([
        ['custom-sr', [3100, 3110]],
        ['custom-classic', [3260]],
        ['custom-aram', [3200, 3270]],
      ])

      expect(getCategoryQueues(modes, 'custom', 'custom-aram')).toEqual([aramBlind, mayhem])
    })

    test('names a custom queue by its pick strategy, unless it is a mode of its own', () => {
      expect(getGameTypeKey(srDraft)).toBe('createLobby.gameTypes.draft')
      expect(getGameTypeKey(aramBlind)).toBe('createLobby.gameTypes.blind')
      expect(getGameTypeKey(mayhem)).toBeUndefined()
    })

    test('creates the lobby from the queue and the form', () => {
      const form = { ...DEFAULT_CUSTOM_GAME_FORM, aramMapMutator: 'MapSkin_HA_Bilgewater', password: 'abc', teamSize: 3 }

      expect(getCustomLobbyBody(aramBlind, form, ' Sol’s Game ')).toEqual({
        customGameLobby: {
          configuration: {
            aramMapMutator: 'MapSkin_HA_Bilgewater',
            gameMode: 'ARAM',
            gameMutator: '',
            gameServerRegion: '',
            mapId: 12,
            mutators: { id: 19 },
            spectatorDelayEnabled: true,
            spectatorPolicy: 'LobbyAllowed',
            teamSize: 3,
          },
          lobbyName: 'Sol’s Game',
          lobbyPassword: 'abc',
        },
        isCustom: true,
        queueId: 3200,
      })

      expect(getCustomLobbyBody(srDraft, form, 'x')?.customGameLobby.configuration).not.toHaveProperty('aramMapMutator')

      // The random map goes out as no mutator
      expect(getCustomLobbyBody(aramBlind, DEFAULT_CUSTOM_GAME_FORM, 'x')?.customGameLobby.configuration.aramMapMutator).toBe(
        '',
      )

      expect(getCustomLobbyBody({ ...srDraft, gameTypeConfig: undefined }, form, 'x')).toBeNull()
    })

    test('offers ARAM map skins once per name, the random default first', () => {
      const maps = [
        { assets: {}, gameMode: 'CLASSIC', gameMutator: '', id: 11, name: 'Summoner’s Rift' },
        { assets: {}, gameMode: 'ARAM', gameMutator: '', id: 12, name: 'Random Map' },
        { assets: {}, gameMode: 'ARAM', gameMutator: 'MapSkin_HA_Crepe', id: 12, name: 'Random Map' },
        { assets: {}, gameMode: 'ARAM', gameMutator: 'MapSkin_HA_Bilgewater', id: 12, name: 'Butcher’s Bridge' },
        { assets: {}, gameMode: 'KIWI', gameMutator: '', id: 12, name: 'Random Map' },
      ]

      expect(getAramMapOptions(maps)).toEqual([
        { label: 'Random Map', value: 'random' },
        { label: 'Butcher’s Bridge', value: 'MapSkin_HA_Bilgewater' },
      ])
    })
  })
})
