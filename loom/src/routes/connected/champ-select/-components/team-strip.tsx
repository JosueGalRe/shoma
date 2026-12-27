import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { screenFoot } from '@/components/layout/toast-feet'
import { readRole } from '@/core/lcu/parsers/lobby'
import { ARENA_SUBTEAMS, arenaSubteamIconUrl, BRAVERY_CHAMPION_ID, championCircleUrl } from '@/features/champ-select/arena'

import { groupBySubteam, readActingActions } from './champ-select-screen-utils'

import type { TeamStripProps } from './champ-select-screen-types'
import type { ChampSelectMember } from '@/features/champ-select'

function readChampion(member: ChampSelectMember) {
  return member.championId || member.championPickIntent || 0
}

// Figma "Teams Picks": both teams' champions as overlapping circles, the player's on the left; the arrow opens them as
// Two lists with each player's position (or champion, without positions) and name, over the screen, and ARAM's trade
// Button by each ally that can trade, filled while the player's request waits on them. A ring marks whoever the turn
// Waits on; while they ban, the client's ban mark covers the champion they hover to ban. The other team's circles stay
// Empty under it, since the LCU hides their bans until the reveal. Arena's rivals go by team, each with the client's icon
export function TeamStrip({ champSelect, onOpenChange, onTrade, open }: TeamStripProps) {
  const { t } = useTranslation()
  const actingActions = readActingActions(champSelect.session)
  const subteams = champSelect.subteamSize ? groupBySubteam(champSelect.enemyTeam, champSelect.subteamSize) : []

  function renderSubteamIcon(subteam: number) {
    const name = ARENA_SUBTEAMS[subteam]

    return name ? (
      <FadeImage alt={t(`champSelect.subteams.${name}`)} src={arenaSubteamIconUrl(name)} style={styles.subteamIcon} />
    ) : null
  }

  function readChampionName(championId: number) {
    return (
      champSelect.champions.find(({ id }) => {
        return id === championId
      })?.name ?? ''
    )
  }

  function renderCircle(member: ChampSelectMember, isEnemy: boolean, isStacked: boolean) {
    const acting = actingActions.get(member.cellId)
    const isBanning = acting?.type === 'ban'
    const championId = isBanning ? acting.championId : readChampion(member)

    return (
      <span
        key={member.cellId}
        {...props(styles.circle, isEnemy ? styles.enemy : styles.ally, isStacked && styles.stacked, acting && styles.acting)}
      >
        {championId > 0 || championId === BRAVERY_CHAMPION_ID ? (
          <span {...props(styles.art, (isBanning || member.championId === 0) && styles.intent)}>
            <FadeImage src={championCircleUrl(championId)} style={styles.image} />
          </span>
        ) : null}

        <span aria-hidden {...props(styles.banMark, !isBanning && styles.hidden)}>
          <Icon name="block" size={20} />
        </span>
      </span>
    )
  }

  function renderRow(member: ChampSelectMember, isEnemy: boolean) {
    const role = readRole(member.assignedPosition?.toUpperCase())
    const champion = readChampionName(readChampion(member))
    const label = role === 'UNSELECTED' ? champion : t(`lobby.roles.${role.toLowerCase()}`)
    const trade = champSelect.trades.find(({ cellId, state }) => {
      return cellId === member.cellId && (state === 'AVAILABLE' || state === 'SENT')
    })

    return (
      <li key={member.cellId} {...props(styles.row)}>
        {renderCircle(member, isEnemy, false)}

        <span {...props(text.body3, styles.names)}>
          {label ? <span {...props(styles.name, styles.position)}>{label}</span> : null}

          <span {...props(styles.name)}>{member.gameName || t('champSelect.hiddenSummoner')}</span>
        </span>

        {trade ? (
          <IconButton
            aria-label={t(trade.state === 'SENT' ? 'champSelect.trade.cancel' : 'champSelect.trade.ask', { champion })}
            style={styles.trade}
            variant={trade.state === 'SENT' ? 'filled' : 'default'}
            onClick={() => {
              onTrade(trade)
            }}
          >
            <Icon name="switch" />
          </IconButton>
        ) : null}
      </li>
    )
  }

  return (
    <div {...props(styles.root)}>
      <div ref={screenFoot} {...props(styles.panel, open && styles.panelOpen, open && subteams.length > 5 && styles.panelTall)}>
        <div aria-hidden={open} inert={open} {...props(styles.collapsed, open && styles.hidden)}>
          <span {...props(styles.stack)}>
            {champSelect.team.map((member) => {
              return renderCircle(member, false, true)
            })}
          </span>

          {subteams.length > 0 ? (
            <span {...props(styles.subteamIcons)}>
              {subteams.map(({ subteam }) => {
                return (
                  <span key={subteam} {...props(styles.collapsedSubteam)}>
                    {renderSubteamIcon(subteam)}
                  </span>
                )
              })}
            </span>
          ) : (
            <span {...props(styles.stack)}>
              {champSelect.enemyTeam.map((member) => {
                return renderCircle(member, true, true)
              })}
            </span>
          )}
        </div>

        <IconButton
          aria-expanded={open}
          aria-label={t(open ? 'champSelect.hideTeams' : 'champSelect.showTeams')}
          style={styles.toggle}
          onClick={() => {
            onOpenChange(!open)
          }}
        >
          <Icon name={open ? 'arrow-down' : 'arrow-up'} />
        </IconButton>

        <div inert={!open} {...props(styles.lists, !open && styles.hidden)}>
          <section {...props(styles.team)}>
            <h2 {...props(text.body3, styles.heading, styles.allyHeading)}>{t('champSelect.yourTeam')}</h2>

            <ul {...props(styles.members)}>
              {champSelect.team.map((member) => {
                return renderRow(member, false)
              })}
            </ul>
          </section>

          <section {...props(styles.team)}>
            <h2 {...props(text.body3, styles.heading, styles.enemyHeading)}>{t('champSelect.enemyTeam')}</h2>

            {subteams.length > 0 ? (
              <ul {...props(styles.members, styles.subteams)}>
                {subteams.map(({ members, subteam }) => {
                  return (
                    <li key={subteam} {...props(styles.row)}>
                      {renderSubteamIcon(subteam)}

                      {members.map((member) => {
                        return renderCircle(member, true, false)
                      })}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <ul {...props(styles.members)}>
                {champSelect.enemyTeam.map((member) => {
                  return renderRow(member, true)
                })}
              </ul>
            )}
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
