import { For, Show } from '@solidjs/web'

import { Avatar } from '@shoma/ui/avatar'
import { EmptySlot } from '@shoma/ui/empty-slot'
import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { useSocialDocked } from '@/features/social/hooks/use-social-docked'
import { useTranslation } from '@/i18n'

import { slotOffset } from './lobby-carousel-utils'

import type { LobbyMemberRegalia, LobbyPartyProps } from './lobby-screen-types'
import type { SummonerId } from '@/core/types/branded'
import type { LobbyMember } from '@/features/lobby/lobby-store'

interface LobbyCarouselProps extends Pick<LobbyPartyProps, 'canInvite' | 'onInvite' | 'onOpenMember'> {
  crest: LobbyMemberRegalia['crest']
  focusedSlot: number
  searching: boolean
  showReady: boolean
  slots: (LobbyMember | null)[]
  onPick: (id: SummonerId) => void
}

export function LobbyCarousel(props: LobbyCarouselProps) {
  const { t } = useTranslation()
  const isDocked = useSocialDocked()

  return (
    <ul {...attrs(styles.carousel, isDocked() && styles.carouselFaded)}>
      <For each={props.slots} keyed={false}>
        {(slot, index) => {
          const isFocused = () => {
            return index === props.focusedSlot
          }

          return (
            <li {...attrs(styles.slot, styles.offset(slotOffset(index, props.focusedSlot), isFocused()))}>
              <Show
                when={slot()}
                fallback={
                  <Show
                    when={props.searching}
                    fallback={
                      <EmptySlot
                        aria-label={t('lobby.invitePlayer')}
                        disabled={!props.canInvite}
                        icon={<Icon name="add" />}
                        variant="friend"
                        onClick={props.onInvite}
                      />
                    }
                  >
                    <span aria-hidden="true" {...attrs(styles.closedSlot)} />
                  </Show>
                }
              >
                {(member) => {
                  const opensMenu = () => {
                    return isFocused() && !member().isLocalMember && props.onOpenMember !== undefined
                  }

                  return (
                    <>
                      <button
                        aria-haspopup={opensMenu() ? 'dialog' : undefined}
                        aria-label={member().isLeader ? `${member().displayName}, ${t('lobby.owner')}` : member().displayName}
                        aria-pressed={isFocused() ? 'true' : 'false'}
                        type="button"
                        onClick={() => {
                          if (opensMenu() && props.onOpenMember) {
                            props.onOpenMember(member())

                            return
                          }

                          props.onPick(member().summonerId)
                        }}
                        {...attrs(styles.member)}
                      >
                        <Avatar image={member().iconUrl ?? undefined} name={member().displayName} size="large" />
                      </button>

                      <Show when={isFocused() && props.crest}>
                        {(crest) => {
                          return (
                            <span {...attrs(styles.crest)}>
                              <FadeImage src={crest().url} style={[styles.art, crestStyles[crest().kind]]} />
                            </span>
                          )
                        }}
                      </Show>

                      <Show when={member().isLeader}>
                        <Icon name="crown" size={16} style={[styles.crown, isFocused() && styles.hidden]} />
                      </Show>

                      <Show when={props.showReady && member().isQuickPlayReady}>
                        <span role="img" aria-label={t('lobby.quickPlay.isReady')} {...attrs(styles.ready)}>
                          <Icon name="checkmark" size={20} />
                        </span>
                      </Show>
                    </>
                  )
                }}
              </Show>
            </li>
          )
        }}
      </For>
    </ul>
  )
}

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

// Measured hole centers: (254,239) in 512² and (287,446) in 574×744.
// The slot scales these by another 0.8, leaving ~61px of the 64px portrait visible.
const crestStyles = create({
  prestige: {
    transform: 'translate(-101.6px, -95.6px)',
    width: 204.8,
  },
  ranked: {
    transform: 'translate(-114.8px, -178.4px)',
    width: 229.6,
  },
})

const styles = create({
  art: {
    display: 'block',
    height: 'auto',
    maxWidth: 'none',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '150ms' },
  },
  carousel: {
    alignSelf: 'stretch',
    flexShrink: 0,
    height: 80,
    listStyle: 'none',
    margin: 0,
    padding: 0,
    position: 'relative',
  },
  // Leave the full height of the wings inside the mask when Social is docked.
  carouselFaded: {
    boxSizing: 'content-box',
    marginBlock: -112,
    maskImage: 'linear-gradient(90deg, transparent, black 56px, black calc(100% - 56px), transparent)',
    paddingBlock: 112,
    pointerEvents: 'none',
  },
  closedSlot: {
    animationDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    borderColor: color.primary,
    borderRadius: '50%',
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    display: 'block',
    height: '100%',
    width: '100%',
  },
  // Even cached wings must wait for the adjacent slots to move apart.
  crest: {
    animationDelay: { '@media (prefers-reduced-motion: reduce)': '0s', default: '150ms' },
    animationDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '150ms' },
    animationFillMode: 'backwards',
    animationName: fadeIn,
    left: '50%',
    pointerEvents: 'none',
    position: 'absolute',
    top: '50%',
  },
  crown: {
    color: color.leader,
    left: '50%',
    position: 'absolute',
    top: 89,
    transform: 'translateX(-50%)',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '150ms' },
    transitionProperty: 'opacity',
  },
  hidden: {
    opacity: 0,
  },
  member: {
    WebkitTapHighlightColor: 'transparent',
    backgroundColor: 'transparent',
    borderRadius: '50%',
    borderWidth: 0,
    cursor: 'pointer',
    display: 'block',
    margin: 0,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
    touchAction: 'manipulation',
  },
  // eslint-disable-next-line arrow-body-style -- StyleX dynamic styles require an expression body
  offset: (x: number, focused: boolean) => ({
    transform: `translate(${x}px, ${focused ? -6 : 0}px) scale(${focused ? 0.8 : 0.85})`,
  }),
  // Keep the check inside the portrait, clear of both the horns and the leader crown.
  ready: {
    backgroundColor: color.background,
    borderRadius: '50%',
    bottom: 12,
    color: color.success,
    display: 'flex',
    pointerEvents: 'none',
    position: 'absolute',
    right: 12,
  },
  slot: {
    height: 80,
    left: 'calc(50% - 40px)',
    pointerEvents: 'auto',
    position: 'absolute',
    top: 'calc(50% - 40px)',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '300ms' },
    transitionProperty: 'transform',
    transitionTimingFunction: 'ease-out',
    width: 80,
  },
})
