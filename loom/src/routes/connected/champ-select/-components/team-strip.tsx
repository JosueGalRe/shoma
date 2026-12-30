import { For, Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { screenFoot } from '@/components/layout/toast-feet'
import { useTranslation } from '@/i18n'

import { groupBySubteam, readActingActions } from './champ-select-screen-utils'
import { MemberCircle } from './member-circle'
import { MemberRow } from './member-row'
import { SubteamIcon } from './subteam-icon'

import type { TeamStripProps } from './champ-select-screen-types'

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
  allyHeading: {
    color: color.primary,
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
})
