import { For, Show } from '@solidjs/web'
import { createMemo, createSignal, untrack } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { Select } from '@shoma/ui/select'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { isEquippable } from '@/features/champ-select/account-save'
import { type EmoteSort, searchEmotes, sortEmotes } from '@/features/champ-select/cosmetic-utils'
import { useTranslation } from '@/i18n'

import type { EmotePickerSheetProps } from './picker-types'

const NONE = 'none'

// Figma "Emote/Bottom Sheet Selection" (390:23458): the player's emotes for one slot. CONFIRM leaves it in the draft
export function EmotePickerSheet(props: EmotePickerSheetProps) {
  const { t } = useTranslation()
  // Track only real open/close booleans; `null` suspends during reconnect without resetting the draft on resume.
  let wasOpen = false
  let wasSearchOpen = false
  const [draft, setDraft] = createSignal<number | null>((prev) => {
    const isOpen = props.open

    if (isOpen === null) {
      return prev !== undefined
        ? prev
        : untrack(() => {
            return props.value
          })
    }

    const didJustOpen = isOpen && !wasOpen

    wasOpen = isOpen

    if (didJustOpen || prev === undefined) {
      return untrack(() => {
        return props.value
      })
    }

    return prev
  })
  const [search, setSearch] = createSignal<string>((prev) => {
    const isOpen = props.open

    if (isOpen === null) {
      return prev ?? ''
    }

    const didJustOpen = isOpen && !wasSearchOpen

    wasSearchOpen = isOpen

    if (didJustOpen) {
      return ''
    }

    return prev ?? ''
  })
  const [sort, setSort] = createSignal<EmoteSort>('acquired')

  const owned = createMemo(() => {
    return props.catalog?.filter(isEquippable) ?? []
  })
  const shown = createMemo(() => {
    return searchEmotes(sortEmotes(owned(), sort()), search(), props.championNames)
  })
  const shownIds = createMemo(() => {
    return shown().map((emote) => {
      return emote.itemId
    })
  })
  const shownById = createMemo(() => {
    return new Map(
      shown().map((emote) => {
        return [emote.itemId, emote] as const
      }),
    )
  })
  const canPick = createMemo(() => {
    const currentDraft = draft()

    return (
      currentDraft === null ||
      currentDraft === props.value ||
      owned().some((emote) => {
        return emote.itemId === currentDraft
      })
    )
  })

  return (
    <Show when={props.open !== null}>
      <BottomSheet
        fullHeight
        closeLabel={t('common.back')}
        finalFocus={props.finalFocus}
        footer={
          <Button
            disabled={!props.catalog || !canPick()}
            style={styles.action}
            onClick={() => {
              props.onPick(draft())
              props.onOpenChange(false)
            }}
          >
            {t('createLobby.confirm')}
          </Button>
        }
        open={props.open === true}
        title={props.title}
        onOpenChange={props.onOpenChange}
      >
        <Show
          when={props.catalog}
          fallback={
            <div {...attrs(styles.pending)}>
              <Show when={props.hasError} fallback={<Loader aria-label={t('common.loading')} />}>
                <p role="alert" {...attrs(text.body2, styles.error)}>
                  {t('champSelect.emotes.catalogError')}
                </p>

                <Button variant="secondary" onClick={props.onRetry}>
                  {t('common.retry')}
                </Button>
              </Show>
            </div>
          }
        >
          <div {...attrs(styles.search)}>
            <TextField
              aria-label={t('champSelect.emotes.search')}
              autocomplete="off"
              clearLabel={t('lobby.quickPlay.clearSearch')}
              enterkeyhint="search"
              placeholder={t('lobby.quickPlay.searchSheet')}
              style={styles.field}
              value={search()}
              onValueChange={setSearch}
            />

            <Select
              iconOnly
              aria-label={t('lobby.quickPlay.sortBy')}
              options={[
                { icon: 'sort', label: t('champSelect.companions.sorts.acquired'), value: 'acquired' },
                { icon: 'sort', label: t('lobby.quickPlay.sorts.name'), value: 'name' },
              ]}
              value={sort()}
              onValueChange={(next) => {
                setSort(next === 'name' ? 'name' : 'acquired')
              }}
            />
          </div>

          <RadioGroup
            aria-label={props.title}
            value={draft() === null ? NONE : ''}
            onValueChange={() => {
              setDraft(null)
            }}
          >
            <Radio label={t('champSelect.emotes.none')} value={NONE} />
          </RadioGroup>

          <p role="status" {...attrs(text.body3, styles.empty)}>
            <Show when={shown().length === 0}>
              {t(owned().length === 0 ? 'champSelect.emotes.noneOwned' : 'champSelect.emotes.noMatch')}
            </Show>
          </p>

          <TileGroup
            aria-label={props.title}
            style={styles.grid}
            value={draft() === null ? [] : [String(draft())]}
            onValueChange={(values) => {
              // Tapping the picked one again keeps it
              if (values[0] !== undefined) {
                setDraft(Number(values[0]))
              }
            }}
          >
            <For each={shownIds()}>
              {(itemId) => {
                const emote = () => {
                  return shownById().get(itemId)
                }

                return (
                  <Tile
                    fallbackToLabel
                    image={emote()?.imagePath ? communityDragonGameDataUrl(emote()?.imagePath ?? '') : ''}
                    label={emote()?.name || t('champSelect.emotes.unknown', { id: itemId })}
                    loading="lazy"
                    style={styles.tile}
                    value={String(itemId)}
                  />
                )
              }}
            </For>
          </TileGroup>
        </Show>
      </BottomSheet>
    </Show>
  )
}

const styles = create({
  action: {
    width: '100%',
  },
  empty: {
    color: color.textSecondary,
    margin: 0,
  },
  error: {
    color: color.text,
    margin: 0,
    textAlign: 'center',
  },
  field: {
    flexGrow: 1,
    minWidth: 0,
  },
  // As the wards': 80px tiles four to a row
  grid: {
    columnGap: 12,
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 80px))',
    justifyContent: 'space-between',
    paddingBlock: 6,
    rowGap: 16,
  },
  pending: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 16,
    justifyContent: 'center',
  },
  search: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: 8,
  },
  tile: {
    aspectRatio: '1',
    height: 'auto',
    width: '100%',
  },
})
