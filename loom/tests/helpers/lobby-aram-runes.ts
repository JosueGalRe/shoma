import { LcuPaths } from '@shoma/protocol-contract'

import {
  click,
  createChampSelectSession,
  interceptRequest,
  lobbyHarness,
  Panel,
  pressRadio,
  render,
  RUNES,
  RunesOrPicksTab,
  STYLES,
} from './lobby-harness'

export const ARAM_PAGE = {
  keystone: { id: 8010, recommendationDescriptor: 'Conqueror' },
  perks: [{ id: 8010 }],
  position: 'NONE',
  primaryPerkStyleId: 8000,
  secondaryPerkStyleId: 8400,
  summonerSpellIds: [4, 32],
}

export const MINE = {
  id: 7,
  isActive: true,
  isEditable: true,
  name: 'Mine',
  order: 0,
  primaryStyleId: 8000,
  selectedPerkIds: [8010],
  subStyleId: 8400,
}

export const PRESET = { ...MINE, id: 8, isEditable: false, name: 'Preset' }

export const RUNES_FULL = [8010, 9111, 9104, 8014, 8446, 8451, 5005, 5008, 5001]
export const SEVEN = { ...MINE, name: 'Seven', selectedPerkIds: RUNES_FULL }
export const EIGHT = { ...SEVEN, id: 8, name: 'Eight' }
export const SAVE = `PUT ${LcuPaths.perks.page(7)}`
export const SAVE_8 = `PUT ${LcuPaths.perks.page(8)}`
export const USE = `PUT ${LcuPaths.perks.currentPage}`
export const SPELLS = `PATCH ${LcuPaths.champSelect.mySelection}`

export async function openAramRunePanel(
  queueId: number,
  gameflow: { gameId?: number; id?: number; mapId?: number; suppressed?: unknown } | null,
): Promise<void> {
  lobbyHarness.transport.setState(LcuPaths.perks.pages, [MINE, PRESET])
  lobbyHarness.transport.setState(LcuPaths.perks.currentPage, MINE)
  lobbyHarness.transport.setState(LcuPaths.champSelect.session, createChampSelectSession({ queueId }))
  lobbyHarness.transport.setState(RUNES, [ARAM_PAGE])

  if (gameflow) {
    lobbyHarness.transport.setState(LcuPaths.gameflow.session, {
      gameData: { gameId: gameflow.gameId, queue: gameflow.id === undefined ? undefined : { id: gameflow.id } },
      map: { id: gameflow.mapId ?? 12, properties: { suppressRunesMasteriesPerks: gameflow.suppressed } },
    })
  } else {
    lobbyHarness.replies.set(LcuPaths.gameflow.session, 500)
  }

  await render(Panel)
}

export async function listEight(current: object): Promise<void> {
  lobbyHarness.transport.setState(LcuPaths.perks.styles, STYLES)
  lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN, EIGHT])
  lobbyHarness.transport.setState(LcuPaths.perks.currentPage, current)
  lobbyHarness.transport.setState(LcuPaths.champSelect.session, createChampSelectSession({}))
  lobbyHarness.transport.setState(RUNES, [ARAM_PAGE])

  // The client makes current what it's sent
  interceptRequest(async (next, { body, method, path }) => {
    const answer = await next(path, method, body)

    if (method === 'PUT' && path === LcuPaths.perks.currentPage && answer.status === 200) {
      lobbyHarness.transport.emitUpdate(path, body === 7 ? SEVEN : EIGHT)
    }

    return answer
  })

  await render(RunesOrPicksTab)
  await pressRadio('Eight')
}

export async function editEight(current: object): Promise<void> {
  await listEight(current)
  await click('Edit Eight')
}
