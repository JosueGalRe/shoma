import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useLatestDdragonVersion } from '@/core/http/ddragon'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { useFriendStatusLine } from '@/features/social/hooks/use-social-labels'
import { useSocialLCU } from '@/features/social/hooks/use-social-lcu'
import { profileIconUrl, readLobbyInvite, translateGroupName } from '@/features/social/lib/friend-utils'
import { groupFriends } from '@/features/social/lib/group-friends'
import { getRiotId } from '@/features/social/lib/riot-id'
import { useTranslation } from '@/i18n'

import { LobbyInviteGroup } from './lobby-invite-group'

import type { LobbyInviteSheetProps } from './lobby-screen-types'
import type { SummonerId } from '@/core/types/branded'

interface InviteDraft {
  gameName: string
  selectedIds: ReadonlySet<SummonerId>
  tagLine: string
}

const EMPTY_DRAFT: InviteDraft = { gameName: '', selectedIds: new Set(), tagLine: '' }

// Figma "Invite" (159:21004): a Riot ID to invite by name, and the friends who can join, by group
export function LobbyInviteSheet(props: LobbyInviteSheetProps) {
  const { t } = useTranslation()
  const social = useSocialLCU()
  const ddragonVersionQuery = useLatestDdragonVersion()
  const statusLine = useFriendStatusLine()

  // Each opening starts empty; clearing on close would empty the form while it slides away
  const openCount = createMemo<number>((previous = 0) => {
    return props.open ? previous + 1 : previous
  })
  const [draft, setDraft] = createSignal<InviteDraft>(() => {
    openCount()

    return EMPTY_DRAFT
  })

  const ddragonVersion = () => {
    return readQueryData(ddragonVersionQuery)
  }
  const riotId = createMemo(() => {
    const current = draft()

    return getRiotId(current.gameName, current.tagLine)
  })
  const invitableFriends = createMemo(() => {
    return social.friends.filter((friend) => {
      return readLobbyInvite(friend, props.members, props.sentInvites) === 'invitable'
    })
  })
  // Who came in, was invited or left meanwhile is no longer picked
  const selectedIds = createMemo(() => {
    const picked = draft().selectedIds

    return new Set(
      invitableFriends().flatMap(({ summonerId }) => {
        return picked.has(summonerId) ? [summonerId] : []
      }),
    )
  })
  const friendGroups = createMemo(() => {
    return groupFriends(invitableFriends(), social.groups).filter((group) => {
      return group.friends.length > 0
    })
  })

  function toggleFriend(summonerId: SummonerId) {
    const nextIds = new Set(selectedIds())

    if (!nextIds.delete(summonerId)) {
      nextIds.add(summonerId)
    }

    setDraft((current) => {
      return { ...current, selectedIds: nextIds }
    })
  }

  async function handleSend() {
    const ids = [...selectedIds()]
    const targetRiotId = riotId()
    const inviteFriends = props.onInviteFriends
    const inviteRiotId = props.onInviteRiotId

    props.onOpenChange(false)

    if (ids.length > 0) {
      await inviteFriends(ids)
    }

    if (targetRiotId) {
      await inviteRiotId(targetRiotId)
    }
  }

  return (
    <BottomSheet
      fullHeight
      closeIcon="close"
      closeLabel={t('common.close')}
      footer={
        <Button
          disabled={!props.canInvite || (selectedIds().size === 0 && riotId() === null)}
          style={styles.send}
          onClick={() => {
            void handleSend()
          }}
        >
          {t('lobby.inviteSheet.send')}
        </Button>
      }
      open={props.open}
      title={t('lobby.inviteSheet.title')}
      onOpenChange={props.onOpenChange}
    >
      <div {...attrs(styles.content)}>
        <TextField
          autocomplete="off"
          label={t('lobby.inviteSheet.gameName')}
          placeholder={t('lobby.inviteSheet.gameNamePlaceholder')}
          value={draft().gameName}
          onValueChange={(gameName) => {
            setDraft((current) => {
              return { ...current, gameName }
            })
          }}
        />

        <TextField
          autocomplete="off"
          label={t('lobby.inviteSheet.tagLine')}
          placeholder="#"
          value={draft().tagLine}
          onValueChange={(tagLine) => {
            setDraft((current) => {
              return { ...current, tagLine }
            })
          }}
        />

        <hr {...attrs(styles.divider)} />

        <Show when={friendGroups().length === 0}>
          <p {...attrs(text.body2, styles.empty)}>{t('lobby.noAvailablePlayers')}</p>
        </Show>

        <For
          each={friendGroups()}
          keyed={(group) => {
            return group.id
          }}
        >
          {(group) => {
            const groupFriendsList = createMemo(() => {
              const version = ddragonVersion()

              return group().friends.map((friend) => {
                return {
                  iconUrl: profileIconUrl(version, friend.iconId),
                  name: friend.name,
                  status: statusLine(friend),
                  summonerId: friend.summonerId,
                }
              })
            })

            return (
              <LobbyInviteGroup
                friends={groupFriendsList()}
                name={translateGroupName(group().id, t)}
                selectedIds={selectedIds()}
                onToggle={toggleFriend}
              />
            )
          }}
        </For>
      </div>
    </BottomSheet>
  )
}

const styles = create({
  // Figma: 16 between the fields, the line and each group
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  divider: {
    borderStyle: 'none',
    borderTopColor: color.text,
    borderTopStyle: 'solid',
    borderTopWidth: 1,
    margin: 0,
  },
  empty: {
    color: color.textLabel,
    margin: 0,
  },
  send: {
    width: '100%',
  },
})
