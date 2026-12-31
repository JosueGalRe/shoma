import { For, Show } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { Avatar } from '@shoma/ui/avatar'
import { Button } from '@shoma/ui/button'
import { EmptySlot } from '@shoma/ui/empty-slot'
import { Icon } from '@shoma/ui/icon'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { Switch } from '@shoma/ui/switch'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'

import { PreviewTopBar } from './preview-top-bar'
import { QueuePreview } from './queue-preview'

import type { PhoneScene } from './loom-phone-preview'

interface LobbyPreviewProps {
  readonly onSceneChange: (scene: PhoneScene) => void
  readonly scene: PhoneScene
}

const roles = [
  { icon: 'position-middle', name: 'Mid' },
  { icon: 'position-top', name: 'Top' },
  { icon: 'position-jungle', name: 'Jungle' },
  { icon: 'position-bottom', name: 'Bot' },
  { icon: 'position-support', name: 'Support' },
] as const

export function LobbyPreview(props: LobbyPreviewProps) {
  const messages = useMessages()
  const [open, setOpen] = createSignal(false)
  const [invited, setInvited] = createSignal(false)
  const [positions, setPositions] = createSignal([0, 1])
  const queued = () => {
    return props.scene === 'queue'
  }
  const covered = () => {
    return props.scene === 'match-found'
  }

  function back() {
    props.onSceneChange('lobby')
  }

  return (
    <div aria-hidden={covered() ? 'true' : undefined} inert={covered()} {...attrs(styles.screen)}>
      <ScreenBackground image="/preview/lobby.webp" />

      <PreviewTopBar onBack={queued() ? back : undefined} />

      <div {...attrs(text.heading2, styles.title)}>
        <img alt="" height={40} src="/preview/rift.webp" width={40} />

        <span>{messages().loom.mode}</span>
      </div>

      <div {...attrs(styles.pillar)}>
        <div {...attrs(styles.party)}>
          <div {...attrs(styles.leader)}>
            <Avatar image="/preview/leader.webp" name="Solecito" size="large" />

            <Icon name="crown" size={14} style={styles.crown} />
          </div>

          <Avatar image="/preview/player.webp" name="JosueGalRe" size="large" />

          <Show when={!queued()} fallback={<span {...attrs(styles.closedSlot)} />}>
            <EmptySlot
              aria-label={invited() ? messages().loom.cancel : messages().loom.invite}
              aria-pressed={invited() ? 'true' : 'false'}
              icon={<Icon name={invited() ? 'checkmark' : 'add'} />}
              variant="friend"
              onClick={() => {
                setInvited(!invited())
              }}
            />
          </Show>
        </div>

        <span {...attrs(text.body1)}>JosueGalRe</span>

        <span {...attrs(text.body2, styles.tag)}>#LAN</span>

        <Show when={!queued()} fallback={<QueuePreview />}>
          <div aria-hidden="true" {...attrs(styles.tokens)}>
            <span {...attrs(styles.token)} />

            <span {...attrs(styles.token)} />

            <span {...attrs(styles.token)} />
          </div>

          <div {...attrs(styles.roles)}>
            <For each={['primary', 'secondary'] as const}>
              {(priority, index) => {
                const role = () => {
                  return roles[positions()[index()]]
                }

                return (
                  <button
                    aria-label={`${messages().loom[priority]}: ${messages().loom.lanes[role().name]}`}
                    type="button"
                    {...attrs(styles.role)}
                    onClick={() => {
                      const next = [...positions()]

                      do {
                        next[index()] = (next[index()] + 1) % roles.length
                      } while (next[0] === next[1])
                      setPositions(next)
                    }}
                  >
                    <span {...attrs(styles.tile)}>
                      <Icon name={role().icon} size={32} />
                    </span>
                  </button>
                )
              }}
            </For>
          </div>

          <div {...attrs(text.marcellus11, styles.privacy)}>
            <Switch
              aria-label={messages().loom.open}
              checked={open()}
              icon={<Icon name="group" size={14} />}
              onCheckedChange={setOpen}
            />

            <span>{open() ? messages().loom.open : messages().loom.closed}</span>
          </div>
        </Show>
      </div>

      <div {...attrs(styles.footer)}>
        <Show when={queued()}>
          <Button disabled>{messages().loom.queued}</Button>
        </Show>

        <Button
          variant={queued() ? 'secondary' : 'primary'}
          onClick={() => {
            props.onSceneChange(queued() ? 'lobby' : 'queue')
          }}
        >
          {queued() ? messages().loom.quit : messages().loom.find}
        </Button>
      </div>
    </div>
  )
}

const styles = create({
  closedSlot: { borderColor: color.primary, borderRadius: '50%', borderWidth: 1, height: 80, width: 80 },
  crown: { color: color.leader, left: 33, position: 'absolute', top: 89 },
  footer: {
    backgroundColor: color.background,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    paddingBlock: 16,
    paddingInline: 24,
  },
  leader: { position: 'relative' },
  party: { display: 'flex', flexShrink: 0, gap: 42, marginBottom: 8, marginTop: -40, width: 'max-content' },
  pillar: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: color.panel,
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    marginTop: 125,
    width: 252,
  },
  privacy: {
    alignItems: 'center',
    color: color.textLabel,
    display: 'flex',
    gap: 8,
    marginTop: 40,
    textTransform: 'uppercase',
    width: 164,
  },
  role: {
    backgroundColor: { ':active': color.pressed, default: color.sheet },
    cursor: 'pointer',
    padding: 8,
    transitionDuration: '150ms',
    transitionProperty: 'background-color',
  },
  roles: { display: 'flex', gap: 16, marginTop: 16 },
  screen: { display: 'flex', flexDirection: 'column', height: '100%' },
  tag: { color: color.textSecondary },
  tile: {
    alignItems: 'center',
    borderColor: color.tileBorder,
    borderWidth: 2,
    color: color.primary,
    display: 'flex',
    height: 80,
    justifyContent: 'center',
    width: 80,
  },
  title: { alignItems: 'center', display: 'flex', gap: 8, letterSpacing: '0.06em', paddingInline: 24 },
  token: { borderColor: color.primary, borderRadius: '50%', borderStyle: 'dashed', borderWidth: 1, height: 40, width: 40 },
  tokens: { display: 'flex', gap: 19, marginTop: 85 },
})
