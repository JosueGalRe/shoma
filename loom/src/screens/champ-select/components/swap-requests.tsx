import { createEffect, createMemo, createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Modal } from '@shoma/ui/modal'
import { type ToastOptions, useToast } from '@shoma/ui/use-toast'

import { readRole } from '@/core/lcu/parsers/lobby'
import { ROLE_LABELS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'

import { readChampion } from './champ-select-screen-utils'

import type { SwapRequestsProps } from './champ-select-screen-types'

export function SwapRequests(props: SwapRequestsProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const [isSending, setIsSending] = createSignal(false)

  const trade = createMemo(() => {
    for (const kind of ['position', 'pickOrder'] as const) {
      const received = props.champSelect.session?.[`${kind}Swaps`]?.find(({ state }) => {
        return state === 'RECEIVED'
      })

      if (received) {
        return { ...received, kind }
      }
    }

    const champion =
      props.champSelect.trades.find(({ state }) => {
        return state === 'RECEIVED'
      }) ??
      props.champSelect.trades.find(({ id, state }) => {
        return id === props.askedTradeId && state === 'AVAILABLE'
      })

    return champion && { ...champion, kind: 'champion' as const }
  })
  const title = createMemo(() => {
    const current = trade()

    if (!current) {
      return ''
    }

    const index = props.champSelect.team.findIndex(({ cellId }) => {
      return cellId === current.cellId
    })

    if (current.kind === 'pickOrder') {
      return index === -1 ? t('champSelect.trade.pickOrderUnknown') : t('champSelect.trade.pickOrder', { pick: index + 1 })
    }

    const ally = props.champSelect.team[index]

    if (current.kind === 'position') {
      const role = readRole(ally?.assignedPosition?.toUpperCase())

      return role === 'UNSELECTED'
        ? t('champSelect.trade.positionUnknown')
        : t('champSelect.trade.position', { role: t(ROLE_LABELS[role]) })
    }

    const allyChampionId = ally ? readChampion(ally) : 0
    const champion = props.champSelect.champions.find(({ id }) => {
      return id === allyChampionId
    })

    return t('champSelect.trade.title', { champion: champion?.name ?? '' })
  })

  // Session updates unrelated to this offer must leave the buttons under the player's finger.
  const incoming = createMemo(
    () => {
      const current = trade()

      if (current?.state === 'RECEIVED') {
        return { cellId: current.cellId, id: current.id, kind: current.kind, title: title() }
      }

      return undefined
    },
    {
      equals: (a, b) => {
        return a?.id === b?.id && a?.kind === b?.kind && a?.cellId === b?.cellId && a?.title === b?.title
      },
    },
  )

  createEffect(incoming, (offer) => {
    if (!offer) {
      return undefined
    }

    props.onAskedChange(null)

    const options: ToastOptions = {
      buttons: () => {
        return (
          <>
            <IconButton
              aria-label={t('champSelect.trade.accept')}
              disabled={isSending()}
              size="small"
              onClick={() => {
                void answer('accept')
              }}
            >
              <Icon name="checkmark" />
            </IconButton>

            <IconButton
              aria-label={t('common.decline')}
              disabled={isSending()}
              size="small"
              onClick={() => {
                void answer('decline')
              }}
            >
              <Icon name="close" />
            </IconButton>
          </>
        )
      },
      icon: 'switch',
      title: offer.title,
      type: 'info',
      urgent: true,
    }
    const id = toast.add(options)

    let active = true
    const answer = async (call: 'accept' | 'decline') => {
      if (!active || isSending()) {
        return
      }

      setIsSending(true)

      const ok = await props.champSelect.swap({ call, id: offer.id, kind: offer.kind })

      setIsSending(false)

      if (!ok && active) {
        toast.add({ ...options, id, title: `${t('errors.generic')} ${offer.title}`, type: 'error' })
      }
    }

    return () => {
      active = false
      toast.close(id)
    }
  })

  const modalTitle = createMemo<string>((prev) => {
    return trade()?.state === 'AVAILABLE' ? title() : (prev ?? '')
  })

  async function request() {
    const current = trade()

    if (current?.state !== 'AVAILABLE' || isSending()) {
      return
    }

    props.onAskedChange(null)
    setIsSending(true)

    const ok = await props.champSelect.swap({ call: 'request', id: current.id, kind: 'champion' })

    setIsSending(false)

    if (!ok) {
      toast.add({ title: t('errors.generic'), type: 'error' })
    }
  }

  function dismiss() {
    props.onAskedChange(null)
  }

  return (
    <Modal
      open={trade()?.state === 'AVAILABLE'}
      title={modalTitle()}
      onOpenChange={(open) => {
        if (!open) {
          dismiss()
        }
      }}
    >
      <Button
        disabled={isSending()}
        onClick={() => {
          void request()
        }}
      >
        {t('champSelect.trade.accept')}
      </Button>

      <Button disabled={isSending()} variant="secondary" onClick={dismiss}>
        {t('common.cancel')}
      </Button>
    </Modal>
  )
}
