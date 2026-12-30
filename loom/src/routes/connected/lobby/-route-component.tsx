import { Match, Show, Switch as SolidSwitch } from '@solidjs/web'
import { createEffect, createMemo, createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Loader } from '@shoma/ui/loader'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { Switch } from '@shoma/ui/switch'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { screenFoot } from '@/components/layout/toast-feet'
import { TopBar } from '@/components/layout/top-bar'
import { useSetLobbySubteam } from '@/core/lcu/lcu-mutations'
import { createLcuQueryOptions, lobbySessionDescriptor } from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useUiStore } from '@/core/state/ui-store'
import { translateLcuError } from '@/features/diagnostics/eligibility-errors'
import { isMatchInProgress } from '@/features/gameflow/lib/resolve-gameflow-navigation'
import { useLobby } from '@/features/lobby'
import { LeaveLobbyModal } from '@/features/lobby/components/leave-lobby-modal'
import { useLobbyQueueArt } from '@/features/lobby/hooks/use-lobby-queue-art'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { getQueueRestrictionMessage } from '@/features/lobby/utils/queue-restrictions'
import { getQuickPlayAction, lacksChampion } from '@/features/lobby/utils/quick-play-slots'
import { getModeNameKey, getModeRules } from '@/features/modes/mode-engine'
import { MULTITEAM_LOBBY_CONFIG } from '@/features/modes/multiteam-lobby'
import { useQueue } from '@/features/queue'
import { useTranslation } from '@/i18n'

import { CustomLobby } from './-components/custom-lobby'
import { DashboardScreen } from './-components/dashboard-screen'
import { type LobbyFooterMessage, LobbyFooterMessages } from './-components/lobby-footer-messages'
import { LobbyInviteSheet } from './-components/lobby-invite-sheet'
import { LobbyKickModal } from './-components/lobby-kick-modal'
import { LobbyMemberSheet } from './-components/lobby-member-sheet'
import { LobbyParty } from './-components/lobby-party'
import { LobbyQueueTimer } from './-components/lobby-queue-timer'
import { LobbySubteams } from './-components/lobby-subteams'
import { LobbyTitle } from './-components/lobby-title'
import { MatchEndedScreen } from './-components/match-ended-screen'
import { MatchStatusScreen } from './-components/match-status-screen'
import { useLobbyRegalia } from './-hooks/use-lobby-regalia'

import type { LobbyMember } from '@/features/lobby/lobby-store'

// Figma lobby (Reclutamiento, Solo/Duo, Flex): the party over its map's art, and the search at the bottom
export function LobbyRouteComponent() {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const lobbyState = useLobby()
  const queue = useQueue()
  const ui = useUiStore()
  const queueArt = useLobbyQueueArt(() => {
    return lobbyState.viewModel.queueId
  })
  const regalia = useLobbyRegalia(() => {
    return lobbyState.viewModel.members
  })
  const [isLeaveModalOpen, setIsLeaveModalOpen] = createSignal(false)
  // The member the owner opened the menu on, kept while it closes; which of the menu or its kick dialog is open
  const [menuMember, setMenuMember] = createSignal<LobbyMember | null>(null)
  const [openMenu, setOpenMenu] = createSignal<'kick' | 'sheet' | null>(null)
  const setLobbySubteam = useSetLobbySubteam()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const lobbyQuery = useQuery(() => {
    return createLcuQueryOptions(lobbySessionDescriptor, transport())
  })
  const footRef = screenFoot()
  const inQueueFootRef = screenFoot()
  const [inQueueEl, setInQueueEl] = createSignal<HTMLDivElement | null>(null)

  const lobby = createMemo(() => {
    return readQueryData(lobbyQuery)
  })
  // A custom game's teams, which the party view doesn't hold
  const custom = createMemo(() => {
    return lobby()?.custom ?? null
  })
  const partyId = createMemo(() => {
    return lobby()?.partyId ?? null
  })

  // What was being asked in one lobby isn't about the next
  createEffect(partyId, (currentPartyId) => {
    if (currentPartyId === null) {
      return undefined
    }

    return () => {
      ui.setLobbyInviteOverlayOpen(false)
      setIsLeaveModalOpen(false)
      setOpenMenu(null)
    }
  })

  const modeRules = createMemo(() => {
    return getModeRules(lobbyState.viewModel.mode)
  })
  const isSearching = createMemo(() => {
    return lobbyState.viewModel.queueStatus.isSearching && queue.gameflowPhase !== 'ReadyCheck'
  })

  createEffect(
    () => {
      return isSearching() ? inQueueEl() : null
    },
    (el) => {
      inQueueFootRef(el)
    },
  )

  const isOpenParty = () => {
    return lobbyState.viewModel.partyType === 'open'
  }
  const isQuickPlay = () => {
    return lobbyState.viewModel.isQuickPlay
  }
  const isParty = () => {
    return lobbyState.viewModel.members.length > 1
  }
  const localMember = createMemo(() => {
    return lobbyState.viewModel.members.find((member) => {
      return member.isLocalMember
    })
  })
  const quickPlayAction = createMemo(() => {
    return isQuickPlay() ? getQuickPlayAction(lobbyState.viewModel.members) : null
  })
  // As in the client, the owner's tools are gone while searching; a member who left closes them
  const canManageMembers = () => {
    return lobbyState.viewModel.isOwner && !isSearching()
  }
  const shownMember = createMemo(() => {
    const targetId = menuMember()?.summonerId

    return (
      lobbyState.viewModel.members.find((member) => {
        return member.summonerId === targetId
      }) ?? null
    )
  })
  const isMenuShown = () => {
    return canManageMembers() && shownMember() !== null
  }
  const footerMessages = createMemo<LobbyFooterMessage[]>(() => {
    const messages: LobbyFooterMessage[] = []
    // As in the client, what keeps the party out of matchmaking shows above the search
    const restrictionMessage = isSearching()
      ? null
      : getQueueRestrictionMessage(lobbyState.viewModel.restrictions, localMember()?.summonerId)

    if (restrictionMessage) {
      messages.push({ id: 'restriction', role: 'status', text: t(`lobby.restrictions.${restrictionMessage}`) })
    }

    const { actionError } = lobbyState

    if (actionError) {
      const translatedError = translateLcuError(actionError)

      messages.push({
        id: 'action-error',
        role: 'alert',
        text: t(translatedError?.messageKey ?? actionError, { defaultValue: actionError }),
      })
    }

    if (queue.isLowPriorityQueue) {
      messages.push({ id: 'low-priority', text: t('queue.lowPriority') })
    }

    return messages
  })

  const isTakingBackReady = () => {
    return isQuickPlay() && isParty() && Boolean(localMember()?.isQuickPlayReady)
  }
  // Arena: the client's multiteam lobby, by the queue's entry in its table
  const multiteam = createMemo(() => {
    const { queueId } = lobbyState.viewModel

    return queueId === null ? undefined : MULTITEAM_LOBBY_CONFIG[queueId]
  })

  function handleBack() {
    // As in the client, back is where the owner changes the mode; members can't, so for them it leaves the party
    if (lobbyState.viewModel.isOwner) {
      navigation.pushScreen({ screen: 'create-lobby' })

      return
    }

    handleLeave()
  }

  function handleLeave() {
    // A custom game is set up by hand, so it asks even its only player
    if (isParty() || custom()) {
      setIsLeaveModalOpen(true)

      return
    }

    void lobbyState.actions.deleteLobby()
  }

  function handleInvite() {
    ui.setLobbyInviteOverlayOpen(true)
  }

  function handleOpenMember(member: LobbyMember) {
    setMenuMember(member)
    setOpenMenu('sheet')
  }

  function readCloseLabel() {
    return isTakingBackReady() ? t('lobby.quickPlay.cancelReady') : t('lobby.leaveLobby')
  }

  // As in the client, a Swift Play party's X first takes back the player's ready, once out of the queue while searching
  async function handleClose() {
    if (isSearching()) {
      const hasLeft = await lobbyState.actions.leaveQueue()

      if (hasLeft && isTakingBackReady()) {
        await lobbyState.actions.cancelReady()
      }

      return
    }

    if (isTakingBackReady()) {
      await lobbyState.actions.cancelReady()

      return
    }

    handleLeave()
  }

  // A Swift Play party readies up first; the leader's ready, once everyone else's is in, also finds the match
  function handleMainAction() {
    void (isQuickPlay() && isParty() ? lobbyState.actions.ready() : lobbyState.actions.joinQueue())
  }

  function readMainActionLabel() {
    const action = quickPlayAction()

    if (action?.kind !== 'ready') {
      return t('queue.findMatch')
    }

    return action.playersReady > 0
      ? t('lobby.quickPlay.readyGroup', {
          playersReady: action.playersReady,
          totalPlayers: lobbyState.viewModel.members.length,
        })
      : t('lobby.quickPlay.ready')
  }

  function renderQueueStatus() {
    return isSearching() ? (
      <LobbyQueueTimer estimatedTime={queue.estimatedTime} iconUrl={queueArt.iconUrl} time={queue.timer} />
    ) : undefined
  }

  return (
    <SolidSwitch
      fallback={
        <>
          <Show
            when={custom()}
            fallback={
              <div {...attrs(styles.screen)}>
                <ScreenBackground image={queueArt.backgroundUrl} />

                <TopBar
                  backDisabled={isSearching()}
                  title={
                    <LobbyTitle
                      iconUrl={queueArt.iconUrl}
                      label={queueArt.description ?? t(getModeNameKey(lobbyState.viewModel.mode))}
                      onChangeMode={
                        lobbyState.viewModel.isOwner && !isSearching()
                          ? () => {
                              navigation.pushScreen({ screen: 'create-lobby' })
                            }
                          : undefined
                      }
                    />
                  }
                  onBack={handleBack}
                />

                <Show
                  when={multiteam()}
                  fallback={
                    <LobbyParty
                      canInvite={lobbyState.viewModel.canInvite}
                      members={lobbyState.viewModel.members}
                      queueStatus={renderQueueStatus()}
                      quickPlay={isQuickPlay()}
                      regalia={regalia()}
                      showRoles={lobbyState.viewModel.requiresRoles}
                      size={modeRules().maxPartySize}
                      onEditQuickPlay={
                        isSearching()
                          ? undefined
                          : (option, part, slot) => {
                              if (lacksChampion(localMember()?.quickPlaySlots, option, part)) {
                                toast.add({
                                  title: t(
                                    part === 'spells'
                                      ? 'lobby.quickPlay.championFirstSpells'
                                      : 'lobby.quickPlay.championFirstRunes',
                                  ),
                                  type: 'info',
                                })

                                return
                              }

                              navigation.pushScreen({ option, part, screen: 'quick-play', slot: slot ?? 'first' })
                            }
                      }
                      onEditRoles={
                        isSearching()
                          ? undefined
                          : (slot) => {
                              navigation.pushScreen({ screen: 'select-position', slot })
                            }
                      }
                      onInvite={handleInvite}
                      onOpenMember={canManageMembers() ? handleOpenMember : undefined}
                    >
                      <Show when={!isSearching() && lobbyState.viewModel.isOwner}>
                        <div {...attrs(styles.partyType)}>
                          <Switch
                            aria-label={t('lobby.openParty')}
                            checked={isOpenParty()}
                            disabled={lobbyState.isSettingPartyType}
                            icon={<Icon name="group" size={14} />}
                            onCheckedChange={(checked) => {
                              void lobbyState.actions.setPartyType(checked ? 'open' : 'closed')
                            }}
                          />

                          <span aria-hidden="true" {...attrs(text.marcellus11)}>
                            {isOpenParty() ? t('lobby.openParty') : t('lobby.closedParty')}
                          </span>
                        </div>
                      </Show>
                    </LobbyParty>
                  }
                >
                  {(config) => {
                    return (
                      <LobbySubteams
                        canInvite={lobbyState.viewModel.canInvite}
                        config={config()}
                        isOpenParty={isOpenParty()}
                        isSettingPartyType={lobbyState.isSettingPartyType}
                        members={lobbyState.viewModel.members}
                        queueStatus={renderQueueStatus()}
                        onInvite={handleInvite}
                        onMove={(subteamIndex, intraSubteamPosition) => {
                          void setLobbySubteam.mutate({ intraSubteamPosition, subteamIndex }).catch(() => {
                            toast.add({ title: t('errors.generic'), type: 'error' })
                          })
                        }}
                        onOpenMember={canManageMembers() ? handleOpenMember : undefined}
                        onSetPartyType={
                          lobbyState.viewModel.isOwner && !isSearching()
                            ? (partyType) => {
                                void lobbyState.actions.setPartyType(partyType)
                              }
                            : undefined
                        }
                      />
                    )
                  }}
                </Show>

                <footer ref={footRef} {...attrs(styles.footer)}>
                  {/* Figma "Contador": IN QUEUE over QUIT. It rises over the arch's empty bottom instead of growing the footer, so
                      Nothing above moves, and stays mounted to fade both ways */}
                  <div
                    ref={setInQueueEl}
                    inert={!isSearching()}
                    {...attrs(styles.inQueue, isSearching() && styles.inQueueShown)}
                  >
                    <Button disabled style={styles.mainAction}>
                      {t('queue.inQueue')}
                    </Button>
                  </div>

                  <LobbyFooterMessages messages={footerMessages()} />

                  <Show
                    when={isSearching()}
                    fallback={
                      <div {...attrs(styles.actions)}>
                        {/* As in the client, the X beside the main button leaves the lobby */}
                        <IconButton
                          aria-label={readCloseLabel()}
                          disabled={lobbyState.isActionPending}
                          size="large"
                          onClick={() => {
                            void handleClose()
                          }}
                        >
                          <Icon name="close" size={32} />
                        </IconButton>

                        <Button
                          disabled={
                            lobbyState.isActionPending ||
                            Boolean(quickPlayAction()?.disabled) ||
                            (quickPlayAction()?.kind !== 'ready' && !lobbyState.viewModel.canJoinQueue)
                          }
                          style={styles.mainAction}
                          onClick={handleMainAction}
                        >
                          {readMainActionLabel()}
                        </Button>
                      </div>
                    }
                  >
                    <Button
                      disabled={lobbyState.isActionPending}
                      style={styles.mainAction}
                      variant="secondary"
                      onClick={() => {
                        void handleClose()
                      }}
                    >
                      {t('queue.quit')}
                    </Button>
                  </Show>
                </footer>

                <LobbyMemberSheet
                  member={shownMember() ?? menuMember()}
                  open={isMenuShown() && openMenu() === 'sheet'}
                  onKick={() => {
                    setOpenMenu('kick')
                  }}
                  onOpenChange={(open) => {
                    setOpenMenu(open ? 'sheet' : null)
                  }}
                  onPromote={() => {
                    const target = shownMember()

                    setOpenMenu(null)

                    if (target) {
                      void lobbyState.actions.promotePlayer(target)
                    }
                  }}
                  onSetInvitePrivilege={(allowed) => {
                    const target = shownMember()

                    setOpenMenu(null)

                    if (target) {
                      void lobbyState.actions.setInvitePrivilege(target, allowed)
                    }
                  }}
                />

                <LobbyKickModal
                  name={(shownMember() ?? menuMember())?.displayName ?? ''}
                  open={isMenuShown() && openMenu() === 'kick'}
                  onKick={() => {
                    const target = shownMember()

                    if (target) {
                      void lobbyState.actions.kickPlayer(target)
                    }
                  }}
                  onOpenChange={(open) => {
                    setOpenMenu(open ? 'kick' : null)
                  }}
                />
              </div>
            }
          >
            {(customLobby) => {
              return (
                <CustomLobby
                  canInvite={lobbyState.viewModel.canInvite}
                  isLeaving={lobbyState.isActionPending}
                  isOwner={lobbyState.viewModel.isOwner}
                  isSettingPartyType={lobbyState.isSettingPartyType}
                  lobby={customLobby()}
                  members={lobbyState.viewModel.members}
                  messages={footerMessages()}
                  partyType={lobbyState.viewModel.partyType}
                  onBack={handleBack}
                  onInvite={handleInvite}
                  onLeave={handleLeave}
                  onSetPartyType={(partyType) => {
                    void lobbyState.actions.setPartyType(partyType)
                  }}
                />
              )
            }}
          </Show>

          <LeaveLobbyModal
            open={isLeaveModalOpen()}
            onLeave={() => {
              void lobbyState.actions.deleteLobby()
            }}
            onOpenChange={setIsLeaveModalOpen}
          />

          <LobbyInviteSheet
            canInvite={lobbyState.viewModel.canInvite}
            members={lobbyState.viewModel.members}
            open={ui.isLobbyInviteOverlayOpen}
            sentInvites={lobbyState.viewModel.sentInvites}
            onInviteFriends={(summonerIds) => {
              return lobbyState.actions.invitePlayersById(summonerIds)
            }}
            onInviteRiotId={(riotId) => {
              return lobbyState.actions.invitePlayer(riotId)
            }}
            onOpenChange={(open) => {
              ui.setLobbyInviteOverlayOpen(open)
            }}
          />
        </>
      }
    >
      {/* The party can arrive before the phase that makes it read-only. Keep a known phase during refetches. */}
      <Match when={!queue.gameflowPhase?.trim()}>
        <main {...attrs(styles.screen, styles.phaseStatus)}>
          <Show
            when={queue.isGameflowLoading}
            fallback={
              <>
                <p role="alert" {...attrs(text.body2)}>
                  {t('errors.generic')}
                </p>

                <Button size="medium" variant="tertiary" onClick={queue.retryGameflowPhase}>
                  {t('common.retry')}
                </Button>
              </>
            }
          >
            <Loader aria-label={t('common.loading')} />
          </Show>
        </main>
      </Match>

      <Match when={isMatchInProgress(queue.gameflowPhase)}>
        <MatchStatusScreen message={t('lobby.matchInProgress')} />
      </Match>

      <Match
        when={
          queue.gameflowPhase === 'WaitingForStats' ||
          queue.gameflowPhase === 'PreEndOfGame' ||
          queue.gameflowPhase === 'EndOfGame'
        }
      >
        <MatchEndedScreen />
      </Match>

      <Match when={!lobbyState.viewModel.hasLobby}>
        <DashboardScreen />
      </Match>
    </SolidSwitch>
  )
}

const styles = create({
  actions: {
    display: 'flex',
    gap: 8,
  },
  // Figma "Bottom Action": over the arch's end, the button 24px in from the sides
  footer: {
    backgroundColor: color.background,
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    paddingBlock: 16,
    paddingInline: 24,
    position: 'relative',
  },
  inQueue: {
    backgroundColor: color.background,
    bottom: 'calc(100% - 6px)',
    display: 'flex',
    insetInline: 0,
    opacity: 0,
    paddingBlockStart: 16,
    paddingInline: 24,
    pointerEvents: 'none',
    position: 'absolute',
    transform: 'translateY(8px)',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'opacity, transform',
    transitionTimingFunction: 'ease-out',
  },
  inQueueShown: {
    opacity: 1,
    pointerEvents: 'auto',
    transform: 'none',
  },
  mainAction: {
    flexGrow: 1,
  },
  // The Figma sets it on the arch's panel; over a banner's ornament it brings a pill of that panel along, to stay readable
  partyType: {
    alignItems: 'center',
    backdropFilter: 'blur(6px)',
    backgroundColor: `color-mix(in srgb, ${color.panel} 85%, transparent)`,
    borderColor: color.border,
    borderRadius: 999,
    borderStyle: 'solid',
    borderWidth: 1,
    color: color.text,
    display: 'flex',
    gap: 8,
    marginBlock: 1,
    marginInline: 'auto',
    paddingBlock: 6,
    paddingInlineEnd: 14,
    paddingInlineStart: 6,
    textTransform: 'uppercase',
    width: 'fit-content',
  },
  phaseStatus: {
    alignItems: 'center',
    color: color.text,
    justifyContent: 'center',
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
})
