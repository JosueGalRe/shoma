import { For, Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { Switch } from '@shoma/ui/switch'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'

import { screenFoot } from '@/components/layout/toast-feet'
import { TopBar } from '@/components/layout/top-bar'
import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import {
  useAddCustomBot,
  useJoinCustomTeam,
  useRemoveCustomBot,
  useSetCustomPosition,
  useStartCustomGame,
} from '@/core/lcu/lcu-mutations'
import { isCustomStartRejected } from '@/core/lcu/parsers/custom-lobby'
import {
  createLcuQueryOptions,
  customAvailableBotsDescriptor,
  gameMapsDescriptor,
  recommendedChampionPositionsDescriptor,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { PRACTICE_TOOL_LOBBY } from '@/features/lobby/create-lobby-utils'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { useTranslation } from '@/i18n'

import { CustomLobbyTeam } from './custom-lobby-team'
import { getCustomGameTypeKey, pickCustomBot } from './custom-lobby-utils'
import { LobbyFooterMessages } from './lobby-footer-messages'

import type { CustomLobbyProps } from './lobby-screen-types'

const TEAMS = ['TEAM1', 'TEAM2'] as const

// Figma "Personalizada" lobby (451:22600): the game's name over its map, team size and pick, the party's
// Open/Closed switch, and the two teams to join or fill with bots before the owner starts it
export function CustomLobby(props: CustomLobbyProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const footRef = screenFoot()
  const transport = useSharedLCUTransport()
  const mapsQuery = useQuery(() => {
    return createLcuQueryOptions(gameMapsDescriptor, transport())
  })
  const botsQuery = useQuery(() => {
    return createLcuQueryOptions(customAvailableBotsDescriptor, transport())
  })
  const positionsQuery = useQuery(() => {
    return createLcuQueryOptions(recommendedChampionPositionsDescriptor, transport())
  })
  const addBot = useAddCustomBot()
  const removeBot = useRemoveCustomBot()
  const joinTeam = useJoinCustomTeam()
  const setPosition = useSetCustomPosition()
  const startGame = useStartCustomGame()

  const maps = createMemo(() => {
    return readQueryData(mapsQuery) ?? []
  })
  const bots = createMemo(() => {
    return readQueryData(botsQuery) ?? []
  })
  const positions = createMemo(() => {
    return readQueryData(positionsQuery) ?? {}
  })
  // The client finds a custom game's art by its map and mode
  const map = createMemo(() => {
    return maps().find(({ gameMode, id }) => {
      return id === props.lobby.mapId && gameMode === props.lobby.gameMode
    })
  })
  const icon = () => {
    return map()?.assets['game-select-icon-active']
  }
  const background = () => {
    return map()?.assets['gameflow-background']
  }
  const title = () => {
    const practice = PRACTICE_TOOL_LOBBY.customGameLobby

    return props.lobby.gameMode === practice.configuration.gameMode && props.lobby.name === practice.lobbyName
      ? t('createLobby.practiceTool')
      : props.lobby.name
  }
  const details = createMemo(() => {
    const gameTypeKey = getCustomGameTypeKey(props.lobby.mutatorName)

    return [map()?.name, `${props.lobby.teamSize}v${props.lobby.teamSize}`, gameTypeKey ? t(gameTypeKey) : undefined].filter(
      (detail): detail is string => {
        return detail !== undefined
      },
    )
  })
  const localSummonerId = createMemo(() => {
    return props.members.find(({ isLocalMember }) => {
      return isLocalMember
    })?.summonerId
  })
  const isOpenParty = () => {
    return props.partyType === 'open'
  }
  // As in the client, the teams are closed once it starts, until champ select takes over
  const isStarting = () => {
    return startGame.isPending || startGame.isSuccess
  }
  const isActing = () => {
    return addBot.isPending || removeBot.isPending || joinTeam.isPending || isStarting() || props.isLeaving
  }
  const seatCount = () => {
    return props.lobby.teams[0].length + props.lobby.teams[1].length
  }
  // As in the client, a player's lane only counts on Summoner's Rift
  const hasLanes = () => {
    return props.lobby.gameMode === 'CLASSIC'
  }

  function showError() {
    toast.add({ title: t('errors.generic'), type: 'error' })
  }

  function handleStartGame() {
    void startGame.mutate().then((result) => {
      if (isCustomStartRejected(result)) {
        startGame.reset()
        showError()
      }
    }, showError)
  }

  return (
    <div {...attrs(styles.screen)}>
      <ScreenBackground image={background() ? communityDragonGameDataUrl(background() ?? '') : undefined} />

      <TopBar onBack={props.onBack} />

      <header {...attrs(styles.title)}>
        <Show when={icon()}>
          {(iconPath) => {
            return <img alt="" draggable="false" src={communityDragonGameDataUrl(iconPath())} {...attrs(styles.icon)} />
          }}
        </Show>

        <div {...attrs(styles.titleText)}>
          <h1 {...attrs(text.heading1, styles.name)}>{title()}</h1>

          <p {...attrs(text.body2, styles.details)}>
            <For each={details()}>
              {(detail) => {
                return (
                  <span {...attrs(styles.gameDetail)}>
                    <span aria-hidden="true" {...attrs(styles.dot, styles.gapDot)} />

                    {detail}
                  </span>
                )
              }}
            </For>
          </p>
        </div>
      </header>

      <ScrollArea contentStyle={styles.body} style={styles.scroll}>
        <div {...attrs(styles.party)}>
          <Show when={props.isOwner}>
            <Switch
              aria-label={t('lobby.openParty')}
              checked={isOpenParty()}
              disabled={props.isSettingPartyType}
              icon={<Icon name="group" size={14} />}
              onCheckedChange={(checked) => {
                props.onSetPartyType(checked ? 'open' : 'closed')
              }}
            />
          </Show>

          <span {...attrs(text.marcellus11, styles.detail)}>
            {isOpenParty() ? t('lobby.openParty') : t('lobby.closedParty')}

            <span aria-hidden="true" {...attrs(styles.dot)} />

            {`${seatCount()}/${props.lobby.teamSize * 2}`}
          </span>

          <IconButton
            aria-label={t('lobby.invitePlayer')}
            disabled={!props.canInvite || isStarting()}
            size="small"
            style={styles.invite}
            onClick={props.onInvite}
          >
            <Icon name="add-friend" />
          </IconButton>
        </div>

        <For each={TEAMS}>
          {(team, index) => {
            const seats = () => {
              return props.lobby.teams[index()] ?? []
            }
            const hasRoom = () => {
              return seats().length < props.lobby.teamSize
            }
            const isLocalTeam = () => {
              const localId = localSummonerId()

              return seats().some(({ summonerId }) => {
                return summonerId === localId
              })
            }

            return (
              <CustomLobbyTeam
                actionsDisabled={isActing()}
                members={props.members}
                number={index() + 1}
                seats={seats()}
                size={props.lobby.teamSize}
                onAddBot={
                  props.isOwner && hasRoom() && bots().length > 0
                    ? () => {
                        const bot = pickCustomBot({ bots: bots(), positions: positions(), team: seats() })

                        if (bot) {
                          void addBot.mutate({ ...bot, team: index() === 0 ? '100' : '200' }).catch(showError)
                        }
                      }
                    : undefined
                }
                onJoin={
                  !isLocalTeam() && hasRoom()
                    ? () => {
                        void joinTeam.mutate(team).catch(showError)
                      }
                    : undefined
                }
                onPickPosition={
                  hasLanes()
                    ? (position) => {
                        void setPosition.mutate(position).catch(showError)
                      }
                    : undefined
                }
                onRemoveBot={
                  props.isOwner
                    ? ({ botKey }) => {
                        if (botKey) {
                          void removeBot.mutate({ ...botKey, team: index() === 0 ? '100' : '200' }).catch(showError)
                        }
                      }
                    : undefined
                }
              />
            )
          }}
        </For>
      </ScrollArea>

      <footer ref={footRef} {...attrs(styles.footer)}>
        <LobbyFooterMessages messages={props.messages} />

        <div {...attrs(styles.actions)}>
          {/* As in the other lobbies, the X beside the main button leaves */}
          <IconButton aria-label={t('lobby.leaveLobby')} disabled={props.isLeaving} size="large" onClick={props.onLeave}>
            <Icon name="close" size={32} />
          </IconButton>

          <Button disabled={!props.isOwner || isActing()} style={styles.start} onClick={handleStartGame}>
            {t('custom.startGame')}
          </Button>
        </div>
      </footer>
    </div>
  )
}

const styles = create({
  actions: {
    display: 'flex',
    gap: 8,
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
    paddingBlock: 16,
    paddingInline: 22,
  },
  detail: {
    alignItems: 'center',
    display: 'flex',
    gap: 8,
  },
  // Each detail's dot is in the gap before it, so the clipping hides the one of whichever starts a line
  details: {
    columnGap: 20,
    display: 'flex',
    flexWrap: 'wrap',
    margin: 0,
    opacity: 0.8,
    overflow: 'hidden',
    rowGap: 8,
    textTransform: 'uppercase',
  },
  dot: {
    backgroundColor: 'currentColor',
    borderRadius: '50%',
    flexShrink: 0,
    height: 4,
    width: 4,
  },
  // Figma "Bottom Action": the button across, 24px in from the sides
  footer: {
    backgroundColor: color.background,
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    paddingBlock: 16,
    paddingInline: 24,
  },
  gameDetail: {
    position: 'relative',
  },
  gapDot: {
    left: -12,
    position: 'absolute',
    top: 'calc(50% - 2px)',
  },
  icon: {
    flexShrink: 0,
    height: 40,
    objectFit: 'contain',
    width: 40,
  },
  invite: {
    marginInlineStart: 'auto',
  },
  name: {
    margin: 0,
    overflowWrap: 'anywhere',
    textTransform: 'uppercase',
  },
  party: {
    alignItems: 'center',
    color: color.text,
    display: 'flex',
    gap: 8,
    paddingBlock: 8,
    textTransform: 'uppercase',
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
  scroll: {
    flexGrow: 1,
  },
  start: {
    flexGrow: 1,
  },
  title: {
    color: color.text,
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    paddingInline: 24,
  },
  titleText: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    minWidth: 0,
  },
})
