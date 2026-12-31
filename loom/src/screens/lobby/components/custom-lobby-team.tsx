import { For, Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { Avatar } from '@shoma/ui/avatar'
import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Select } from '@shoma/ui/select'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useChampions } from '@/core/http/ddragon'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { ROLE_ICONS, ROLE_LABELS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'
import { resolveChampionIcon } from '@/lib/asset-resolver'

import type { CustomLobbyTeamProps } from './lobby-screen-types'
import type { CustomLobbySeat } from '@/core/lcu/parsers/custom-lobby'

const LANES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const

// Figma custom lobby "Players": a team's seats, its players and bots first and the rest Empty, a line between each.
// The first empty seat holds JOIN and ADD BOT
export function CustomLobbyTeam(props: CustomLobbyTeamProps) {
  const { t } = useTranslation()
  const championsQuery = useChampions()
  const champions = createMemo(() => {
    return readQueryData(championsQuery) ?? []
  })
  const laneOptions = createMemo(() => {
    return LANES.map((lane) => {
      return { icon: ROLE_ICONS[lane], label: t(ROLE_LABELS[lane]), value: lane }
    })
  })
  const seatIndices = createMemo(() => {
    return Array.from({ length: Math.max(props.size, props.seats.length) }, (_, index) => {
      return index
    })
  })

  function renderBotSeat(seat: () => CustomLobbySeat) {
    const name = () => {
      const { botChampionId } = seat()

      return (
        champions().find(({ id }) => {
          return id === botChampionId
        })?.name ?? seat().name
      )
    }
    const image = () => {
      const { botChampionId } = seat()

      return botChampionId === null ? undefined : resolveChampionIcon(botChampionId, champions())
    }

    return (
      <div {...attrs(styles.seat)}>
        <Avatar image={image()} name={name()} size="small" style={styles.avatar} />

        <span {...attrs(text.body1, styles.name)}>{name()}</span>

        <Show when={props.onRemoveBot && seat().botKey}>
          <IconButton
            aria-label={t('custom.removeBot', { name: name() })}
            disabled={props.actionsDisabled}
            onClick={() => {
              props.onRemoveBot?.(seat())
            }}
          >
            <Icon name="close" />
          </IconButton>
        </Show>
      </div>
    )
  }

  function renderHumanSeat(seat: () => CustomLobbySeat) {
    const member = () => {
      const { summonerId } = seat()

      return props.members.find((candidate) => {
        return candidate.summonerId === summonerId
      })
    }
    // As in the lobby, the game name without the #tag
    const name = () => {
      return (member()?.displayName ?? seat().name).split('#', 1)[0] || t('lobby.unknownSummoner')
    }
    const lane = () => {
      const { position } = seat()

      return LANES.find((candidate) => {
        return candidate === position
      })
    }

    return (
      <div {...attrs(styles.seat)}>
        <Avatar image={member()?.iconUrl ?? undefined} name={name()} size="small" style={styles.avatar} />

        <Show when={member()?.isLeader}>
          <Icon name="crown" size={14} style={styles.crown} />
        </Show>

        <span {...attrs(text.body1, styles.name)}>{name()}</span>

        <Show when={member()?.isLocalMember && props.onPickPosition}>
          <Select
            iconOnly
            aria-label={t('custom.position')}
            options={laneOptions()}
            placeholder={t('lobby.roles.unselected')}
            value={lane() ?? null}
            onValueChange={(value) => {
              props.onPickPosition?.(value)
            }}
          />
        </Show>
      </div>
    )
  }

  return (
    <section {...attrs(styles.team)}>
      <h2 {...attrs(text.body1, styles.title)}>{t('custom.team', { number: props.number })}</h2>

      <ul {...attrs(styles.seats)}>
        <For each={seatIndices()}>
          {(index) => {
            return (
              <li {...attrs(index > 0 && styles.divided)}>
                <Show
                  when={props.seats.at(index)}
                  fallback={
                    <div {...attrs(styles.seat)}>
                      <span {...attrs(text.body1, styles.name)}>{t('custom.empty')}</span>

                      <Show when={index === props.seats.length}>
                        <div {...attrs(styles.actions)}>
                          <Show when={props.onJoin}>
                            <Button
                              disabled={props.actionsDisabled}
                              size="medium"
                              variant="tertiary"
                              onClick={() => {
                                props.onJoin?.()
                              }}
                            >
                              {t('custom.join')}
                            </Button>
                          </Show>

                          <Show when={props.onAddBot}>
                            <Button
                              disabled={props.actionsDisabled}
                              size="medium"
                              variant="tertiary"
                              onClick={() => {
                                props.onAddBot?.()
                              }}
                            >
                              {t('custom.addBot')}
                            </Button>
                          </Show>
                        </div>
                      </Show>
                    </div>
                  }
                >
                  {(seat) => {
                    return (
                      <Show fallback={renderHumanSeat(seat)} when={seat().botChampionId !== null}>
                        {renderBotSeat(seat)}
                      </Show>
                    )
                  }}
                </Show>
              </li>
            )
          }}
        </For>
      </ul>
    </section>
  )
}

const styles = create({
  actions: {
    display: 'flex',
    flexShrink: 0,
    gap: 16,
  },
  avatar: {
    height: 40,
    width: 40,
  },
  crown: {
    color: color.leader,
  },
  // Figma: a line 8px under the seat above
  divided: {
    borderTopColor: color.primary,
    borderTopStyle: 'solid',
    borderTopWidth: 1,
    paddingBlockStart: 8,
  },
  // Takes the room the rest leaves and breaks in it: the scroll is as wide as what can't get narrower
  name: {
    flexBasis: 0,
    flexGrow: 1,
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  seat: {
    alignItems: 'center',
    display: 'flex',
    gap: 16,
  },
  seats: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    listStyle: 'none',
    margin: 0,
    padding: 0,
  },
  team: {
    backgroundColor: color.panel,
    borderColor: color.primary,
    borderStyle: 'solid',
    borderWidth: 1,
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 16,
  },
  title: {
    margin: 0,
  },
})
