import { Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { createLcuQueryOptions, createSummonerByPuuidDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { ROLE_ICONS, ROLE_LABELS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'

import { resolveCandidateArt, resolveCandidateChampionName, resolveCandidateDisplayName } from '../honor-utils'

import type { HonorTeamKind } from '../honor-utils'
import type { ChampionSummary } from '@/core/http/ddragon'
import type { HonorCandidate } from '@/core/lcu/parsers/honor'

export interface HonorCandidateCardProps {
  candidate: HonorCandidate
  champions: readonly ChampionSummary[] | undefined
  disabled: boolean
  isHonored: boolean
  onHonor: (candidate: HonorCandidate, displayName: string) => void
  team: HonorTeamKind
}

export function HonorCandidateCard(props: HonorCandidateCardProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()

  const needsNameLookup = createMemo(() => {
    return !props.candidate.botPlayer && !props.candidate.gameName && !props.candidate.summonerName
  })

  const summonerQuery = useQuery(() => {
    const descriptor = createSummonerByPuuidDescriptor(props.candidate.puuid)

    return {
      ...createLcuQueryOptions(descriptor, transport()),
      enabled: transport() !== null && needsNameLookup(),
    }
  })

  const displayName = createMemo(() => {
    return resolveCandidateDisplayName(props.candidate, readQueryData(summonerQuery), props.champions)
  })

  const championName = createMemo(() => {
    return resolveCandidateChampionName(props.candidate, props.champions)
  })

  const artUrl = createMemo(() => {
    return resolveCandidateArt(props.candidate, props.champions)
  })

  const isCardDisabled = () => {
    return props.disabled || props.isHonored
  }

  return (
    <button
      aria-label={
        props.isHonored ? `${displayName()} — ${t('honor.honored')}` : t('honor.honorPlayer', { player: displayName() })
      }
      aria-pressed={props.isHonored ? 'true' : 'false'}
      disabled={isCardDisabled()}
      type="button"
      onClick={() => {
        if (!isCardDisabled()) {
          props.onHonor(props.candidate, displayName())
        }
      }}
      {...attrs(
        styles.card,
        props.team === 'ally' ? styles.allyBorder : styles.opponentBorder,
        props.isHonored && styles.honored,
        isCardDisabled() && !props.isHonored && styles.dimmed,
      )}
    >
      <Show when={artUrl()}>
        {(src) => {
          return <FadeImage alt="" src={src()} style={styles.art} />
        }}
      </Show>

      <span aria-hidden="true" {...attrs(styles.scrim)} />

      <Show when={props.candidate.role}>
        {(role) => {
          return (
            <span aria-label={t(ROLE_LABELS[role()])} {...attrs(styles.roleBadge)}>
              <Icon name={ROLE_ICONS[role()]} size={13} />
            </span>
          )
        }}
      </Show>

      <Show when={props.isHonored}>
        <span aria-hidden="true" {...attrs(styles.heartBadge)}>
          <Icon name="heart" size={13} />
        </span>
      </Show>

      <span {...attrs(styles.meta)}>
        <span {...attrs(text.body4, styles.playerName)}>{displayName()}</span>

        <Show when={championName() && championName() !== displayName()}>
          <span {...attrs(text.body4, styles.championName)}>{championName()}</span>
        </Show>
      </span>
    </button>
  )
}

const styles = create({
  allyBorder: {
    borderColor: color.primary,
  },
  art: {
    height: '100%',
    inset: 0,
    objectFit: 'cover',
    objectPosition: 'center 20%',
    position: 'absolute',
    width: '100%',
  },
  card: {
    aspectRatio: '4 / 3.4',
    backgroundColor: color.panel,
    borderRadius: 8,
    borderStyle: 'solid',
    borderWidth: 1.5,
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    minWidth: 0,
    outlineColor: { ':focus-visible': color.focusRing, default: 'transparent' },
    outlineOffset: 2,
    outlineStyle: 'solid',
    outlineWidth: 2,
    overflow: 'hidden',
    padding: 0,
    position: 'relative',
    textAlign: 'left',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '160ms' },
    transitionProperty: 'border-color, box-shadow, opacity, transform',
    width: '100%',
  },
  championName: {
    color: color.textSecondary,
    display: 'block',
    overflowWrap: 'anywhere',
  },
  dimmed: {
    cursor: 'default',
    opacity: 0.45,
  },
  heartBadge: {
    alignItems: 'center',
    backgroundColor: color.brand,
    borderRadius: 999,
    boxShadow: `0 2px 8px ${color.overlay}`,
    color: color.iconOnLight,
    display: 'flex',
    height: 24,
    justifyContent: 'center',
    position: 'absolute',
    right: 8,
    top: 8,
    width: 24,
    zIndex: 2,
  },
  honored: {
    borderColor: color.brand,
    boxShadow: `0 0 0 1px ${color.brand}, 0 0 14px ${color.glow}`,
    cursor: 'default',
  },
  meta: {
    bottom: 8,
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    insetInline: 10,
    position: 'absolute',
    zIndex: 2,
  },
  opponentBorder: {
    borderColor: color.danger,
  },
  playerName: {
    color: color.text,
    display: 'block',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  roleBadge: {
    alignItems: 'center',
    backgroundColor: color.artLabel,
    borderColor: color.border,
    borderRadius: 6,
    borderStyle: 'solid',
    borderWidth: 1,
    color: color.brand,
    display: 'flex',
    height: 22,
    justifyContent: 'center',
    left: 8,
    position: 'absolute',
    top: 8,
    width: 22,
    zIndex: 2,
  },
  scrim: {
    backgroundImage: `linear-gradient(180deg, ${color.artScrim} 0%, transparent 40%, ${color.overlay} 85%, ${color.background} 100%)`,
    inset: 0,
    pointerEvents: 'none',
    position: 'absolute',
    zIndex: 1,
  },
})
