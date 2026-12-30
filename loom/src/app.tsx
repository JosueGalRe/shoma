import { createEffect, createMemo, lazy, Loading, Match, Show, Switch } from 'solid-js'

import { AppShell } from '@/components/layout'
import { ScreenFallback } from '@/components/screen-fallback'
import { UpdatePrompt } from '@/components/update-prompt'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { isConnectedScreen, useNavigationStore } from '@/core/navigation'
import { usePwaUpdate } from '@/core/pwa/use-pwa-update'
import { useRelayStore } from '@/core/state/relay-store'
import { useSocialDocked } from '@/features/social/hooks/use-social-docked'
import { useGlobalSessionReconnect } from '@/lib/reconnect-utils'

const ConnectScreenRoute = lazy(async () => {
  const mod = await import('@/routes/index/-route-component')

  return { default: mod.IndexRouteComponent }
})

const ConnectedShell = lazy(
  () => {
    return import('@/screens/connected/connected-shell')
  },
  { export: 'ConnectedShell' },
)

const LobbyScreen = lazy(
  () => {
    return import('@/screens/lobby/lobby-screen')
  },
  { export: 'LobbyScreen' },
)

const CreateLobbyScreen = lazy(
  () => {
    return import('@/screens/create-lobby/create-lobby-screen')
  },
  { export: 'CreateLobbyScreen' },
)

const SelectPositionScreen = lazy(
  () => {
    return import('@/screens/select-position/select-position-screen')
  },
  { export: 'SelectPositionScreen' },
)

const QuickPlayScreen = lazy(
  () => {
    return import('@/screens/quick-play/quick-play-screen')
  },
  { export: 'QuickPlayScreen' },
)

const ChampSelectScreen = lazy(
  () => {
    return import('@/screens/champ-select/champ-select-screen')
  },
  { export: 'ChampSelectScreen' },
)

export function App() {
  useGlobalSessionReconnect()
  useLcuCacheClear()

  const { dismiss, needsRefresh, update } = usePwaUpdate()
  const navigation = useNavigationStore()
  const relay = useRelayStore()
  const docked = useSocialDocked()
  const isConnected = createMemo(() => {
    return isConnectedScreen(navigation.screen)
  })
  const shouldPreloadShell = createMemo(() => {
    return isConnected() || relay.status === 'connecting'
  })

  // Warm the connected shell and lobby chunks while the relay handshake is in flight
  createEffect(shouldPreloadShell, (preload) => {
    if (!preload) {
      return
    }

    void ConnectedShell.preload()
    void LobbyScreen.preload()
  })

  // Once connected, warm sibling connected screens so ViewTransitions and screen swaps resolve without waiting
  createEffect(isConnected, (connected) => {
    if (!connected) {
      return
    }

    void CreateLobbyScreen.preload()
    void SelectPositionScreen.preload()
    void QuickPlayScreen.preload()
    void ChampSelectScreen.preload()
  })

  return (
    <AppShell wide={isConnected() && docked()}>
      <Loading fallback={<ScreenFallback />} on={isConnected()}>
        <Show fallback={<ConnectScreenRoute />} when={isConnected()}>
          <ConnectedShell>
            <Loading fallback={<ScreenFallback />} on={navigation.screen.screen}>
              <Switch fallback={<LobbyScreen />}>
                <Match when={navigation.screen.screen === 'lobby'}>
                  <LobbyScreen />
                </Match>

                <Match when={navigation.screen.screen === 'create-lobby'}>
                  <CreateLobbyScreen />
                </Match>

                <Match when={navigation.screen.screen === 'select-position'}>
                  <SelectPositionScreen />
                </Match>

                <Match when={navigation.screen.screen === 'quick-play'}>
                  <QuickPlayScreen />
                </Match>

                <Match when={navigation.screen.screen === 'champ-select'}>
                  <ChampSelectScreen />
                </Match>
              </Switch>
            </Loading>
          </ConnectedShell>
        </Show>
      </Loading>

      <UpdatePrompt open={needsRefresh()} onDismiss={dismiss} onUpdate={update} />
    </AppShell>
  )
}
