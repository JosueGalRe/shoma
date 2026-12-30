import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { Avatar } from '@shoma/ui/avatar'
import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { communityDragonGameDataUrl, useLatestDdragonVersion } from '@/core/http/ddragon'
import { useSendFriendRequest } from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, friendRequestsDescriptor, recentPlayersDescriptor } from '@/core/lcu/queries'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useTranslation } from '@/i18n'

import { profileIconUrl, readGameName, readRecentPlayers } from '../lib/friend-utils'
import { getRiotId } from '../lib/riot-id'

import { FriendGroup } from './friend-group'
import { SocialEmpty } from './social-empty'

import type { AddFriendSheetProps } from '../social-types'

// Figma "Add Friend" (99:4086, 104:2507): a request by Riot ID, the ones still waiting, and who you played with lately
export function AddFriendSheet(props: AddFriendSheetProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const ddragonVersionQuery = useLatestDdragonVersion()
  const sendRequest = useSendFriendRequest()
  const requestsQuery = useQuery(() => {
    return createLcuQueryOptions(friendRequestsDescriptor, transport())
  })
  const recentEntriesQuery = useQuery(() => {
    return createLcuQueryOptions(recentPlayersDescriptor, transport())
  })
  const [gameName, setGameName] = createSignal('')
  const [tagLine, setTagLine] = createSignal('')

  useLcuObserverSync(friendRequestsDescriptor, transport)

  const requests = createMemo(() => {
    return readQueryData(requestsQuery) ?? []
  })
  const riotId = createMemo(() => {
    return getRiotId(gameName(), tagLine())
  })
  const sent = createMemo(() => {
    return requests().filter((request) => {
      return request.direction === 'out'
    })
  })
  const recentPlayers = createMemo(() => {
    return readRecentPlayers(readQueryData(recentEntriesQuery) ?? [], [
      ...props.friends.map((friend) => {
        return friend.id
      }),
      ...requests().map((request) => {
        return request.id
      }),
    ])
  })

  async function send(target: { gameName: string; tagLine: string } | { puuid: string }, onSent?: () => void) {
    try {
      await sendRequest.mutate(target)
    } catch {
      toast.add({ title: t('social.addFriend.failed'), type: 'error' })

      return
    }

    onSent?.()
    toast.add({ title: t('social.addFriend.sent'), type: 'success' })
  }

  function sendRiotId() {
    const [name = '', tag = ''] = riotId()?.split('#') ?? []

    void send({ gameName: name, tagLine: tag }, () => {
      setGameName('')
      setTagLine('')
    })
  }

  return (
    <BottomSheet
      closeLabel={t('common.back')}
      finalFocus={props.opener}
      open={props.open}
      title={t('social.addFriend.title')}
      onOpenChange={props.onOpenChange}
    >
      <form
        {...attrs(styles.content)}
        onSubmit={(event) => {
          event.preventDefault()

          if (riotId() && !sendRequest.isPending) {
            sendRiotId()
          }
        }}
      >
        <TextField
          autocomplete="off"
          clearLabel={t('common.clear')}
          label={t('social.addFriend.gameName')}
          placeholder={t('social.addFriend.gameNamePlaceholder')}
          value={gameName()}
          onValueChange={setGameName}
        />

        <TextField
          autocomplete="off"
          clearLabel={t('common.clear')}
          label={t('social.addFriend.tagLine')}
          placeholder="#"
          value={tagLine()}
          onValueChange={setTagLine}
        />

        <hr {...attrs(styles.divider)} />

        <Button disabled={!riotId() || sendRequest.isPending} type="submit">
          {t('social.addFriend.submit')}
        </Button>
      </form>

      <Show when={sent().length > 0}>
        <section {...attrs(styles.section)}>
          <h3 {...attrs(text.heading3Medium, styles.heading)}>{t('social.addFriend.sentRequests')}</h3>

          <ul {...attrs(styles.list)}>
            <For
              each={sent()}
              keyed={(request) => {
                return request.id
              }}
            >
              {(request) => {
                return (
                  <li {...attrs(styles.row)}>
                    <Avatar
                      image={profileIconUrl(readQueryData(ddragonVersionQuery), request().iconId)}
                      name={readGameName(request().name)}
                      status={t('social.addFriend.pending')}
                    />
                  </li>
                )
              }}
            </For>
          </ul>
        </section>
      </Show>

      {/* Figma: the folding list once there's someone in it, the plain heading over the poro until then */}
      <Show
        when={recentPlayers().length > 0}
        fallback={
          <section {...attrs(styles.section)}>
            <h3 {...attrs(text.heading3Medium, styles.heading)}>{t('social.addFriend.recentlyPlayed')}</h3>

            <SocialEmpty poro="sad">{t('social.addFriend.recentlyPlayedEmpty')}</SocialEmpty>
          </section>
        }
      >
        <div {...attrs(styles.section)}>
          <FriendGroup title={t('social.addFriend.recentlyPlayed')}>
            <For
              each={recentPlayers()}
              keyed={(player) => {
                return player.puuid
              }}
            >
              {(player) => {
                return (
                  <li {...attrs(styles.row)}>
                    <Avatar
                      image={communityDragonGameDataUrl(`/lol-game-data/assets/v1/champion-icons/${player().championId}.png`)}
                      name={player().gameName}
                      status={`#${player().tagLine}`}
                    />

                    <IconButton
                      aria-label={t('social.addFriend.add', { name: player().gameName })}
                      disabled={sendRequest.isPending}
                      onClick={() => {
                        void send({ puuid: player().puuid })
                      }}
                    >
                      <Icon name="add-friend" />
                    </IconButton>
                  </li>
                )
              }}
            </For>
          </FriendGroup>
        </div>
      </Show>
    </BottomSheet>
  )
}

const styles = create({
  // Figma: 16 between the fields, the line and the button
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
  heading: {
    color: color.text,
    margin: 0,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    listStyle: 'none',
    margin: 0,
    padding: 0,
  },
  // A friend's 72px row, the add button at its end
  row: {
    alignItems: 'center',
    display: 'flex',
    gap: 8,
    justifyContent: 'space-between',
    paddingBlock: 8,
    paddingInline: 16,
  },
  // Figma: each section 16 below the one before
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingBlockStart: 6,
  },
})
