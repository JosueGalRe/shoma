import { For } from '@solidjs/web'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { buildVotePips } from '../honor-utils'

export interface HonorVotePipsProps {
  honoredCount: number
  totalVotes: number
}

export function HonorVotePips(props: HonorVotePipsProps) {
  const { t } = useTranslation()

  const remaining = () => {
    return Math.max(0, props.totalVotes - props.honoredCount)
  }

  const pips = () => {
    return buildVotePips(props.totalVotes, props.honoredCount)
  }

  return (
    <div
      aria-label={t('honor.votesSummary', { remaining: remaining(), total: props.totalVotes })}
      role="status"
      {...attrs(styles.row)}
    >
      <For each={pips()}>
        {(available) => {
          return <span aria-hidden="true" {...attrs(styles.pip, available ? styles.available : styles.spent)} />
        }}
      </For>
    </div>
  )
}

const styles = create({
  available: {
    backgroundImage: `linear-gradient(135deg, ${color.borderStrong}, ${color.primary})`,
    borderColor: color.borderStrong,
    boxShadow: `0 0 10px ${color.primary}`,
  },
  pip: {
    borderStyle: 'solid',
    borderWidth: 1.5,
    height: 11,
    transform: 'rotate(45deg)',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '180ms' },
    transitionProperty: 'background-color, border-color, box-shadow, opacity',
    width: 11,
  },
  row: {
    alignItems: 'center',
    display: 'flex',
    gap: 12,
    justifyContent: 'center',
    paddingBlock: 4,
  },
  spent: {
    backgroundColor: 'transparent',
    borderColor: color.textMuted,
    opacity: 0.65,
  },
})
