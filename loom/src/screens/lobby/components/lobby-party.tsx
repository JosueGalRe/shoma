import { For, Show } from '@solidjs/web'
import { children, createMemo, createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { LobbyCarousel } from './lobby-carousel'
import { getPartySlots } from './lobby-party-utils'
import { LobbyQuickPlaySlots } from './lobby-quick-play-slots'
import { LobbyRoleTile } from './lobby-role-tile'

import type { LobbyPartyProps } from './lobby-screen-types'
import type { SummonerId } from '@/core/types/branded'

const TOKEN_SLOTS = ['first', 'second', 'third'] as const
// The banner's 580px art drawn so its 392px cloth is the Figma card's 252
const BANNER_WIDTH = 373

// Figma "Carrousel" and "Card": the party in a row that slides the tapped member over their banner (the client's, in
// Place of the Figma's arch), which shows their name, crown, tokens and positions. Free places are invite slots
export function LobbyParty(props: LobbyPartyProps) {
  const { t } = useTranslation()
  const [pickedId, setPickedId] = createSignal<SummonerId | null>(null)
  const slots = createMemo(() => {
    return getPartySlots(props.members, props.size)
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

      <LobbyCarousel
        canInvite={props.canInvite}
        crest={focusedRegalia()?.crest}
        focusedSlot={focusedSlot()}
        searching={Boolean(resolvedQueueStatus())}
        showReady={props.quickPlay && props.members.length > 1}
        slots={slots()}
        onInvite={props.onInvite}
        onOpenMember={props.onOpenMember}
        onPick={setPickedId}
      />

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
  // Keep the ornament at the party's bottom while the cloth fades behind the title.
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
  // Start at most one TopBar above the party. A taller footer or safe inset must not push the fade offscreen.
  bannerFrame: {
    bottom: 0,
    left: '50%',
    maskImage: 'linear-gradient(transparent, black 180px)',
    pointerEvents: 'none',
    position: 'absolute',
    top: -72,
    transform: 'translateX(-50%)',
    width: BANNER_WIDTH,
    zIndex: -1,
  },
  bottom: {
    marginBlockStart: 'clamp(12px, 8dvh - 41px, 32px)',
    position: 'relative',
    width: 252,
  },
  crown: {
    color: color.leader,
  },
  details: {
    alignItems: 'center',
    animationDuration: '200ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    display: 'flex',
    flexDirection: 'column',
    paddingBlockStart: 22,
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
  // Reserve Challenger's glow; only its translucent tips can enter the TopBar's 16px padding.
  gap: {
    flexBasis: 80,
    flexShrink: 1,
    minHeight: 64,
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
  roles: {
    display: 'flex',
    gap: 16,
    marginBlockStart: 'clamp(12px, 4.8dvh - 20px, 24px)',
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
