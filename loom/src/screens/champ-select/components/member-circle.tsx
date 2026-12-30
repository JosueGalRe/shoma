import { Show } from '@solidjs/web'

import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { BRAVERY_CHAMPION_ID, championCircleUrl } from '@/features/champ-select/arena'

import { readChampion } from './champ-select-screen-utils'

import type { ChampSelectAction, ChampSelectMember } from '@/features/champ-select'

interface MemberCircleProps {
  actingActions: ReadonlyMap<number, ChampSelectAction>
  isEnemy: boolean
  isStacked: boolean
  member: ChampSelectMember
}

export function MemberCircle(props: MemberCircleProps) {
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

const styles = create({
  // Raised over its stacked neighbors, so the whole ring shows
  acting: {
    boxShadow: `0 0 0 2px ${color.text}`,
    zIndex: 1,
  },
  ally: {
    borderColor: color.info,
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
  enemy: {
    borderColor: color.tileBorder,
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
  stacked: {
    marginInlineStart: { '@media (max-width: 351px)': -16, default: -12 },
  },
})
