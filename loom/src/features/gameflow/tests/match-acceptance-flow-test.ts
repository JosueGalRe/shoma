import { expect, test } from 'vitest'

import { resolveGameflowNavigation } from '../lib/resolve-gameflow-navigation'

test.each(['GameStart', 'InProgress', 'Reconnect'])('an active match leaves champ select at %s', (nextPhase) => {
  for (const previousPhase of ['ChampSelect', null, 'InProgress']) {
    const input = { nextPhase, previousPhase }

    expect(resolveGameflowNavigation({ ...input, pathname: '/connected/champ-select' })).toEqual({
      shouldNavigate: true,
      targetRoute: '/connected/lobby',
    })

    expect(resolveGameflowNavigation({ ...input, pathname: '/connected/lobby' }).shouldNavigate).toBe(false)
  }
})

test.each(['/connected/create-lobby', '/connected/quick-play', '/connected/select-position'])(
  'Back to %s cannot reopen lobby controls during GameStart',
  (pathname) => {
    expect(resolveGameflowNavigation({ nextPhase: 'GameStart', pathname, previousPhase: 'ChampSelect' })).toEqual({
      shouldNavigate: true,
      targetRoute: '/connected/lobby',
    })
  },
)

test('resolveGameflowNavigation follows the full match acceptance route flow', () => {
  let pathname = '/connected/lobby'
  let previousPhase: string | null = null
  const navigations: string[] = []

  for (const nextPhase of ['Lobby', 'Matchmaking', 'ReadyCheck', 'ChampSelect', 'Lobby']) {
    const navigation = resolveGameflowNavigation({ nextPhase, pathname, previousPhase })

    if (navigation.shouldNavigate && navigation.targetRoute) {
      navigations.push(navigation.targetRoute)
      pathname = navigation.targetRoute
    }

    previousPhase = nextPhase
  }

  expect(pathname).toBe('/connected/lobby')
  expect(navigations).toEqual(['/connected/champ-select', '/connected/lobby'])
})
