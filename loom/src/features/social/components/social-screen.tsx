import { For, Match, Show, Switch } from '@solidjs/web'
import { createEffect, createMemo, createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Loader } from '@shoma/ui/loader'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { attrs, create } from '@stylexjs/stylex'

import { useLatestDdragonVersion } from '@/core/http/ddragon'
import { readQueryData } from '@/core/query-utils'
import { useUiStore } from '@/core/state/ui-store'
import { useTranslation } from '@/i18n'

import { useChatSettings } from '../hooks/use-chat-settings'
import { useClashTeams } from '../hooks/use-clash-teams'
import { useFriendStatusLine } from '../hooks/use-social-labels'
import { useSocialLCU } from '../hooks/use-social-lcu'
import { useUnreadChats } from '../hooks/use-unread-chats'
import { readChatTarget } from '../lib/chat-utils'
import { profileIconUrl, readGameName, translateGroupName } from '../lib/friend-utils'
import { filterFriendsByQuery, groupFriends } from '../lib/group-friends'

import { AddFolderSheet } from './add-folder-sheet'
import { AddFriendSheet } from './add-friend-sheet'
import { ChatScreen } from './chat-screen'
import { ClashTeamRow } from './clash-team-row'
import { FriendGroup } from './friend-group'
import { FriendRow } from './friend-row'
import { SocialEmpty } from './social-empty'
import { SocialLayer } from './social-layer'
import { SocialOptionsSheet } from './social-options-sheet'

import type { FriendGroup as FriendGroupData } from '../lib/group-friends'
import type { SocialScreenProps } from '../social-types'

// Figma "Social" (98:2786): the friend list over the current screen, opened from the top bar's chat button, or always
// Open beside the screens in a wide window
export function SocialScreen(props: SocialScreenProps) {
  const { t } = useTranslation()
  const ui = useUiStore()
  const social = useSocialLCU()
  const chatSettings = useChatSettings()
  const ddragonVersionQuery = useLatestDdragonVersion()
  const statusLine = useFriendStatusLine()
  const unread = useUnreadChats()
  const [query, setQuery] = createSignal('')
  const [sheet, setSheet] = createSignal<'add-folder' | 'add-friend' | 'options' | null>(null)
  const [folderButton, setFolderButton] = createSignal<HTMLButtonElement | null>(null)
  const [friendButton, setFriendButton] = createSignal<HTMLButtonElement | null>(null)
  const [optionsButton, setOptionsButton] = createSignal<HTMLButtonElement | null>(null)
  const teams = useClashTeams()

  // Closed from outside (champ select opens) or disconnected, its sheet doesn't come back with it
  createEffect(
    () => {
      return ui.isLossDismissed || (props.panel === null && !ui.isSocialOpen)
    },
    (shouldCloseSheet) => {
      if (shouldCloseSheet) {
        setSheet((current) => {
          return current === null ? current : null
        })
      }
    },
  )

  const groups = createMemo(() => {
    const currentQuery = query()

    return groupFriends(filterFriendsByQuery(social.friends, currentQuery), social.groups, chatSettings.settings).filter(
      (group) => {
        return currentQuery.trim() === '' || group.friends.length > 0
      },
    )
  })
  const chatTarget = createMemo(() => {
    return readChatTarget(ui.openChat, social.friends, teams())
  })

  function groupTitle(group: FriendGroupData) {
    const name = translateGroupName(group.id, t)

    return group.isFolder ? `${name} (${group.online}/${group.total})` : `${name} (${group.total})`
  }

  return (
    <SocialLayer
      actions={
        <>
          {/* The client keeps folders off while it groups games and servers itself */}
          <IconButton
            ref={setFolderButton}
            aria-label={chatSettings.settings.chatGBG ? t('social.addFolder.disabled') : t('social.addFolder.title')}
            disabled={chatSettings.settings.chatGBG || ui.isLossDismissed}
            onClick={() => {
              setSheet('add-folder')
            }}
          >
            <Icon name="add-folder" />
          </IconButton>

          <IconButton
            ref={setFriendButton}
            aria-label={t('social.addFriend.title')}
            disabled={ui.isLossDismissed}
            onClick={() => {
              setSheet('add-friend')
            }}
          >
            <Icon name="add-friend" />
          </IconButton>
        </>
      }
      backLabel={t('common.back')}
      open={props.panel !== null || (ui.isSocialOpen && !props.waiting)}
      panel={props.panel}
      pinned={props.panel !== null}
      title={t('social.title')}
      titleStyle={text.heading1}
      onOpenChange={(next) => {
        ui.setSocialOpen(next)

        if (!next) {
          ui.setOpenChat({ ...ui.openChat, open: false })
        }
      }}
    >
      <div {...attrs(styles.search)}>
        <TextField
          aria-label={t('social.search')}
          autocomplete="off"
          clearLabel={t('common.clear')}
          disabled={ui.isLossDismissed}
          enterkeyhint="search"
          placeholder={t('social.search')}
          style={styles.searchField}
          value={query()}
          onValueChange={setQuery}
        />

        <IconButton
          ref={setOptionsButton}
          aria-label={t('social.options.title')}
          disabled={ui.isLossDismissed}
          onClick={() => {
            setSheet('options')
          }}
        >
          <Icon name="sort" />
        </IconButton>
      </div>

      <ScrollArea contentStyle={styles.list} style={styles.scroll}>
        <Switch
          fallback={
            <SocialEmpty poro="question" style={styles.empty}>
              {t('social.empty')}
            </SocialEmpty>
          }
        >
          <Match when={ui.isLossDismissed}>
            <SocialEmpty poro="sad" style={styles.empty}>
              {t('social.disconnected')}
            </SocialEmpty>
          </Match>

          <Match when={social.friends.length === 0 && social.isLoading}>
            <Loader aria-label={t('social.loading')} style={styles.loader} />
          </Match>

          <Match when={social.friends.length > 0}>
            {/* The client lists its Clash teams above the friends, and hides them while searching */}
            <Show when={teams().length > 0 && query().trim() === ''}>
              <FriendGroup
                title={t('social.clash.title')}
                unread={teams().reduce((sum, team) => {
                  return sum + (unread.byConversation.get(team.conversationId) ?? 0)
                }, 0)}
              >
                <For
                  each={teams()}
                  keyed={(team) => {
                    return team.conversationId
                  }}
                >
                  {(team) => {
                    return (
                      <ClashTeamRow
                        team={team()}
                        unread={unread.byConversation.get(team().conversationId) ?? 0}
                        onSelect={() => {
                          ui.setOpenChat({ id: team().conversationId, kind: 'clash', open: true })
                        }}
                      />
                    )
                  }}
                </For>
              </FriendGroup>
            </Show>

            <For
              each={groups()}
              keyed={(group) => {
                return group.id
              }}
            >
              {(group) => {
                const groupUnread = () => {
                  return group().friends.reduce((sum, friend) => {
                    return sum + (unread.byConversation.get(friend.id) ?? 0)
                  }, 0)
                }

                return (
                  <FriendGroup title={groupTitle(group())} unread={groupUnread()}>
                    <For
                      each={group().friends}
                      keyed={(friend) => {
                        return friend.id
                      }}
                    >
                      {(friend) => {
                        return (
                          <FriendRow
                            iconUrl={profileIconUrl(readQueryData(ddragonVersionQuery), friend().iconId)}
                            name={readGameName(friend().name)}
                            online={friend().status !== 'offline'}
                            status={statusLine(friend())}
                            unread={unread.byConversation.get(friend().id) ?? 0}
                            onSelect={() => {
                              ui.setOpenChat({ id: friend().id, kind: 'friend', open: true })
                            }}
                          />
                        )
                      }}
                    </For>
                  </FriendGroup>
                )
              }}
            </For>
          </Match>
        </Switch>
      </ScrollArea>

      <SocialOptionsSheet
        open={sheet() === 'options'}
        opener={optionsButton}
        onOpenChange={(next) => {
          setSheet(next ? 'options' : null)
        }}
      />

      <AddFolderSheet
        open={sheet() === 'add-folder'}
        opener={folderButton}
        onOpenChange={(next) => {
          setSheet(next ? 'add-folder' : null)
        }}
      />

      <AddFriendSheet
        friends={social.friends}
        open={sheet() === 'add-friend'}
        opener={friendButton}
        onOpenChange={(next) => {
          setSheet(next ? 'add-friend' : null)
        }}
      />

      <ChatScreen
        open={ui.openChat.open}
        panel={props.panel}
        target={chatTarget()}
        onOpenChange={(next) => {
          ui.setOpenChat({ ...ui.openChat, open: next })
        }}
      />
    </SocialLayer>
  )
}

const styles = create({
  // Figma: the poro 132 under the search
  empty: {
    paddingBlockStart: 108,
  },
  // Figma "Avatars": 24 around, 20 between the groups; contained, so a long name can't widen the scroll box
  list: {
    contain: 'inline-size',
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
    paddingBlockEnd: 24,
    paddingInline: 24,
  },
  loader: {
    alignSelf: 'center',
    marginBlockStart: 108,
  },
  scroll: {
    flexGrow: 1,
  },
  search: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    paddingBlock: 24,
    paddingInline: 24,
  },
  searchField: {
    flexGrow: 1,
    minWidth: 0,
  },
})
