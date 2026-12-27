import { useState } from 'react'

import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { Tab, Tabs, TabsList } from '@shoma/ui/tabs'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { create, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { EMOTE_REACTION_SLOTS, type EmoteSlot, EMPTY_EMOTE_ID } from '@/core/lcu/parsers/cosmetics'
import { accountLoadoutDescriptor, createLcuQueryOptions, emoteCatalogDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { EmotePickerSheet } from '@/features/champ-select/components/emote-picker-sheet'
import { EmoteSlotButton } from '@/features/champ-select/components/emote-slot-button'
import { SaveConfirmModal } from '@/features/champ-select/components/save-confirm-modal'
import { EMOTE_SLOT_LABELS } from '@/features/champ-select/cosmetic-utils'
import { useOpenIn } from '@/features/champ-select/hooks/use-champ-select-context'
import { focusSectionTab, useReturnFocus } from '@/features/champ-select/hooks/use-return-focus'
import { canChangeEmotes } from '@/features/champ-select/loadout-access'

import { ChampSelectAction } from './champ-select-action'
import { readSaveNote } from './save-note'

import type { EmotesPanelProps } from './champ-select-screen-types'
import type { EmoteDecision } from '@/features/champ-select/account-save'

type EmoteTab = 'reactions' | 'wheel'

// The wheel as the game draws it, three to a row
const WHEEL = [
  'EMOTES_WHEEL_UPPER_LEFT',
  'EMOTES_WHEEL_UPPER',
  'EMOTES_WHEEL_UPPER_RIGHT',
  'EMOTES_WHEEL_LEFT',
  'EMOTES_WHEEL_CENTER',
  'EMOTES_WHEEL_RIGHT',
  'EMOTES_WHEEL_LOWER_LEFT',
  'EMOTES_WHEEL_LOWER',
  'EMOTES_WHEEL_LOWER_RIGHT',
] as const satisfies readonly EmoteSlot[]

// Only a good one is news, and newer than what was asked for before it
const loadoutUpdates = { ...accountLoadoutDescriptor, strict: true, supersedesReads: true }

// Figma "Emote" (387:16480, 390:25325) and "Reactions" (389:16784, 390:24329). The Figma picks up to five from a list; the
// Client's wheel has nine places, each with its own, so here a place is tapped to pick for it. It's the account's wheel, not
// This game's: CONFIRM says so and what changes, and CANCEL only forgets what isn't saved
export function EmotesPanel({ actionSlot, champSelect, contextId, editor }: EmotesPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const toast = useToast()
  const catalog = useQuery(createLcuQueryOptions(emoteCatalogDescriptor, transport))
  const [isReacting, setIsReacting] = useOpenIn(contextId)
  // Kept after closing, so the sheet and the dialog that go away keep their content
  const [slot, setSlot] = useState<EmoteSlot>('EMOTES_WHEEL_CENTER')
  const [isPickerOpen, setIsPickerOpen] = useOpenIn(contextId)
  const [decision, setDecision] = useState<EmoteDecision | null>(null)
  const [isDeciding, setIsDeciding] = useOpenIn(contextId)
  const picked = useReturnFocus()
  const decided = useReturnFocus()
  const { emotes, isModeClear, isOpen, isSaving } = editor
  const canSave = editor.isChanged && editor.isKnown && isModeClear && isOpen && !isSaving
  // Only Arena has tabs, and reactions
  const tab: EmoteTab = champSelect.isArena && isReacting ? 'reactions' : 'wheel'
  const slots: readonly EmoteSlot[] = tab === 'wheel' ? WHEEL : EMOTE_REACTION_SLOTS
  const note = readSaveNote(editor)
  const count = emotes
    ? slots.filter((each) => {
        return emotes[each] !== EMPTY_EMOTE_ID
      }).length
    : 0
  const championNames = new Map<number, string>(
    champSelect.champions.map(({ id, name }) => {
      return [id, name]
    }),
  )

  useLcuObserverSync(loadoutUpdates, transport)

  // What can't be saved anymore isn't asked about, nor is it once it can be again
  if (isDeciding && !canSave) {
    setIsDeciding(false)
  }

  // Nor is a place picked for that its mode turned out not to have
  if (isPickerOpen && !slots.includes(slot)) {
    setIsPickerOpen(false)
  }

  function findEmote(itemId: number) {
    return catalog.data?.find((emote) => {
      return emote.itemId === itemId
    })
  }

  // One out of the catalog keeps its place, by its id
  function readName(itemId: number) {
    return itemId === EMPTY_EMOTE_ID
      ? t('champSelect.emotes.none')
      : findEmote(itemId)?.name || t('champSelect.emotes.unknown', { id: itemId })
  }

  function readImage(itemId: number) {
    const path = findEmote(itemId)?.imagePath

    if (itemId === EMPTY_EMOTE_ID) {
      return undefined
    }

    return path ? communityDragonGameDataUrl(path) : ''
  }

  return (
    <div {...props(styles.root)}>
      {champSelect.isArena ? (
        <Tabs
          style={styles.tabs}
          value={tab}
          onValueChange={(next: EmoteTab) => {
            setIsReacting(next === 'reactions')
          }}
        >
          <TabsList>
            <Tab value="wheel">{t('champSelect.emotes.title')}</Tab>

            <Tab value="reactions">{t('champSelect.emotes.reactions')}</Tab>
          </TabsList>
        </Tabs>
      ) : null}

      <h2 {...props(text.heading2, styles.subtitle)}>
        {t(tab === 'wheel' ? 'champSelect.emotes.select' : 'champSelect.emotes.selectReactions')}
      </h2>

      <ScrollArea contentStyle={styles.content} style={styles.scroll}>
        {emotes ? (
          <>
            <div
              aria-label={t('champSelect.emotes.title')}
              role="group"
              {...props(styles.wheel, tab === 'reactions' && styles.reactions)}
            >
              {slots.map((each) => {
                return (
                  <EmoteSlotButton
                    key={each}
                    disabled={isSaving}
                    image={readImage(emotes[each])}
                    label={t(EMOTE_SLOT_LABELS[each])}
                    name={readName(emotes[each])}
                    onClick={(button) => {
                      picked.keepOpener(button)
                      setSlot(each)
                      setIsPickerOpen(true)
                    }}
                  />
                )
              })}
            </div>

            <p {...props(text.body1, styles.count)}>{t('champSelect.emotes.picked', { count, total: slots.length })}</p>
          </>
        ) : (
          <div {...props(styles.pending)}>
            {editor.isLoading ? (
              <Loader aria-label={t('common.loading')} />
            ) : (
              <>
                <p role="alert" {...props(text.body2, styles.count)}>
                  {t('champSelect.emotes.loadoutError')}
                </p>

                <Button
                  variant="secondary"
                  onClick={() => {
                    editor.readAgain()
                  }}
                >
                  {t('common.retry')}
                </Button>
              </>
            )}
          </div>
        )}
      </ScrollArea>

      <EmotePickerSheet
        catalog={catalog.data ?? null}
        championNames={championNames}
        finalFocus={picked.finalFocus}
        hasError={catalog.isError && !catalog.isFetching}
        open={emotes ? isPickerOpen : null}
        title={t(EMOTE_SLOT_LABELS[slot])}
        value={emotes && emotes[slot] !== EMPTY_EMOTE_ID ? emotes[slot] : null}
        onOpenChange={setIsPickerOpen}
        onPick={(itemId) => {
          // Not from one on its way out, which may be of another account
          if (emotes && isPickerOpen) {
            editor.pick(slot, itemId)
          }
        }}
        onRetry={() => {
          void catalog.refetch()
        }}
      />

      <SaveConfirmModal
        key={emotes ? contextId : 'pending'}
        changes={(decision?.changes ?? []).map(({ from, slot: id, to }) => {
          return { from: readName(from), id, label: t(EMOTE_SLOT_LABELS[id]), to: readName(to) }
        })}
        description={t('champSelect.emotes.accountNote')}
        finalFocus={decided.finalFocus}
        isAllowed={canChangeEmotes}
        open={isDeciding && canSave}
        onConfirm={() => {
          // CONFIRM stays disabled once it's saved
          decided.keepOpener(null)

          if (!decision) {
            return
          }

          void editor.save(decision).then((outcome) => {
            if (outcome === 'saved') {
              toast.add({ title: t('champSelect.emotes.saved'), type: 'success' })
            }
          })
        }}
        onOpenChange={setIsDeciding}
      />

      <ChampSelectAction
        disabled={!canSave}
        label={t('createLobby.confirm')}
        note={note ? { isError: note.isError, text: t(note.key) } : undefined}
        secondary={{
          disabled: !editor.isChanged || isSaving,
          label: t('common.cancel'),
          // Which disables it
          onClick: () => {
            editor.discard()
            focusSectionTab()
          },
        }}
        slot={actionSlot}
        onClick={(button) => {
          const next = editor.decide()

          if (next) {
            setDecision(next)
            decided.keepOpener(button)
            setIsDeciding(true)
          }
        }}
      />
    </div>
  )
}

const styles = create({
  // Room for the focus ring of the slots at its edges
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
    padding: 16,
  },
  count: {
    color: color.text,
    margin: 0,
    textAlign: 'center',
  },
  pending: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  // Figma: four to a row
  reactions: {
    columnGap: { '@media (max-width: 411px)': 4, default: 12 },
    gridTemplateColumns: 'repeat(4, minmax(0, 80px))',
    justifyContent: 'space-between',
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 24,
    minHeight: 0,
    paddingBlock: 16,
    paddingInline: 24,
  },
  scroll: {
    flexGrow: 1,
    margin: -16,
  },
  subtitle: {
    color: color.text,
    flexShrink: 0,
    margin: 0,
  },
  tabs: {
    alignItems: 'center',
    flexShrink: 0,
  },
  wheel: {
    columnGap: 16,
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 88px))',
    justifyContent: 'center',
    rowGap: 16,
  },
})
