import { createMemo, createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { useToast } from '@shoma/ui/use-toast'

import { useTranslation } from '@/i18n'

import type { ChampionTradeModalProps } from './champ-select-screen-types'
import type { ChampionSwapCall } from '@/features/champ-select'

// Figma "Swap for Camille?" (413:9473), both ways: an ally asking for the player's champion (accept or decline), which
// Shows over any tab, and the player's own ask from the teams' trade button, sent once confirmed
export function ChampionTradeModal(props: ChampionTradeModalProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const [isSending, setIsSending] = createSignal(false)

  const received = createMemo(() => {
    return props.champSelect.trades.find(({ state }) => {
      return state === 'RECEIVED'
    })
  })
  const asked = createMemo(() => {
    return props.champSelect.trades.find(({ id, state }) => {
      return id === props.askedTradeId && state === 'AVAILABLE'
    })
  })
  const trade = createMemo(() => {
    return received() ?? asked()
  })
  // The last one asked stays named while the modal fades out
  const shownCellId = createMemo<number | null>((prev) => {
    return trade()?.cellId ?? prev ?? null
  })
  const champion = createMemo(() => {
    const ally = props.champSelect.team.find(({ cellId }) => {
      return cellId === shownCellId()
    })
    const allyChampionId = ally ? ally.championId || ally.championPickIntent || 0 : 0

    return (
      props.champSelect.champions.find(({ id }) => {
        return id === allyChampionId
      })?.name ?? ''
    )
  })

  async function send(call: ChampionSwapCall) {
    const currentTrade = trade()

    if (!currentTrade) {
      return
    }

    setIsSending(true)

    const ok = await props.champSelect.swapChampion(currentTrade.id, call)

    setIsSending(false)

    if (!ok) {
      toast.add({ title: t('errors.generic'), type: 'error' })
    }
  }

  function dismiss() {
    if (received()) {
      void send('decline')

      return
    }

    props.onAskedChange(null)
  }

  return (
    <Modal
      open={trade() !== undefined}
      title={t('champSelect.trade.title', { champion: champion() })}
      onOpenChange={(open) => {
        if (!open) {
          dismiss()
        }
      }}
    >
      <Button
        disabled={isSending()}
        onClick={() => {
          void send(received() ? 'accept' : 'request')
          props.onAskedChange(null)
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
