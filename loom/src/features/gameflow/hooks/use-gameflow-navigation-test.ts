import { describe, expect, test } from 'vitest'

import { resolveGameflowNavigation } from '../lib/resolve-gameflow-navigation'

describe('resolveGameflowNavigation', () => {
  test('does not navigate when Matchmaking transitions to ReadyCheck', () => {
    expect(
      resolveGameflowNavigation({
        nextPhase: 'ReadyCheck',
        pathname: '/connected/lobby',
        previousPhase: 'Matchmaking',
      }),
    ).toEqual({ shouldNavigate: false, targetRoute: null })
  })

  test('navigates to lobby when ChampSelect transitions to Lobby', () => {
    expect(
      resolveGameflowNavigation({
        nextPhase: 'Lobby',
        pathname: '/connected/champ-select',
        previousPhase: 'ChampSelect',
      }),
    ).toEqual({ shouldNavigate: true, targetRoute: '/connected/lobby' })
  })

  test('does not navigate when already on the target route', () => {
    expect(
      resolveGameflowNavigation({
        nextPhase: 'Lobby',
        pathname: '/connected/lobby',
        previousPhase: 'ChampSelect',
      }),
    ).toEqual({ shouldNavigate: false, targetRoute: null })
  })

  test('does not navigate from a non-gameflow connected route', () => {
    expect(
      resolveGameflowNavigation({
        nextPhase: 'ChampSelect',
        pathname: '/connected/settings',
        previousPhase: 'ReadyCheck',
      }),
    ).toEqual({ shouldNavigate: false, targetRoute: null })
  })

  test("leaves the lobby's screens open through the lobby's own phases", () => {
    expect(
      resolveGameflowNavigation({
        nextPhase: 'Matchmaking',
        pathname: '/connected/select-position',
        previousPhase: 'Lobby',
      }),
    ).toEqual({ shouldNavigate: false, targetRoute: null })
  })

  test('does not navigate for an invalid phase string', () => {
    expect(
      resolveGameflowNavigation({
        nextPhase: 'PostGame',
        pathname: '/connected/lobby',
        previousPhase: 'Lobby',
      }),
    ).toEqual({ shouldNavigate: false, targetRoute: null })
  })

  test('stays on the lobby when the client skips champ select', () => {
    expect(
      resolveGameflowNavigation({
        nextPhase: 'ChampSelect',
        pathname: '/connected/lobby',
        previousPhase: 'ReadyCheck',
        skipsChampSelect: true,
      }),
    ).toEqual({ shouldNavigate: false, targetRoute: null })
  })

  test('does not navigate when Lobby transitions to Matchmaking', () => {
    expect(
      resolveGameflowNavigation({
        nextPhase: 'Matchmaking',
        pathname: '/connected/lobby',
        previousPhase: 'Lobby',
      }),
    ).toEqual({ shouldNavigate: false, targetRoute: null })
  })

  test.each(['/connected/create-lobby', '/connected/quick-play', '/connected/select-position'])(
    'leaves %s for champ select when Back gets to it later, unless the client skips it',
    (pathname) => {
      const back = { nextPhase: 'ChampSelect', pathname, previousPhase: 'ChampSelect' }

      expect(resolveGameflowNavigation(back)).toEqual({ shouldNavigate: true, targetRoute: '/connected/champ-select' })

      expect(resolveGameflowNavigation({ ...back, skipsChampSelect: true })).toEqual({
        shouldNavigate: false,
        targetRoute: null,
      })

      // The lobby itself stays, for who left champ select with Back
      expect(resolveGameflowNavigation({ ...back, pathname: '/connected/lobby' })).toEqual({
        shouldNavigate: false,
        targetRoute: null,
      })
    },
  )
})
