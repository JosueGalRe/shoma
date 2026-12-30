import { createSignal, For } from 'solid-js'

import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { Select } from '@shoma/ui/select'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

const gameTypes = [
  { label: 'All Random', value: 'all-random' },
  { label: 'ARAM: Mayhem', value: 'aram-mayhem' },
  { label: 'Blind Pick', value: 'blind-pick' },
  { label: 'Draft Mode', value: 'draft' },
  { label: 'Tournament Draft', value: 'tournament-draft' },
]

const lanes = [
  { icon: 'position-top', label: 'Top', value: 'TOP' },
  { icon: 'position-jungle', label: 'Jungle', value: 'JUNGLE' },
  { icon: 'position-middle', label: 'Middle', value: 'MIDDLE' },
  { icon: 'position-bottom', label: 'Bottom', value: 'BOTTOM' },
  { icon: 'position-support', label: 'Support', value: 'UTILITY' },
] as const

const spectatorOptions = ['Lobby only', 'Friends list only', 'All', 'None'] as const

const teamSizes = [1, 2, 3, 4, 5].map((size) => {
  return { label: String(size), value: String(size) }
})

// The Figma "Create Custom" screen: name, game type and team size, then its uppercase radio group
export function SelectShowcase() {
  const [name, setName] = createSignal("Sol's Game")
  const [gameType, setGameType] = createSignal<string | null>('blind-pick')
  const [teamSize, setTeamSize] = createSignal<string | null>(null)
  const [spectators, setSpectators] = createSignal('lobby only')
  const [lane, setLane] = createSignal<string | null>('TOP')

  return (
    <section {...attrs(styles.section)}>
      <h2 {...attrs(text.heading3, styles.heading)}>Select</h2>

      <div {...attrs(styles.screen)}>
        <TextField clearLabel="Clear" label="Name" value={name()} onValueChange={setName} />

        <Select label="Game type" options={gameTypes} value={gameType()} onValueChange={setGameType} />

        <Select
          error={teamSize() === null ? 'Pick a team size' : undefined}
          label="Team size"
          options={teamSizes}
          placeholder="Team size"
          value={teamSize()}
          onValueChange={setTeamSize}
        />

        <Select
          disabled
          label="Map type"
          options={[{ label: 'Howling Abyss', value: 'ha' }]}
          value="ha"
          onValueChange={() => {}}
        />

        {/* Figma "Dropdown Icon": a custom lobby player's lane, and none picked yet */}
        <div {...attrs(styles.row)}>
          <Select iconOnly aria-label="Position" options={lanes} value={lane()} onValueChange={setLane} />

          <Select iconOnly aria-label="Position" options={lanes} value={null} onValueChange={setLane} />
        </div>

        <RadioGroup aria-label="Allow spectators" value={spectators()} onValueChange={setSpectators}>
          <span {...attrs(text.marcellus13, styles.groupLabel)}>Allow spectators</span>

          <For each={spectatorOptions}>
            {(label) => {
              return <Radio label={label} style={styles.capsLabel} value={label.toLowerCase()} />
            }}
          </For>
        </RadioGroup>
      </div>
    </section>
  )
}

const styles = create({
  capsLabel: {
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
  },
  groupLabel: {
    color: color.textLabel,
    textTransform: 'uppercase',
  },
  heading: {
    margin: 0,
  },
  row: {
    display: 'flex',
    gap: 16,
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
    maxWidth: 364,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
  },
})
