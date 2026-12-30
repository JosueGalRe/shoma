import { createMemo, lazy, Loading, Match, Show, Switch } from 'solid-js'

import { AppShell } from '@/components/layout'
import { UpdatePrompt } from '@/components/update-prompt'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { isConnectedScreen, useNavigationStore } from '@/core/navigation'
import { usePwaUpdate } from '@/core/pwa/use-pwa-update'
import { useSocialDocked } from '@/features/social/hooks/use-social-docked'
import { useGlobalSessionReconnect } from '@/lib/reconnect-utils'

const ConnectScreenRoute = lazy(async () => {
  const mod = await import('@/routes/index/-route-component')

  return { default: mod.IndexRouteComponent }
})

const ConnectedShell = lazy(async () => {
  const mod = await import('@/routes/connected/-route-component')

  return { default: mod.ConnectedRouteComponent }
})

const LobbyScreen = lazy(async () => {
  const mod = await import('@/routes/connected/lobby/-route-component')

  return { default: mod.LobbyRouteComponent }
})

const CreateLobbyScreen = lazy(async () => {
  const mod = await import('@/routes/connected/create-lobby/-route-component')

  return { default: mod.CreateLobbyRouteComponent }
})

const SelectPositionScreen = lazy(async () => {
  const mod = await import('@/routes/connected/select-position/-route-component')

  return { default: mod.SelectPositionRouteComponent }
})

const QuickPlayScreen = lazy(async () => {
  const mod = await import('@/routes/connected/quick-play/-route-component')

  return { default: mod.QuickPlayRouteComponent }
})

const ChampSelectScreen = lazy(async () => {
  const mod = await import('@/routes/connected/champ-select/-route-component')

  return { default: mod.ChampSelectRouteComponent }
})

export function App() {
  useGlobalSessionReconnect()
  useLcuCacheClear()

  const { dismiss, needsRefresh, update } = usePwaUpdate()
  const navigation = useNavigationStore()
  const docked = useSocialDocked()
  const isConnected = createMemo(() => {
    return isConnectedScreen(navigation.screen)
  })

  return (
    <AppShell wide={isConnected() && docked()}>
      <Loading>
        <Show fallback={<ConnectScreenRoute />} when={isConnected()}>
          <ConnectedShell>
            <Loading>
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
