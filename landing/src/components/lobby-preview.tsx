import { For, Show } from '@solidjs/web'

import { Button } from '@shoma/ui/button'
import { Chip } from '@shoma/ui/chip'
import { Icon } from '@shoma/ui/icon'
import { Stepper } from '@shoma/ui/stepper'
import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import type { PhoneScene } from './loom-phone-preview'

interface LobbyPreviewProps {
  readonly onSceneChange: (scene: PhoneScene) => void
  readonly queued: boolean
}

const party = [
  { icon: 'position-middle', name: 'JosueGalRe', roles: 'Mid · Top · Party Leader' },
  { icon: 'position-jungle', name: 'Kira', roles: 'Jungle · Fill · Ready' },
] as const

export function LobbyPreview(props: LobbyPreviewProps) {
  return (
    <>
      <div {...attrs(styles.topBar)}>
        <span {...attrs(styles.wordmark)}>Sho’ma</span>

        <Chip style={styles.chip}>{props.queued ? 'In queue' : 'Connected'}</Chip>
      </div>

      <Show
        when={!props.queued}
        fallback={
          <div {...attrs(styles.queue)}>
            <span {...attrs(styles.kicker)}>Ranked Solo/Duo</span>

            <span {...attrs(styles.clock)}>00:42</span>

            <span {...attrs(styles.estimate)}>Estimated 01:30 · Finding match</span>
          </div>
        }
      >
        <div {...attrs(styles.mode)}>
          <span {...attrs(styles.kicker)}>Summoner’s Rift · 5v5</span>

          <span {...attrs(styles.title)}>Ranked Solo/Duo</span>
        </div>

        <div {...attrs(styles.party)}>
          <For each={party}>
            {(player, index) => {
              return (
                <div {...attrs(styles.row, index() === 0 && styles.leader)}>
                  <span {...attrs(styles.badge)}>
                    <Icon name={player.icon} size={16} />
                  </span>

                  <div {...attrs(styles.player)}>
                    <span {...attrs(styles.name)}>{player.name}</span>

                    <span {...attrs(styles.roles)}>{player.roles}</span>
                  </div>
                </div>
              )
            }}
          </For>

          <div {...attrs(styles.row, styles.invite)}>
            <Icon name="add" size={15} />

            <span>Invite a friend from Social</span>
          </div>
        </div>
      </Show>

      <div {...attrs(styles.actions)}>
        <Stepper aria-label="Session progress" step={props.queued ? 2 : 1} steps={3} />

        <Show
          when={props.queued}
          fallback={
            <Button
              style={styles.button}
              onClick={() => {
                props.onSceneChange('queue')
              }}
            >
              Find match
            </Button>
          }
        >
          <Button disabled style={styles.button}>
            In queue
          </Button>

          <Button
            style={styles.button}
            variant="secondary"
            onClick={() => {
              props.onSceneChange('lobby')
            }}
          >
            Quit
          </Button>
        </Show>
      </div>
    </>
  )
}

const styles = create({
  actions: { display: 'flex', flexDirection: 'column', gap: 10, marginTop: 'auto' },
  badge: {
    alignItems: 'center',
    backgroundColor: 'rgb(45 81 92 / 40%)',
    color: '#dcc99a',
    display: 'inline-flex',
    flexShrink: 0,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  button: { minHeight: 42, width: '100%' },
  chip: { fontSize: '0.6875rem', height: 24, paddingInline: 8 },
  clock: {
    fontFamily: font.display,
    fontSize: '2.5rem',
    fontVariantNumeric: 'tabular-nums',
    letterSpacing: '0.08em',
    lineHeight: 1,
  },
  estimate: { color: '#c0d3dc', fontFamily: font.body, fontSize: '0.8125rem' },
  invite: {
    backgroundColor: 'transparent',
    borderColor: 'rgb(58 105 119 / 45%)',
    borderStyle: 'dashed',
    color: color.textLabel,
    fontFamily: font.display,
    fontSize: '0.75rem',
    gap: 8,
    letterSpacing: '0.06em',
    textTransform: 'uppercase',
  },
  kicker: {
    color: '#dcc99a',
    fontFamily: font.display,
    fontSize: '0.6875rem',
    letterSpacing: '0.14em',
    textTransform: 'uppercase',
  },
  leader: { borderColor: color.borderStrong },
  mode: { display: 'flex', flexDirection: 'column', gap: 3, paddingTop: 4 },
  name: { fontFamily: font.display, fontSize: '0.8125rem', letterSpacing: '0.04em' },
  party: { display: 'flex', flexDirection: 'column', gap: 8 },
  player: { display: 'flex', flexDirection: 'column', gap: 2 },
  queue: { alignItems: 'center', display: 'flex', flexDirection: 'column', gap: 10, marginBlock: 'auto', paddingBlock: 28 },
  roles: { color: '#c0d3dc', fontFamily: font.body, fontSize: '0.75rem' },
  row: {
    alignItems: 'center',
    backgroundColor: 'rgb(9 15 21 / 82%)',
    borderColor: 'rgb(58 105 119 / 55%)',
    borderStyle: 'solid',
    borderWidth: 1,
    display: 'flex',
    gap: 10,
    paddingBlock: 9,
    paddingInline: 11,
  },
  title: { fontFamily: font.display, fontSize: '1.25rem', letterSpacing: '0.04em' },
  topBar: { alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: 4, justifyContent: 'space-between' },
  wordmark: { color: color.brand, fontFamily: font.display, fontSize: '1.125rem', lineHeight: 1 },
})
