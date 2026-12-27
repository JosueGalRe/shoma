import { useEffect, useState } from 'react'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Loader } from '@shoma/ui/loader'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { Switch } from '@shoma/ui/switch'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { create, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { screenFoot } from '@/components/layout/toast-feet'
import { TopBar } from '@/components/layout/top-bar'
import { useSetLobbySubteam } from '@/core/lcu/lcu-mutations'
import { createLcuQueryOptions, lobbySessionDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { uiStoreSelectors, useUiStore } from '@/core/state/ui-store'
import { translateLcuError } from '@/features/diagnostics/eligibility-errors'
import { isMatchInProgress } from '@/features/gameflow/lib/resolve-gameflow-navigation'
import { useLobby } from '@/features/lobby'
import { LeaveLobbyModal } from '@/features/lobby/components/leave-lobby-modal'
import { useLobbyQueueArt } from '@/features/lobby/hooks/use-lobby-queue-art'
import { getQueueRestrictionMessage } from '@/features/lobby/utils/queue-restrictions'
import { getQuickPlayAction, lacksChampion } from '@/features/lobby/utils/quick-play-slots'
import { getModeNameKey, getModeRules } from '@/features/modes/mode-engine'
import { MULTITEAM_LOBBY_CONFIG } from '@/features/modes/multiteam-lobby'
import { useQueue } from '@/features/queue'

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
  const navigate = useNavigate()
  const { actionError, actions, isActionPending, isSettingPartyType, viewModel } = useLobby()
  const { estimatedTime, gameflowPhase, isGameflowLoading, isLowPriorityQueue, retryGameflowPhase, timer } = useQueue()
  const isInviteSheetOpen = useUiStore(uiStoreSelectors.isLobbyInviteOverlayOpen)
  const setLobbyInviteOverlayOpen = useUiStore(uiStoreSelectors.setLobbyInviteOverlayOpen)
  const { backgroundUrl, description, iconUrl } = useLobbyQueueArt(viewModel.queueId)
  const regalia = useLobbyRegalia(viewModel.members)
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false)
  // The member the owner opened the menu on, kept while it closes; which of the menu or its kick dialog is open
  const [menuMember, setMenuMember] = useState<LobbyMember | null>(null)
  const [openMenu, setOpenMenu] = useState<'kick' | 'sheet' | null>(null)
  const setLobbySubteam = useSetLobbySubteam()
  const toast = useToast()
  const lobby = useQuery(createLcuQueryOptions(lobbySessionDescriptor, useSharedLCUTransport())).data
  // A custom game's teams, which the party view doesn't hold
  const custom = lobby?.custom ?? null
  const partyId = lobby?.partyId ?? null

  // What was being asked in one lobby isn't about the next
  useEffect(() => {
    if (partyId === null) {
      return undefined
    }

    return () => {
      setLobbyInviteOverlayOpen(false)
      setIsLeaveModalOpen(false)
      setOpenMenu(null)
    }
  }, [partyId, setLobbyInviteOverlayOpen])

  // The party can arrive before the phase that makes it read-only. Keep a known phase during refetches.
  if (!gameflowPhase?.trim()) {
    return (
      <main {...props(styles.screen, styles.phaseStatus)}>
        {isGameflowLoading ? (
          <Loader aria-label={t('common.loading')} />
        ) : (
          <>
            <p role="alert" {...props(text.body2)}>
              {t('errors.generic')}
            </p>

            <Button size="medium" variant="tertiary" onClick={retryGameflowPhase}>
              {t('common.retry')}
            </Button>
          </>
        )}
      </main>
    )
  }

  if (isMatchInProgress(gameflowPhase)) {
    return <MatchStatusScreen message={t('lobby.matchInProgress')} />
  }

  if (gameflowPhase === 'WaitingForStats' || gameflowPhase === 'PreEndOfGame' || gameflowPhase === 'EndOfGame') {
    return <MatchEndedScreen />
  }

  if (!viewModel.hasLobby) {
    return <DashboardScreen />
  }

  const modeRules = getModeRules(viewModel.mode)
  const isSearching = viewModel.queueStatus.isSearching && gameflowPhase !== 'ReadyCheck'
  const translatedError = actionError ? translateLcuError(actionError) : null
  const isOpenParty = viewModel.partyType === 'open'
  const { isQuickPlay } = viewModel
  const isParty = viewModel.members.length > 1
  const localMember = viewModel.members.find((member) => {
    return member.isLocalMember
  })
  const quickPlayAction = isQuickPlay ? getQuickPlayAction(viewModel.members) : null
  // As in the client, the owner's tools are gone while searching; a member who left closes them
  const canManageMembers = viewModel.isOwner && !isSearching
  const shownMember =
    viewModel.members.find((member) => {
      return member.summonerId === menuMember?.summonerId
    }) ?? null
  const isMenuShown = canManageMembers && shownMember !== null
  // As in the client, what keeps the party out of matchmaking shows above the search
  const restrictionMessage = isSearching ? null : getQueueRestrictionMessage(viewModel.restrictions, localMember?.summonerId)
  const footerMessages: LobbyFooterMessage[] = []

  if (restrictionMessage) {
    footerMessages.push({ id: 'restriction', role: 'status', text: t(`lobby.restrictions.${restrictionMessage}`) })
  }

  if (actionError) {
    footerMessages.push({
      id: 'action-error',
      role: 'alert',
      text: t(translatedError?.messageKey ?? actionError, { defaultValue: actionError }),
    })
  }

  if (isLowPriorityQueue) {
    footerMessages.push({ id: 'low-priority', text: t('queue.lowPriority') })
  }

  function handleBack() {
    // As in the client, back is where the owner changes the mode; members can't, so for them it leaves the party
    if (viewModel.isOwner) {
      void navigate({ to: '/connected/create-lobby' })

      return
    }

    handleLeave()
  }

  function handleLeave() {
    // A custom game is set up by hand, so it asks even its only player
    if (isParty || custom) {
      setIsLeaveModalOpen(true)

      return
    }

    void actions.deleteLobby()
  }

  const leaveModal = (
    <LeaveLobbyModal
      open={isLeaveModalOpen}
      onLeave={() => {
        void actions.deleteLobby()
      }}
      onOpenChange={setIsLeaveModalOpen}
    />
  )

  function handleInvite() {
    setLobbyInviteOverlayOpen(true)
  }

  const inviteSheet = (
    <LobbyInviteSheet
      canInvite={viewModel.canInvite}
      members={viewModel.members}
      open={isInviteSheetOpen}
      onInviteFriends={(summonerIds) => {
        return actions.invitePlayersById(summonerIds)
      }}
      onInviteRiotId={(riotId) => {
        return actions.invitePlayer(riotId)
      }}
      onOpenChange={setLobbyInviteOverlayOpen}
      sentInvites={viewModel.sentInvites}
    />
  )

  if (custom) {
    return (
      <>
        <CustomLobby
          canInvite={viewModel.canInvite}
          isLeaving={isActionPending}
          isOwner={viewModel.isOwner}
          isSettingPartyType={isSettingPartyType}
          lobby={custom}
          members={viewModel.members}
          messages={footerMessages}
          partyType={viewModel.partyType}
          onBack={handleBack}
          onInvite={handleInvite}
          onLeave={handleLeave}
          onSetPartyType={(partyType) => {
            void actions.setPartyType(partyType)
          }}
        />

        {leaveModal}

        {inviteSheet}
      </>
    )
  }

  const isTakingBackReady = isQuickPlay && isParty && Boolean(localMember?.isQuickPlayReady)
  // Arena: the client's multiteam lobby, by the queue's entry in its table
  const multiteam = viewModel.queueId === null ? undefined : MULTITEAM_LOBBY_CONFIG[viewModel.queueId]
  const queueStatus = isSearching ? <LobbyQueueTimer estimatedTime={estimatedTime} iconUrl={iconUrl} time={timer} /> : undefined

  function handleOpenMember(member: LobbyMember) {
    setMenuMember(member)
    setOpenMenu('sheet')
  }

  function readCloseLabel() {
    return isTakingBackReady ? t('lobby.quickPlay.cancelReady') : t('lobby.leaveLobby')
  }

  // As in the client, a Swift Play party's X first takes back the player's ready, once out of the queue while searching
  async function handleClose() {
    if (isSearching) {
      const hasLeft = await actions.leaveQueue()

      if (hasLeft && isTakingBackReady) {
        await actions.cancelReady()
      }

      return
    }

    if (isTakingBackReady) {
      await actions.cancelReady()

      return
    }

    handleLeave()
  }

  // A Swift Play party readies up first; the leader's ready, once everyone else's is in, also finds the match
  function handleMainAction() {
    void (isQuickPlay && isParty ? actions.ready() : actions.joinQueue())
  }

  function readMainActionLabel() {
    if (quickPlayAction?.kind !== 'ready') {
      return t('queue.findMatch')
    }

    return quickPlayAction.playersReady > 0
      ? t('lobby.quickPlay.readyGroup', {
          playersReady: quickPlayAction.playersReady,
          totalPlayers: viewModel.members.length,
        })
      : t('lobby.quickPlay.ready')
  }

  function renderArchBottom() {
    if (isSearching || !viewModel.isOwner) {
      return null
    }

    return (
      <div {...props(styles.partyType)}>
        <Switch
          aria-label={t('lobby.openParty')}
          checked={isOpenParty}
          disabled={isSettingPartyType}
          icon={<Icon name="group" size={14} />}
          onCheckedChange={(checked) => {
            void actions.setPartyType(checked ? 'open' : 'closed')
          }}
        />

        <span aria-hidden {...props(text.marcellus11)}>
          {isOpenParty ? t('lobby.openParty') : t('lobby.closedParty')}
        </span>
      </div>
    )
  }

  return (
    <div {...props(styles.screen)}>
      <ScreenBackground image={backgroundUrl} />

      <TopBar
        backDisabled={isSearching}
        title={
          <LobbyTitle
            iconUrl={iconUrl}
            label={description ?? t(getModeNameKey(viewModel.mode))}
            onChangeMode={
              viewModel.isOwner && !isSearching
                ? () => {
                    void navigate({ to: '/connected/create-lobby' })
                  }
                : undefined
            }
          />
        }
        onBack={handleBack}
      />

      {multiteam ? (
        <LobbySubteams
          canInvite={viewModel.canInvite}
          config={multiteam}
          isOpenParty={isOpenParty}
          isSettingPartyType={isSettingPartyType}
          members={viewModel.members}
          queueStatus={queueStatus}
          onInvite={handleInvite}
          onMove={(subteamIndex, intraSubteamPosition) => {
            setLobbySubteam.mutate(
              { intraSubteamPosition, subteamIndex },
              {
                onError: () => {
                  toast.add({ title: t('errors.generic'), type: 'error' })
                },
              },
            )
          }}
          onOpenMember={canManageMembers ? handleOpenMember : undefined}
          onSetPartyType={
            viewModel.isOwner && !isSearching
              ? (partyType) => {
                  void actions.setPartyType(partyType)
                }
              : undefined
          }
        />
      ) : (
        <LobbyParty
          canInvite={viewModel.canInvite}
          members={viewModel.members}
          quickPlay={isQuickPlay}
          regalia={regalia}
          showRoles={viewModel.requiresRoles}
          size={modeRules.maxPartySize}
          onEditRoles={
            isSearching
              ? undefined
              : (slot) => {
                  void navigate({ search: { slot }, to: '/connected/select-position' })
                }
          }
          onEditQuickPlay={
            isSearching
              ? undefined
              : (option, part, slot) => {
                  if (lacksChampion(localMember?.quickPlaySlots, option, part)) {
                    toast.add({
                      title: t(
                        part === 'spells' ? 'lobby.quickPlay.championFirstSpells' : 'lobby.quickPlay.championFirstRunes',
                      ),
                      type: 'info',
                    })

                    return
                  }

                  void navigate({ search: { option, part, slot }, to: '/connected/quick-play' })
                }
          }
          queueStatus={queueStatus}
          onInvite={handleInvite}
          onOpenMember={canManageMembers ? handleOpenMember : undefined}
        >
          {renderArchBottom()}
        </LobbyParty>
      )}

      <footer ref={screenFoot} {...props(styles.footer)}>
        {/* Figma "Contador": IN QUEUE over QUIT. It rises over the arch's empty bottom instead of growing the footer, so
            Nothing above moves, and stays mounted to fade both ways */}
        <div
          ref={isSearching ? screenFoot : undefined}
          inert={!isSearching}
          {...props(styles.inQueue, isSearching && styles.inQueueShown)}
        >
          <Button disabled style={styles.mainAction}>
            {t('queue.inQueue')}
          </Button>
        </div>

        <LobbyFooterMessages messages={footerMessages} />

        {isSearching ? (
          <Button
            disabled={isActionPending}
            style={styles.mainAction}
            variant="secondary"
            onClick={() => {
              void handleClose()
            }}
          >
            {t('queue.quit')}
          </Button>
        ) : (
          <div {...props(styles.actions)}>
            {/* As in the client, the X beside the main button leaves the lobby */}
            <IconButton
              aria-label={readCloseLabel()}
              disabled={isActionPending}
              size="large"
              onClick={() => {
                void handleClose()
              }}
            >
              <Icon name="close" size={32} />
            </IconButton>

            <Button
              disabled={
                isActionPending ||
                Boolean(quickPlayAction?.disabled) ||
                (quickPlayAction?.kind !== 'ready' && !viewModel.canJoinQueue)
              }
              style={styles.mainAction}
              onClick={handleMainAction}
            >
              {readMainActionLabel()}
            </Button>
          </div>
        )}
      </footer>

      {leaveModal}

      <LobbyMemberSheet
        member={shownMember ?? menuMember}
        open={isMenuShown && openMenu === 'sheet'}
        onKick={() => {
          setOpenMenu('kick')
        }}
        onOpenChange={(open) => {
          setOpenMenu(open ? 'sheet' : null)
        }}
        onPromote={() => {
          setOpenMenu(null)

          if (shownMember) {
            void actions.promotePlayer(shownMember)
          }
        }}
        onSetInvitePrivilege={(allowed) => {
          setOpenMenu(null)

          if (shownMember) {
            void actions.setInvitePrivilege(shownMember, allowed)
          }
        }}
      />

      <LobbyKickModal
        name={(shownMember ?? menuMember)?.displayName ?? ''}
        open={isMenuShown && openMenu === 'kick'}
        onKick={() => {
          if (shownMember) {
            void actions.kickPlayer(shownMember)
          }
        }}
        onOpenChange={(open) => {
          setOpenMenu(open ? 'kick' : null)
        }}
      />

      {inviteSheet}
    </div>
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
