import { createEffect, onCleanup } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { useToast } from '@shoma/ui/use-toast'

import { localizeQueue, useLocalizedQueues } from '@/core/http/cdragon'
import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { createLcuQueryOptions, gameMapsDescriptor, gameQueuesDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { findQueueMap } from '@/features/lobby/create-lobby-utils'
import { useTranslation } from '@/i18n'

import { useInvites } from '../use-invites'

import type { Invite } from '@/core/lcu/parsers/invites'
import type { InvitationId } from '@/core/types/branded'

// Figma "Invitation received" (440:28790): each pending invite as the snackbar, with the mode's icon and ✓ / ✕, over
// The connected screens outside a match. A passing toast covers one until it's gone
export function ReceivedInvites() {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const invitesState = useInvites()
  const queuesQuery = useQuery(() => {
    return createLcuQueryOptions(gameQueuesDescriptor, transport())
  })
  const mapsQuery = useQuery(() => {
    return createLcuQueryOptions(gameMapsDescriptor, transport())
  })
  const localizedQueuesQuery = useLocalizedQueues()
  // What each shown invite's snackbar says, to add it again only when that changes (the queues load late)
  const shown = new Map<InvitationId, string>()

  function matchLabel(invite: Invite) {
    if (invite.gameMode) {
      return invite.gameMode
    }

    if (invite.queueId !== null) {
      return t('invites.queue', { id: invite.queueId })
    }

    return invite.mapId === null ? t('invites.unknownMode') : t('invites.map', { id: invite.mapId })
  }

  async function answer(id: InvitationId, call: 'accept' | 'decline') {
    const ok = await (call === 'accept' ? invitesState.acceptInvite(id) : invitesState.declineInvite(id))

    if (ok === false && shown.has(id)) {
      toast.add({ title: t('errors.generic'), type: 'error' })
    }
  }

  createEffect(
    () => {
      const currentInvites = invitesState.invites
      const queues = readQueryData(queuesQuery)
      const localizedQueues = readQueryData(localizedQueuesQuery)
      const maps = readQueryData(mapsQuery) ?? []

      return currentInvites.map((invite) => {
        const rawQueue = queues?.find(({ id }) => {
          return id === invite.queueId
        })
        const queue = rawQueue ? localizeQueue(rawQueue, localizedQueues) : undefined
        const icon = queue ? findQueueMap(queue, maps)?.assets['game-select-icon-active'] : undefined
        const image = icon ? communityDragonGameDataUrl(icon) : undefined
        const title = t('invites.received', {
          inviterName: invite.inviterName ?? t('invites.unknownPlayer'),
          match: queue?.description || matchLabel(invite),
        })

        return {
          id: invite.id,
          image,
          key: `${title}${image}`,
          title,
        }
      })
    },
    (items) => {
      for (const item of items) {
        if (shown.get(item.id) !== item.key) {
          shown.set(item.id, item.key)

          toast.add({
            buttons: () => {
              return (
                <>
                  <IconButton
                    aria-label={t('invites.accept')}
                    size="small"
                    onClick={() => {
                      void answer(item.id, 'accept')
                    }}
                  >
                    <Icon name="checkmark" />
                  </IconButton>

                  <IconButton
                    aria-label={t('invites.decline')}
                    size="small"
                    onClick={() => {
                      void answer(item.id, 'decline')
                    }}
                  >
                    <Icon name="close" />
                  </IconButton>
                </>
              )
            },
            id: `invite:${item.id}`,
            image: item.image,
            title: item.title,
            type: 'info',
          })
        }
      }

      // Answered, expired or no longer available in this phase
      for (const id of shown.keys()) {
        if (
          !items.some((item) => {
            return item.id === id
          })
        ) {
          toast.close(`invite:${id}`)
          shown.delete(id)
        }
      }
    },
  )

  onCleanup(() => {
    for (const id of shown.keys()) {
      toast.close(`invite:${id}`)
    }

    shown.clear()
  })

  return null
}
