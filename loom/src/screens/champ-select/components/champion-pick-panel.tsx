import { Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { Loader } from '@shoma/ui/loader'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'

import { createLcuQueryOptions, queueChampionsDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { ChampionId } from '@/core/types/branded'
import { BRAVERY_CHAMPION_ID } from '@/features/champ-select/arena'
import { AbilitiesSheet } from '@/features/champ-select/components/abilities-sheet'
import { ChampionGrid } from '@/features/champ-select/components/champion-grid'
import { useOpenIn } from '@/features/champ-select/hooks/use-champ-select-context'
import { useReturnFocus } from '@/features/champ-select/hooks/use-return-focus'
import { readQueryData } from '@/features/champ-select/query-utils'
import { useTranslation } from '@/i18n'

import { BanIntentModal } from './ban-intent-modal'
import { BanRow } from './ban-row'
import { ChampSelectAction } from './champ-select-action'
import { readBanIntent } from './champ-select-screen-utils'

import type { ChampionPickPanelProps } from './champ-select-screen-types'

// Figma "Champion Selection": the grid in each turn. A tap hovers the champion, as the client does: in the player's
// Ban or pick it's the turn's choice, before it the declared intent the team sees. CONFIRM bans and LOCK IN picks,
// Only in the player's turn, and a ban of a champion someone on the team declared asks first, as the client does
export function ChampionPickPanel(props: ChampionPickPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const toast = useToast()
  const [isSending, setIsSending] = createSignal(false)
  const [isBanIntentOpen, setIsBanIntentOpen] = createSignal(false)
  // The champion the sheet was opened for, whatever is hovered or whoever's turn it is after
  const [consultedId, setConsultedId] = createSignal(0)
  const [isAbilitiesOpen, setIsAbilitiesOpen] = useOpenIn(() => {
    return props.contextId
  })
  const { finalFocus, keepOpener } = useReturnFocus()

  const local = createMemo(() => {
    return props.champSelect.team.find((member) => {
      return member.cellId === props.champSelect.localPlayerCellId
    })
  })
  const summonerId = createMemo(() => {
    return local()?.summonerId ?? 0
  })
  const queueId = createMemo(() => {
    return props.champSelect.session?.queueId ?? 0
  })
  const queueChampions = useQuery(() => {
    const currentTransport = transport()
    const currentSummonerId = summonerId()
    const currentQueueId = queueId()

    return {
      ...createLcuQueryOptions(queueChampionsDescriptor(currentSummonerId, currentQueueId), currentTransport),
      enabled: Boolean(currentTransport && currentSummonerId && currentQueueId),
    }
  })
  const isBan = () => {
    return props.stage === 'ban'
  }
  const isTurn = () => {
    return isBan() || props.stage === 'pick'
  }
  const value = () => {
    return props.champSelect.selectedChampion ?? 0
  }
  const allowed = createMemo(() => {
    return new Set<number>(isBan() ? props.champSelect.bannableChampionIds : props.champSelect.pickableChampionIds)
  })
  const banChampions = createMemo(() => {
    return props.champSelect.champions.length > 0 ? props.champSelect.champions : (readQueryData(queueChampions) ?? [])
  })
  const waitingForBans = () => {
    return isBan() && banChampions().length === 0
  }
  // Arena lists only what can be picked, as the client's grid does: Arena de Valentía deals five.
  // During bans, match Riot's client: never hide the roster while bannableChampionIds is empty or [-1].
  // Apply restrictions only when positive bannable IDs are present.
  const options = createMemo(() => {
    if (isBan()) {
      return banChampions()
    }

    const currentAllowed = allowed()

    return (readQueryData(queueChampions) ?? []).filter((option) => {
      return !props.champSelect.isArena || currentAllowed.size === 0 || currentAllowed.has(option.id)
    })
  })
  const taken = createMemo(() => {
    const set = new Set<number>(props.champSelect.bannedChampions)

    for (const member of [...props.champSelect.team, ...props.champSelect.enemyTeam]) {
      if (member.championId > 0) {
        set.add(member.championId)
      }
    }

    return set
  })
  const banIntent = createMemo(() => {
    return isBan() ? readBanIntent(props.champSelect.session, value()) : null
  })
  const disabledIds = createMemo(() => {
    const currentTaken = taken()
    const currentAllowed = allowed()

    return new Set(
      options().flatMap((option) => {
        return currentTaken.has(option.id) || (currentAllowed.size > 0 && !currentAllowed.has(option.id)) ? [option.id] : []
      }),
    )
  })
  // A hover can become unavailable while the ban confirmation dialog is open.
  const isUnavailable = () => {
    const currentAllowed = allowed()

    return (
      (isBan() && currentAllowed.size > 0 && !currentAllowed.has(value())) ||
      disabledIds().has(value()) ||
      banIntent()?.isForbidden === true
    )
  }

  function consult(championId: number, opener: HTMLElement) {
    keepOpener(opener)
    setConsultedId(championId)
    setIsAbilitiesOpen(true)
  }

  async function send(pending: Promise<boolean>, onDone?: () => void) {
    setIsSending(true)

    const ok = await pending

    setIsSending(false)

    if (ok) {
      onDone?.()

      return
    }

    toast.add({ title: t('errors.generic'), type: 'error' })
  }

  function ban() {
    if (isBan() && !isUnavailable()) {
      void send(props.champSelect.banChampion(ChampionId(value())))
    }
  }

  function handleAction() {
    if (isBan()) {
      if (banIntent()) {
        setIsBanIntentOpen(true)

        return
      }

      ban()

      return
    }

    void send(props.champSelect.lockInChampion(), () => {
      toast.add({ title: t('champSelect.championLocked'), type: 'success' })
    })
  }

  return (
    <div {...attrs(styles.root)}>
      <BanRow champSelect={props.champSelect} />

      <Show when={waitingForBans()}>
        <Loader aria-label={t('common.loading')} style={styles.loading} />
      </Show>

      <ChampionGrid
        bravery={props.champSelect.isArena && !isBan() ? t('champSelect.bravery') : undefined}
        disabledIds={disabledIds()}
        isLoaded={isBan() ? options().length > 0 : queueChampions.isSuccess}
        options={options()}
        value={value()}
        onInfo={props.champSelect.isArena ? consult : undefined}
        onPick={(championId) => {
          void props.champSelect.selectChampionForTurn(ChampionId(championId))

          // The client's tooltip on its disabled ban button
          if (isBan() && readBanIntent(props.champSelect.session, championId)?.isForbidden) {
            toast.add({ id: 'ban-intent-blocked', title: t('champSelect.banIntent.blocked'), type: 'info' })
          }
        }}
      />

      <ChampSelectAction
        disabled={isSending() || (value() <= 0 && value() !== BRAVERY_CHAMPION_ID) || !isTurn() || isUnavailable()}
        label={t(isBan() ? 'createLobby.confirm' : 'champSelect.lockIn')}
        secondary={
          props.champSelect.isArena
            ? {
                disabled: value() <= 0,
                label: t('champSelect.abilities.title'),
                onClick: (button) => {
                  consult(value(), button)
                },
              }
            : undefined
        }
        slot={props.actionSlot}
        onClick={handleAction}
      />

      <AbilitiesSheet
        championId={consultedId()}
        finalFocus={finalFocus}
        open={isAbilitiesOpen()}
        onOpenChange={setIsAbilitiesOpen}
      />

      <BanIntentModal
        allyName={banIntent()?.isAlly ? banIntent()?.declarer.gameName || t('champSelect.hiddenSummoner') : null}
        open={isBanIntentOpen()}
        onBan={ban}
        onOpenChange={setIsBanIntentOpen}
      />
    </div>
  )
}

const styles = create({
  loading: {
    inset: 0,
    margin: 'auto',
    position: 'absolute',
  },
  // Figma "Body": 16 above and below, 24 at the sides, 32 between the search and the grid
  root: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 32,
    minHeight: 0,
    paddingBlock: 16,
    paddingInline: 24,
    position: 'relative',
  },
})
