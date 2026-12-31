import { createEffect, createMemo, Errored, lazy, Loading, Match, Show, Switch } from 'solid-js'

import { AppShell } from '@/components/layout'
import { ScreenFallback } from '@/components/screen-fallback'
import { UpdatePrompt } from '@/components/update-prompt'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { isConnectedScreen, useNavigationStore } from '@/core/navigation'
import { PwaUpdateContext } from '@/core/pwa/pwa-update-context'
import { usePwaUpdate } from '@/core/pwa/use-pwa-update'
import { useUpdateSafety } from '@/core/pwa/use-update-safety'
import { useRelayStore } from '@/core/state/relay-store'
import { useSocialDocked } from '@/features/social/hooks/use-social-docked'
import { useGlobalSessionReconnect } from '@/lib/reconnect-utils'
import { ConnectScreen } from '@/screens/connect/connect-screen'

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

  const pwa = usePwaUpdate(useUpdateSafety())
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

    void Promise.all([ConnectedShell.preload(), LobbyScreen.preload()]).catch(pwa.preloadFailed)
  })

  // Once connected, warm sibling connected screens so ViewTransitions and screen swaps resolve without waiting
  createEffect(isConnected, (connected) => {
    if (!connected) {
      return
    }

    void Promise.all([
      CreateLobbyScreen.preload(),
      SelectPositionScreen.preload(),
      QuickPlayScreen.preload(),
      ChampSelectScreen.preload(),
    ]).catch(pwa.preloadFailed)
  })

  return (
    <PwaUpdateContext value={pwa}>
      <AppShell wide={isConnected() && docked()}>
        <Errored
          fallback={(error, reset) => {
            if (!pwa.isPreloadError(error())) {
              throw error()
            }

            return <ScreenFallback retry={reset} />
          }}
        >
          <Loading fallback={<ScreenFallback />} on={isConnected()}>
            <Show fallback={<ConnectScreen />} when={isConnected()}>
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
        </Errored>

        <UpdatePrompt
          failed={pwa.failed()}
          loadError={pwa.loadError()}
          open={pwa.needsRefresh()}
          updating={pwa.updating()}
          onDismiss={pwa.dismiss}
          onUpdate={pwa.update}
        />
      </AppShell>
    </PwaUpdateContext>
  )
}
