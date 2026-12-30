import { For, Show } from '@solidjs/web'
import { createMemo, createSignal, onCleanup } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { toast } from '@shoma/ui/tokens/toast.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { screenFoot } from '@/components/layout/toast-feet'
import { TopBar } from '@/components/layout/top-bar'
import { useChangeRole } from '@/core/lcu/lcu-mutations'
import { createLcuQueryOptions, type LobbySession, lobbySessionDescriptor } from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useMutation, useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useLobby } from '@/features/lobby'
import { PositionOption } from '@/features/lobby/components/position-option'
import { useLobbySelector } from '@/features/lobby/hooks/use-lobby-selector'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { normalizeRankedRoles, rankedRolesToPreferences } from '@/features/lobby/utils/compute-ranked-role-preferences'
import { assignRolePreference, isRolePairComplete, type RoleSlot } from '@/features/lobby/utils/compute-role-preferences'
import { JADE_RANKED_SOLO_QUEUE_ID } from '@/features/modes/mode-engine'
import { useTranslation } from '@/i18n'

import type { LobbyRole, LobbyRolePreferences } from '@/features/lobby/lobby-store'
import type { LcuLobbyPositionPreferencesBody } from '@shoma/protocol-contract'

const POSITIONS: LobbyRole[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY', 'FILL']

// Whose lobby, in which queue, with which positions
function readRolesKey(lobby: LobbySession | null): string {
  const local = lobby?.members.find((member) => {
    return member.isLocalMember
  })

  return JSON.stringify([
    lobby?.partyId,
    lobby?.localSummonerId,
    lobby?.queueId,
    local?.firstPositionPreference,
    local?.secondPositionPreference,
    local?.thirdPositionPreference,
    local?.fourthPositionPreference,
    local?.fifthPositionPreference,
  ])
}

// Figma "Select Position": the local player's primary and secondary positions, sent on confirm. A pick lands in the
// Slot of the tile that opened the screen, as in the client, then moves on to the other slot while that one is empty
export function SelectPositionRouteComponent() {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const footRef = screenFoot()
  const lobbyState = useLobby()
  const transport = useSharedLCUTransport()
  const lobbyQuery = useQuery(() => {
    return createLcuQueryOptions(lobbySessionDescriptor, transport())
  })
  const lobby = createMemo(() => {
    return readQueryData(lobbyQuery) ?? null
  })
  const selector = useLobbySelector({ selector: 'requiresRoles' })
  const rolesKey = createMemo(() => {
    return readRolesKey(lobby())
  })
  const openedSlot = createMemo<RoleSlot>(() => {
    return navigation.screen.screen === 'select-position' ? navigation.screen.slot : 'first'
  })
  const changeRole = useChangeRole()
  const lifetime = new AbortController()

  onCleanup(() => {
    lifetime.abort()
  })

  const savePreferences = useMutation<
    void,
    Error,
    { asked: LobbySession | null; preferences: LcuLobbyPositionPreferencesBody }
  >(() => {
    return {
      mutationFn: ({ asked, preferences }) => {
        return selector.save({
          asked,
          readKey: readRolesKey,
          send: (writeAllowed) => {
            return writeAllowed(() => {
              return changeRole.mutate(preferences)
            })
          },
          signal: lifetime.signal,
        })
      },
      networkMode: 'always',
    }
  })

  // Changed from elsewhere: what was picked over the old ones is for no others
  const resetKey = createMemo<string>((previous) => {
    const key = rolesKey()

    if (previous === undefined) {
      return key
    }

    return savePreferences.isPending ? previous : key
  })
  const [picked, setPicked] = createSignal<Pick<LobbyRolePreferences, 'first' | 'second'> | undefined>(() => {
    resetKey()

    return undefined
  })
  const [slot, setSlot] = createSignal<RoleSlot>(() => {
    resetKey()

    return openedSlot()
  })
  const pair = createMemo(() => {
    return picked() ?? lobbyState.viewModel.rolePreferences
  })

  function goToLobby() {
    if (lifetime.signal.aborted) {
      return
    }

    lifetime.abort()
    navigation.goBack({ screen: 'lobby' })
  }

  function handleConfirm() {
    const currentPair = pair()
    const currentViewModel = lobbyState.viewModel
    // Jade ranked ranks all five positions: the picked two lead and the rest keep their order
    const preferences: LobbyRolePreferences =
      currentViewModel.queueId === JADE_RANKED_SOLO_QUEUE_ID && currentPair.first !== 'FILL'
        ? rankedRolesToPreferences(normalizeRankedRoles({ ...currentViewModel.rolePreferences, ...currentPair }))
        : { first: currentPair.first, second: currentPair.second }

    void savePreferences
      .mutate({
        asked: lobby(),
        preferences: {
          fifthPreference: preferences.fifth,
          firstPreference: preferences.first,
          fourthPreference: preferences.fourth,
          secondPreference: preferences.second,
          thirdPreference: preferences.third,
        },
      })
      .then(goToLobby, () => {
        return undefined
      })
  }

  function handlePick(role: LobbyRole) {
    const currentSlot = slot()
    const next = assignRolePreference(pair(), currentSlot, role)
    const other: RoleSlot = currentSlot === 'first' ? 'second' : 'first'

    setPicked(next)

    if (next.first !== 'FILL' && next[other] === 'UNSELECTED') {
      setSlot(other)
    }
  }

  function readPriority(role: LobbyRole) {
    const currentPair = pair()

    if (role === currentPair.first) {
      return 'primary'
    }

    return role === currentPair.second ? 'secondary' : null
  }

  return (
    <Show when={selector.isOffered}>
      <div {...attrs(styles.screen)}>
        <ScreenBackground />

        <TopBar onBack={goToLobby} />

        <main {...attrs(styles.content)}>
          <div {...attrs(styles.heading)}>
            <h1 {...attrs(text.heading2, styles.title)}>{t('lobby.selectPosition')}</h1>

            <p aria-live="polite" {...attrs(text.body3, styles.slot)}>
              {t(slot() === 'first' ? 'lobby.primaryRole' : 'lobby.secondaryRole')}
            </p>
          </div>

          <div {...attrs(styles.grid)}>
            <For each={POSITIONS}>
              {(role) => {
                return (
                  <PositionOption
                    priority={readPriority(role)}
                    role={role}
                    onToggle={() => {
                      handlePick(role)
                    }}
                  />
                )
              }}
            </For>
          </div>
        </main>

        <footer ref={footRef} {...attrs(styles.footer)}>
          <Show when={savePreferences.isError}>
            <p role="alert" {...attrs(text.body4, styles.error)}>
              {t('lobby.errors.changeRoleFailed')}
            </p>
          </Show>

          <Button disabled={!isRolePairComplete(pair()) || savePreferences.isPending} onClick={handleConfirm}>
            {t('createLobby.confirm')}
          </Button>
        </footer>
      </div>
    </Show>
  )
}

const styles = create({
  content: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 32,
    minHeight: 0,
    overflowY: 'auto',
    paddingBlock: 16,
    paddingInline: 24,
  },
  error: {
    color: color.danger,
    margin: 0,
    textAlign: 'center',
  },
  // Figma "Bottom Action", with the lobby's 16px under the button so it doesn't move between the screens
  footer: {
    backgroundColor: color.background,
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: 10,
    paddingBlock: 16,
    paddingInline: 24,
  },
  grid: {
    display: 'grid',
    gap: 16,
    gridTemplateColumns: '1fr 1fr',
    // To scroll the last ones above a toast
    marginBlockEnd: toast.room,
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'margin-block-end',
    transitionTimingFunction: 'ease-out',
  },
  heading: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
  slot: {
    color: color.textSecondary,
    margin: 0,
    textTransform: 'uppercase',
  },
  title: {
    color: color.text,
    margin: 0,
  },
})
