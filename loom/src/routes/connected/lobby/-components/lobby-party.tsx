import { For, Show } from '@solidjs/web'
import { children, createMemo, createSignal } from 'solid-js'

import { Avatar } from '@shoma/ui/avatar'
import { EmptySlot } from '@shoma/ui/empty-slot'
import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { useSocialDocked } from '@/features/social/hooks/use-social-docked'
import { useTranslation } from '@/i18n'

import { getPartySlots } from './lobby-party-utils'
import { LobbyQuickPlaySlots } from './lobby-quick-play-slots'
import { LobbyRoleTile } from './lobby-role-tile'

import type { LobbyPartyProps } from './lobby-screen-types'
import type { SummonerId } from '@/core/types/branded'

const AVATAR_SIZE = 80
// Between slot centers; the Figma spaces the ones beside the card 122 and the outer ones 106
const SLOT_STEP = 114
const TOKEN_SLOTS = ['first', 'second', 'third'] as const
// The banner's 580px art drawn so its 392px cloth is the Figma card's 252
const BANNER_WIDTH = 373

// Figma "Carrousel" and "Card": the party in a row that slides the tapped member over their banner (the client's, in
// Place of the Figma's arch), which shows their name, crown, tokens and positions. Free places are invite slots
export function LobbyParty(props: LobbyPartyProps) {
  const { t } = useTranslation()
  const isDocked = useSocialDocked()
  const [pickedId, setPickedId] = createSignal<SummonerId | null>(null)
  const slots = createMemo(() => {
    return getPartySlots(props.members, props.size)
  })
  const slotIndices = createMemo(() => {
    return Array.from({ length: props.size }, (_, index) => {
      return index
    })
  })
  const focusedSlot = createMemo(() => {
    const id = pickedId()
    const pickedSlot = slots().findIndex((slot) => {
      return slot !== null && slot.summonerId === id
    })

    // The local player sits in the middle; a picked member who left hands the banner back to them
    return pickedSlot === -1 ? Math.floor((props.size - 1) / 2) : pickedSlot
  })
  const focused = createMemo(() => {
    return slots()[focusedSlot()] ?? null
  })
  const focusedRegalia = createMemo(() => {
    const member = focused()

    return member ? props.regalia.get(member.summonerId) : undefined
  })
  const canEditRoles = () => {
    return Boolean(focused()?.isLocalMember && props.onEditRoles)
  }
  const resolvedQueueStatus = children(() => {
    return props.queueStatus
  })
  const resolvedChildren = children(() => {
    return props.children
  })

  return (
    <section aria-label={t('lobby.members')} {...attrs(styles.party)}>
      <div {...attrs(styles.gap)} />

      <Show when={focused()?.summonerId} keyed>
        <Show when={focusedRegalia()?.bannerUrl}>
          {(bannerUrl) => {
            return (
              <div aria-hidden="true" {...attrs(styles.bannerFrame)}>
                <img alt="" src={bannerUrl()} {...attrs(styles.banner)} />
              </div>
            )
          }}
        </Show>
      </Show>

      <div {...attrs(styles.carousel, isDocked() && styles.carouselFaded)}>
        <ul {...attrs(styles.row, styles.offset(-(focusedSlot() * SLOT_STEP + AVATAR_SIZE / 2)))}>
          <For each={slotIndices()}>
            {(index) => {
              const slotMember = () => {
                return slots()[index] ?? null
              }
              const isFocused = () => {
                return index === focusedSlot()
              }

              return (
                <li {...attrs(styles.slot)}>
                  <Show
                    when={slotMember()}
                    fallback={
                      /* Figma "Contador": a searching party takes nobody else, so its free places close to a plain ring */
                      <Show
                        when={resolvedQueueStatus()}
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
                            aria-label={
                              member().isLeader ? `${member().displayName}, ${t('lobby.owner')}` : member().displayName
                            }
                            aria-pressed={isFocused() ? 'true' : 'false'}
                            type="button"
                            onClick={() => {
                              const currentMember = member()

                              if (opensMenu() && props.onOpenMember) {
                                props.onOpenMember(currentMember)

                                return
                              }

                              setPickedId(currentMember.summonerId)
                            }}
                            {...attrs(styles.member)}
                          >
                            <Avatar image={member().iconUrl ?? undefined} name={member().displayName} size="large" />
                          </button>

                          <Show when={member().isLeader}>
                            <Icon
                              name="crown"
                              size={14}
                              style={[styles.crown, styles.slotCrown, isFocused() && styles.hidden]}
                            />
                          </Show>

                          {/* As in the client, a Swift Play party marks who is ready over their avatar */}
                          <Show when={props.quickPlay && member().isQuickPlayReady && props.members.length > 1}>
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
      </div>

      <Show when={focused()?.summonerId} keyed>
        <Show when={focused()}>
          {(member) => {
            return (
              <div {...attrs(styles.details)}>
                {/* As in the client, the banner shows the game name without the #tag */}
                <p {...attrs(text.body1, styles.name)}>{member().displayName.split('#', 1)[0]}</p>

                <Show when={member().isLeader}>
                  <Icon name="crown" size={14} style={styles.crown} />
                </Show>

                <Show
                  when={resolvedQueueStatus()}
                  fallback={
                    <Show
                      when={props.quickPlay}
                      fallback={
                        <div aria-hidden="true" {...attrs(styles.tokens)}>
                          <For each={TOKEN_SLOTS}>
                            {(_, index) => {
                              return (
                                <Show
                                  fallback={<span {...attrs(styles.token, styles.emptyToken)} />}
                                  when={focusedRegalia()?.tokenUrls[index()]}
                                >
                                  {(tokenUrl) => {
                                    return <img alt="" src={tokenUrl()} {...attrs(styles.token)} />
                                  }}
                                </Show>
                              )
                            }}
                          </For>
                        </div>
                      }
                    >
                      <LobbyQuickPlaySlots
                        slots={member().quickPlaySlots ?? []}
                        onEdit={member().isLocalMember ? props.onEditQuickPlay : undefined}
                      />
                    </Show>
                  }
                >
                  <div {...attrs(styles.queueStatus)}>{resolvedQueueStatus()}</div>
                </Show>

                <Show when={props.showRoles && !resolvedQueueStatus()}>
                  <div {...attrs(styles.roles)}>
                    <LobbyRoleTile
                      priority="primary"
                      role={member().firstPositionPreference}
                      onClick={
                        canEditRoles()
                          ? () => {
                              props.onEditRoles?.('first')
                            }
                          : undefined
                      }
                    />

                    <Show when={member().firstPositionPreference !== 'FILL'}>
                      <LobbyRoleTile
                        priority="secondary"
                        role={member().secondPositionPreference}
                        onClick={
                          canEditRoles()
                            ? () => {
                                props.onEditRoles?.('second')
                              }
                            : undefined
                        }
                      />
                    </Show>
                  </div>
                </Show>
              </div>
            )
          }}
        </Show>
      </Show>

      <Show when={resolvedChildren()}>
        <div {...attrs(styles.bottom)}>{resolvedChildren()}</div>
      </Show>
    </section>
  )
}

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

const styles = create({
  // As in the client, only the banner's lower part shows: its ornament at the party's bottom, its top fading out behind the
  // Title. The frame is a screen tall from the party's bottom, so the fade sits under the title on any phone
  banner: {
    animationDuration: '300ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    bottom: 0,
    left: 0,
    maxWidth: 'none',
    position: 'absolute',
    width: '100%',
  },
  // Behind the title and the top bar, which come before the party
  bannerFrame: {
    bottom: 0,
    height: '100dvh',
    left: '50%',
    maskImage: 'linear-gradient(transparent 80px, black 260px)',
    pointerEvents: 'none',
    position: 'absolute',
    transform: 'translateX(-50%)',
    width: BANNER_WIDTH,
    zIndex: -1,
  },
  bottom: {
    marginBlockStart: 'clamp(12px, 8dvh - 41px, 32px)',
    position: 'relative',
    width: 252,
  },
  carousel: {
    alignSelf: 'stretch',
    flexShrink: 0,
  },
  // Beside Social the column ends before the window does, which would cut the outer avatars in half: they fade out
  // Instead. Room above and below for the ready check and the crown
  carouselFaded: {
    marginBlock: -28,
    maskImage: 'linear-gradient(90deg, transparent, black 56px, black calc(100% - 56px), transparent)',
    paddingBlock: 28,
  },
  closedSlot: {
    animationDuration: '200ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    borderColor: color.primary,
    borderRadius: '50%',
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    display: 'block',
    height: AVATAR_SIZE,
    width: AVATAR_SIZE,
  },
  crown: {
    color: color.leader,
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  details: {
    alignItems: 'center',
    animationDuration: '200ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    display: 'flex',
    flexDirection: 'column',
    paddingBlockStart: 8,
    position: 'relative',
    width: 252,
  },
  emptyToken: {
    borderColor: color.primary,
    borderRadius: '50%',
    borderStyle: 'dotted',
    borderWidth: 1,
    boxSizing: 'border-box',
  },
  // Figma: 81px under the title at 917px tall. The gaps shrink toward their minimum at 667px, so a short phone still shows the
  // Queue timer. This one also gives way to the footer's messages, which would cover the party's bottom otherwise
  gap: {
    flexBasis: 'clamp(16px, 9dvh, 81px)',
    flexShrink: 1,
    minHeight: 16,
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
  // Wider than the Figma's 112px avatar frame, so a long Riot name breaks between words, not inside one; two lines at most
  name: {
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    color: color.text,
    display: '-webkit-box',
    margin: 0,
    overflow: 'hidden',
    overflowWrap: 'anywhere',
    textAlign: 'center',
    width: 200,
  },
  // eslint-disable-next-line arrow-body-style -- StyleX only compiles dynamic styles written as (x) => ({ ... })
  offset: (x: number) => ({ transform: `translateX(${x}px)` }),
  party: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    // Clips the row's off-screen slots, not the banner rising behind the title
    overflowX: 'clip',
    position: 'relative',
  },
  // Figma: the timer's box 68px under the crown at 917px tall, closer on a short phone
  queueStatus: {
    animationDuration: '200ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    marginBlockStart: 'clamp(0px, 25.6dvh - 167px, 68px)',
  },
  // Figma: the green check 16 over the avatar
  ready: {
    color: color.success,
    display: 'flex',
    left: '50%',
    position: 'absolute',
    top: -28,
    transform: 'translateX(-50%)',
  },
  roles: {
    display: 'flex',
    gap: 16,
    marginBlockStart: 'clamp(12px, 4.8dvh - 20px, 24px)',
  },
  // Starts at the screen's center; the offset slides the focused slot onto it
  row: {
    display: 'flex',
    flexShrink: 0,
    gap: SLOT_STEP - AVATAR_SIZE,
    listStyle: 'none',
    margin: 0,
    marginInlineStart: '50%',
    padding: 0,
    position: 'relative',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '300ms' },
    transitionProperty: 'transform',
    transitionTimingFunction: 'ease-out',
  },
  slot: {
    flexShrink: 0,
    height: AVATAR_SIZE,
    position: 'relative',
    width: AVATAR_SIZE,
  },
  // A leader off the banner wears the crown under their avatar
  slotCrown: {
    left: '50%',
    position: 'absolute',
    top: AVATAR_SIZE + 9,
    transform: 'translateX(-50%)',
  },
  // Figma: three 40px places 134px under the avatar, 24 above the roles
  token: {
    height: 40,
    width: 40,
  },
  tokens: {
    display: 'flex',
    gap: 19,
    marginBlockStart: 'clamp(24px, 25.6dvh - 147px, 88px)',
  },
})
