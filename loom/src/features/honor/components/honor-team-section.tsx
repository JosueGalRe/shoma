import { For } from '@solidjs/web'

import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { HonorCandidateCard } from './honor-candidate-card'

import type { HonorTeamKind } from '../honor-utils'
import type { ChampionSummary } from '@/core/http/ddragon'
import type { HonorCandidate } from '@/core/lcu/parsers/honor'

export interface HonorTeamSectionProps {
  candidates: readonly HonorCandidate[]
  champions: readonly ChampionSummary[] | undefined
  disabled: boolean
  honoredPuuids: ReadonlySet<string>
  label: string
  onHonor: (candidate: HonorCandidate, displayName: string) => void
  team: HonorTeamKind
}

export function HonorTeamSection(props: HonorTeamSectionProps) {
  return (
    <section aria-label={props.label} {...attrs(styles.section)}>
      <h2 {...attrs(text.marcellus11, styles.heading, props.team === 'ally' ? styles.allyHeading : styles.opponentHeading)}>
        <span aria-hidden="true" {...attrs(styles.dot)} />

        <span>{props.label}</span>
      </h2>

      <div {...attrs(styles.grid)}>
        <For each={props.candidates}>
          {(candidate) => {
            return (
              <HonorCandidateCard
                candidate={candidate}
                champions={props.champions}
                disabled={props.disabled}
                isHonored={props.honoredPuuids.has(candidate.puuid)}
                team={props.team}
                onHonor={props.onHonor}
              />
            )
          }}
        </For>
      </div>
    </section>
  )
}

const styles = create({
  allyHeading: {
    color: color.textAction,
  },
  dot: {
    backgroundColor: 'currentColor',
    borderRadius: 999,
    flexShrink: 0,
    height: 6,
    width: 6,
  },
  grid: {
    display: 'grid',
    gap: 10,
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  },
  heading: {
    alignItems: 'center',
    display: 'flex',
    gap: 8,
    letterSpacing: '0.1em',
    margin: 0,
    textTransform: 'uppercase',
  },
  opponentHeading: {
    color: color.danger,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
})
