import { For, Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { screenFoot } from '@/components/layout/toast-feet'
import { readRole } from '@/core/lcu/parsers/lobby'
import { ARENA_SUBTEAMS, arenaSubteamIconUrl, BRAVERY_CHAMPION_ID, championCircleUrl } from '@/features/champ-select/arena'
import { useTranslation } from '@/i18n'

import { groupBySubteam, readActingActions } from './champ-select-screen-utils'

import type { TeamStripProps } from './champ-select-screen-types'
import type { ChampSelectTrade } from '@/core/lcu/parsers/champ-select'
import type { ChampSelectAction, ChampSelectMember, UseChampSelectResult } from '@/features/champ-select'

function readChampion(member: ChampSelectMember) {
  return member.championId || member.championPickIntent || 0
}

function SubteamIcon(props: { subteam: number }) {
  const { t } = useTranslation()
  const name = () => {
    return ARENA_SUBTEAMS[props.subteam]
  }

  return (
    <Show when={name()}>
      {(subteamName) => {
        return (
          <FadeImage
            alt={t(`champSelect.subteams.${subteamName()}`)}
            src={arenaSubteamIconUrl(subteamName())}
            style={styles.subteamIcon}
          />
        )
      }}
    </Show>
  )
}

function MemberCircle(props: {
  actingActions: ReadonlyMap<number, ChampSelectAction>
  isEnemy: boolean
  isStacked: boolean
  member: ChampSelectMember
}) {
  const acting = () => {
    return props.actingActions.get(props.member.cellId)
  }
  const isBanning = () => {
    return acting()?.type === 'ban'
  }
  const championId = () => {
    const currentActing = acting()

    return currentActing?.type === 'ban' ? currentActing.championId : readChampion(props.member)
  }

  return (
    <span
      {...attrs(
        styles.circle,
        props.isEnemy ? styles.enemy : styles.ally,
        props.isStacked && styles.stacked,
        Boolean(acting()) && styles.acting,
      )}
    >
      <Show when={championId() > 0 || championId() === BRAVERY_CHAMPION_ID}>
        <span {...attrs(styles.art, (isBanning() || props.member.championId === 0) && styles.intent)}>
          <FadeImage src={championCircleUrl(championId())} style={styles.image} />
        </span>
      </Show>

      <span aria-hidden="true" {...attrs(styles.banMark, !isBanning() && styles.hidden)}>
        <Icon name="block" size={20} />
      </span>
    </span>
  )
}

function MemberRow(props: {
  actingActions: ReadonlyMap<number, ChampSelectAction>
  champSelect: UseChampSelectResult
  isEnemy: boolean
  member: ChampSelectMember
  onTrade: (trade: ChampSelectTrade) => void
}) {
  const { t } = useTranslation()
  const role = () => {
    return readRole(props.member.assignedPosition?.toUpperCase())
  }
  const champion = () => {
    const id = readChampion(props.member)

    return (
      props.champSelect.champions.find((each) => {
        return each.id === id
      })?.name ?? ''
    )
  }
  const label = () => {
    const currentRole = role()

    return currentRole === 'UNSELECTED' ? champion() : t(`lobby.roles.${currentRole.toLowerCase()}`)
  }
  const trade = () => {
    return props.champSelect.trades.find(({ cellId, state }) => {
      return cellId === props.member.cellId && (state === 'AVAILABLE' || state === 'SENT')
    })
  }

  return (
    <li {...attrs(styles.row)}>
      <MemberCircle actingActions={props.actingActions} isEnemy={props.isEnemy} isStacked={false} member={props.member} />

      <span {...attrs(text.body3, styles.names)}>
        <Show when={label()}>
          {(currentLabel) => {
            return <span {...attrs(styles.name, styles.position)}>{currentLabel()}</span>
          }}
        </Show>

        <span {...attrs(styles.name)}>{props.member.gameName || t('champSelect.hiddenSummoner')}</span>
      </span>

      <Show when={trade()}>
        {(currentTrade) => {
          return (
            <IconButton
              aria-label={t(currentTrade().state === 'SENT' ? 'champSelect.trade.cancel' : 'champSelect.trade.ask', {
                champion: champion(),
              })}
              style={styles.trade}
              variant={currentTrade().state === 'SENT' ? 'filled' : 'default'}
              onClick={() => {
                props.onTrade(currentTrade())
              }}
            >
              <Icon name="switch" />
            </IconButton>
          )
        }}
      </Show>
    </li>
  )
}

// Figma "Teams Picks": both teams' champions as overlapping circles, the player's on the left; the arrow opens them as
// Two lists with each player's position (or champion, without positions) and name, over the screen, and ARAM's trade
// Button by each ally that can trade, filled while the player's request waits on them. A ring marks whoever the turn
// Waits on; while they ban, the client's ban mark covers the champion they hover to ban. The other team's circles stay
// Empty under it, since the LCU hides their bans until the reveal. Arena's rivals go by team, each with the client's icon
export function TeamStrip(props: TeamStripProps) {
  const { t } = useTranslation()
  const footRef = screenFoot()
  const actingActions = createMemo(() => {
    return readActingActions(props.champSelect.session)
  })
  const subteams = createMemo(() => {
    return props.champSelect.subteamSize ? groupBySubteam(props.champSelect.enemyTeam, props.champSelect.subteamSize) : []
  })

  return (
    <div {...attrs(styles.root)}>
      <div
        ref={footRef}
        {...attrs(styles.panel, props.open && styles.panelOpen, props.open && subteams().length > 5 && styles.panelTall)}
      >
        <div
          aria-hidden={props.open ? 'true' : 'false'}
          inert={props.open}
          {...attrs(styles.collapsed, props.open && styles.hidden)}
        >
          <span {...attrs(styles.stack)}>
            <For each={props.champSelect.team}>
              {(member) => {
                return <MemberCircle isStacked actingActions={actingActions()} isEnemy={false} member={member} />
              }}
            </For>
          </span>

          <Show
            when={subteams().length > 0}
            fallback={
              <span {...attrs(styles.stack)}>
                <For each={props.champSelect.enemyTeam}>
                  {(member) => {
                    return <MemberCircle isEnemy isStacked actingActions={actingActions()} member={member} />
                  }}
                </For>
              </span>
            }
          >
            <span {...attrs(styles.subteamIcons)}>
              <For each={subteams()}>
                {(entry) => {
                  return (
                    <span {...attrs(styles.collapsedSubteam)}>
                      <SubteamIcon subteam={entry.subteam} />
                    </span>
                  )
                }}
              </For>
            </span>
          </Show>
        </div>

        <IconButton
          aria-expanded={props.open ? 'true' : 'false'}
          aria-label={t(props.open ? 'champSelect.hideTeams' : 'champSelect.showTeams')}
          style={styles.toggle}
          onClick={() => {
            props.onOpenChange(!props.open)
          }}
        >
          <Icon name={props.open ? 'arrow-down' : 'arrow-up'} />
        </IconButton>

        <div inert={!props.open} {...attrs(styles.lists, !props.open && styles.hidden)}>
          <section {...attrs(styles.team)}>
            <h2 {...attrs(text.body3, styles.heading, styles.allyHeading)}>{t('champSelect.yourTeam')}</h2>

            <ul {...attrs(styles.members)}>
              <For each={props.champSelect.team}>
                {(member) => {
                  return (
                    <MemberRow
                      actingActions={actingActions()}
                      champSelect={props.champSelect}
                      isEnemy={false}
                      member={member}
                      onTrade={props.onTrade}
                    />
                  )
                }}
              </For>
            </ul>
          </section>

          <section {...attrs(styles.team)}>
            <h2 {...attrs(text.body3, styles.heading, styles.enemyHeading)}>{t('champSelect.enemyTeam')}</h2>

            <Show
              when={subteams().length > 0}
              fallback={
                <ul {...attrs(styles.members)}>
                  <For each={props.champSelect.enemyTeam}>
                    {(member) => {
                      return (
                        <MemberRow
                          isEnemy
                          actingActions={actingActions()}
                          champSelect={props.champSelect}
                          member={member}
                          onTrade={props.onTrade}
                        />
                      )
                    }}
                  </For>
                </ul>
              }
            >
              <ul {...attrs(styles.members, styles.subteams)}>
                <For each={subteams()}>
                  {(entry) => {
                    return (
                      <li {...attrs(styles.row)}>
                        <SubteamIcon subteam={entry.subteam} />

                        <For each={entry.members}>
                          {(member) => {
                            return <MemberCircle isEnemy actingActions={actingActions()} isStacked={false} member={member} />
                          }}
                        </For>
                      </li>
                    )
                  }}
                </For>
              </ul>
            </Show>
          </section>
        </div>
      </div>
    </div>
  )
}

const OPEN_HEIGHT = 285

const styles = create({
  // Raised over its stacked neighbors, so the whole ring shows
  acting: {
    boxShadow: `0 0 0 2px ${color.text}`,
    zIndex: 1,
  },
  ally: {
    borderColor: color.info,
  },
  allyHeading: {
    color: color.primary,
  },
  art: {
    display: 'block',
    height: '100%',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  // The client's ban icon, over the dimmed champion being banned or the empty circle
  banMark: {
    alignItems: 'center',
    color: color.text,
    display: 'flex',
    inset: 0,
    justifyContent: 'center',
    position: 'absolute',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  // Figma: 40px circles with a 1px edge, blue for the team and shimmer for the enemy
  circle: {
    backgroundColor: color.background,
    borderRadius: '50%',
    borderStyle: 'solid',
    borderWidth: 1,
    boxShadow: `0 0 0 0 ${color.text}`,
    boxSizing: 'border-box',
    display: 'block',
    flexShrink: 0,
    height: 40,
    overflow: 'hidden',
    position: 'relative',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'box-shadow',
    width: 40,
  },
  collapsed: {
    alignItems: 'center',
    display: 'flex',
    height: 48,
    inset: 0,
    justifyContent: 'space-between',
    paddingInline: 4,
    position: 'absolute',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  // Takes its icon's size until seven of them have to share the strip's half
  collapsedSubteam: {
    minWidth: 0,
  },
  enemy: {
    borderColor: color.tileBorder,
  },
  enemyHeading: {
    color: color.control,
  },
  heading: {
    margin: 0,
    textTransform: 'uppercase',
  },
  hidden: {
    opacity: 0,
    pointerEvents: 'none',
  },
  image: {
    display: 'block',
    height: '100%',
    objectFit: 'cover',
    width: '100%',
  },
  // A teammate's declared champion, not locked yet
  intent: {
    opacity: 0.5,
  },
  lists: {
    display: 'flex',
    inset: 0,
    justifyContent: 'space-between',
    paddingBlockStart: 44,
    paddingInline: 16,
    position: 'absolute',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  members: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    listStyle: 'none',
    margin: 0,
    padding: 0,
  },
  name: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // Takes the row's room, so the trade buttons line up at the column's edge
  names: {
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minWidth: 0,
  },
  // Grows over the screen from the strip's place; the strip's own height stays, so nothing under it moves
  panel: {
    backgroundColor: color.background,
    bottom: 0,
    height: 48,
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'height, background-color',
    transitionTimingFunction: 'ease-out',
  },
  panelOpen: {
    backgroundColor: color.teamsOverlay,
    height: OPEN_HEIGHT,
  },
  // Arena 2v2's seven rival teams, every one in view where the screen has room; the list scrolls where it doesn't
  panelTall: {
    height: 'min(384px, 60dvh)',
  },
  position: {
    textTransform: 'uppercase',
  },
  root: {
    flexShrink: 0,
    height: 48,
    position: 'relative',
    zIndex: 1,
  },
  row: {
    alignItems: 'center',
    display: 'flex',
    gap: 4,
  },
  // Figma: the circles overlap by 12; the stack makes room for the first one's pull. By 16 where five of them would reach
  // The arrow in the middle
  stack: {
    display: 'flex',
    paddingInlineStart: { '@media (max-width: 351px)': 16, default: 12 },
  },
  stacked: {
    marginInlineStart: { '@media (max-width: 351px)': -16, default: -12 },
  },
  // Figma Arena: each rival team's icon at its row's start
  subteamIcon: {
    aspectRatio: '1',
    flexShrink: 0,
    height: 'auto',
    maxWidth: '100%',
    width: 28,
  },
  // Up to the arrow in the middle: its 20px half and 4 more
  subteamIcons: {
    display: 'flex',
    gap: 2,
    maxWidth: 'calc(50% - 24px)',
  },
  subteams: {
    minHeight: 0,
    overflowY: 'auto',
  },
  team: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    width: '48%',
  },
  toggle: {
    left: '50%',
    position: 'absolute',
    top: 4,
    transform: 'translateX(-50%)',
    zIndex: 1,
  },
  trade: {
    flexShrink: 0,
  },
})
