import { createMemo, createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { useToast } from '@shoma/ui/use-toast'

import { readRole } from '@/core/lcu/parsers/lobby'
import { ROLE_LABELS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'

import type { SwapModalProps } from './champ-select-screen-types'

export function SwapModal(props: SwapModalProps) {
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
  // Keep the last offer on screen while the modal fades out.
  const labels = createMemo<{ title: string; dismiss: string }>((prev) => {
    const current = trade()

    if (!current) {
      return prev ?? { dismiss: '', title: '' }
    }

    const index = props.champSelect.team.findIndex(({ cellId }) => {
      return cellId === current.cellId
    })

    if (current.kind === 'pickOrder') {
      return {
        dismiss: t('common.decline'),
        title: index === -1 ? t('champSelect.trade.pickOrderUnknown') : t('champSelect.trade.pickOrder', { pick: index + 1 }),
      }
    }

    const ally = props.champSelect.team[index]

    if (current.kind === 'position') {
      const role = readRole(ally?.assignedPosition?.toUpperCase())

      return {
        dismiss: t('common.decline'),
        title:
          role === 'UNSELECTED'
            ? t('champSelect.trade.positionUnknown')
            : t('champSelect.trade.position', { role: t(ROLE_LABELS[role]) }),
      }
    }

    const allyChampionId = ally ? ally.championId || ally.championPickIntent || 0 : 0
    const champion = props.champSelect.champions.find(({ id }) => {
      return id === allyChampionId
    })

    return { dismiss: t('common.cancel'), title: t('champSelect.trade.title', { champion: champion?.name ?? '' }) }
  })

  async function send(call: 'accept' | 'decline') {
    const current = trade()

    if (!current || isSending()) {
      return
    }

    setIsSending(true)

    const ok = await props.champSelect.swap(
      current.kind === 'champion' && current.state === 'AVAILABLE'
        ? { call: 'request', id: current.id, kind: 'champion' }
        : { call, id: current.id, kind: current.kind },
    )

    setIsSending(false)

    if (!ok) {
      toast.add({ title: t('errors.generic'), type: 'error' })
    }
  }

  function dismiss() {
    if (trade()?.state === 'RECEIVED') {
      void send('decline')

      return
    }

    props.onAskedChange(null)
  }

  return (
    <Modal
      open={trade() !== undefined}
      title={labels().title}
      onOpenChange={(open) => {
        if (!open) {
          dismiss()
        }
      }}
    >
      <Button
        disabled={isSending()}
        onClick={() => {
          void send('accept')
          props.onAskedChange(null)
        }}
      >
        {t('champSelect.trade.accept')}
      </Button>

      <Button disabled={isSending()} variant="secondary" onClick={dismiss}>
        {labels().dismiss}
      </Button>
    </Modal>
  )
}
