import { For } from '@solidjs/web'

import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'

interface TeamPreviewProps {
  readonly image: string
  readonly onOpenChange: (open: boolean) => void
  readonly open: boolean
}

const teams = [
  { label: 'allies', players: ['JosueGalRe', 'Solecito', 'Novex', 'Inferno', 'Linux'] },
  { label: 'enemies', players: ['Echo', 'Briar', 'Nightfall', 'Flash', 'Lunar'] },
] as const

const lanes = [
  { enemy: 'ashe', name: 'Bottom' },
  { ally: 'hwei', enemy: 'zed', name: 'Mid' },
  { ally: 'garen', enemy: 'viego', name: 'Top' },
  { ally: 'vi', enemy: 'lee-sin', name: 'Jungle' },
  { ally: 'blitzcrank', enemy: 'thresh', name: 'Support' },
] as const

export function TeamPreview(props: TeamPreviewProps) {
  const messages = useMessages()

  return (
    <div {...attrs(styles.strip)}>
      <div {...attrs(styles.panel, props.open && styles.open)}>
        <For each={teams}>
          {(team, index) => {
            const enemy = () => {
              return index() === 1
            }

            return (
              <div {...attrs(styles.team, enemy() && styles.enemy)}>
                <span {...attrs(text.body3, styles.label, !props.open && styles.hidden)}>{messages().loom[team.label]}</span>

                <div {...attrs(styles.members, !props.open && styles.stack)}>
                  <For each={lanes}>
                    {(lane, member) => {
                      const image = () => {
                        if (enemy()) {
                          return `/preview/${lane.enemy}.webp`
                        }

                        return 'ally' in lane ? `/preview/${lane.ally}.webp` : props.image
                      }

                      return (
                        <div {...attrs(styles.row, !props.open && styles.overlap)}>
                          <FadeImage src={image()} style={styles.portrait} />

                          <div {...attrs(text.body3, styles.name, !props.open && styles.hidden)}>
                            <span {...attrs(styles.lane)}>{messages().loom.lanes[lane.name]}</span>

                            <span>{team.players[member()]}</span>
                          </div>
                        </div>
                      )
                    }}
                  </For>
                </div>
              </div>
            )
          }}
        </For>

        <IconButton
          aria-expanded={props.open ? 'true' : 'false'}
          aria-label={props.open ? messages().loom.hide : messages().loom.show}
          style={styles.toggle}
          onClick={() => {
            props.onOpenChange(!props.open)
          }}
        >
          <Icon name={props.open ? 'arrow-down' : 'arrow-up'} />
        </IconButton>
      </div>
    </div>
  )
}

const styles = create({
  enemy: { color: color.tileBorder },
  hidden: { display: 'none' },
  label: { marginBottom: 4, marginTop: 40, textTransform: 'uppercase' },
  lane: { textTransform: 'uppercase' },
  members: { display: 'flex', flexDirection: 'column', gap: 4 },
  name: { color: color.text, display: 'grid', gap: 2 },
  open: { backgroundColor: color.teamsOverlay, transform: 'translateY(0)' },
  overlap: { marginInlineStart: -12 },
  panel: {
    alignItems: 'flex-start',
    backgroundColor: color.background,
    bottom: 0,
    display: 'flex',
    height: 285,
    insetInline: 0,
    justifyContent: 'space-between',
    paddingInline: 16,
    position: 'absolute',
    transform: 'translateY(237px)',
    transitionDuration: '200ms',
    transitionProperty: 'transform, background-color',
    transitionTimingFunction: 'ease-out',
  },
  portrait: { borderColor: 'currentColor', borderRadius: '50%', borderWidth: 1, height: 40, width: 40 },
  row: { alignItems: 'center', display: 'flex', gap: 6 },
  stack: { flexDirection: 'row', gap: 0, paddingInlineStart: 12 },
  strip: { clipPath: 'inset(-237px 0 0)', flexShrink: 0, height: 48, position: 'relative' },
  team: { color: color.primary, display: 'flex', flexDirection: 'column', marginTop: 4 },
  toggle: { left: '50%', position: 'absolute', top: 4, transform: 'translateX(-50%)' },
})
