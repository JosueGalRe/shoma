import { useState } from 'react'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { Select } from '@shoma/ui/select'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { isEquippable } from '@/features/champ-select/account-save'
import { type EmoteSort, searchEmotes, sortEmotes } from '@/features/champ-select/cosmetic-utils'

import type { EmotePickerSheetProps } from './picker-types'

const NONE = 'none'

// Figma "Emote/Bottom Sheet Selection" (390:23458): the player's emotes for one slot. CONFIRM leaves it in the draft
export function EmotePickerSheet({
  catalog,
  championNames,
  finalFocus,
  hasError,
  onOpenChange,
  onPick,
  onRetry,
  open,
  title,
  value,
}: EmotePickerSheetProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(value)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<EmoteSort>('acquired')
  const [wasOpen, setWasOpen] = useState(open)

  if (open === null) {
    return null
  }

  const owned = catalog?.filter(isEquippable) ?? []
  const shown = searchEmotes(sortEmotes(owned, sort), search, championNames)
  const canPick =
    draft === null ||
    draft === value ||
    owned.some((emote) => {
      return emote.itemId === draft
    })

  // Each opening starts on the slot's emote; resetting on close would show while the sheet slides away
  if (open !== wasOpen) {
    setWasOpen(open)

    if (open) {
      setDraft(value)
      setSearch('')
    }
  }

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      finalFocus={finalFocus}
      footer={
        <Button
          disabled={!catalog || !canPick}
          style={styles.action}
          onClick={() => {
            onPick(draft)
            onOpenChange(false)
          }}
        >
          {t('createLobby.confirm')}
        </Button>
      }
      open={open}
      title={title}
      onOpenChange={onOpenChange}
    >
      {catalog ? (
        <>
          <div {...props(styles.search)}>
            <TextField
              aria-label={t('champSelect.emotes.search')}
              autoComplete="off"
              clearLabel={t('lobby.quickPlay.clearSearch')}
              enterKeyHint="search"
              placeholder={t('lobby.quickPlay.searchSheet')}
              style={styles.field}
              value={search}
              onValueChange={setSearch}
            />

            <Select
              iconOnly
              aria-label={t('lobby.quickPlay.sortBy')}
              options={[
                { icon: 'sort', label: t('champSelect.companions.sorts.acquired'), value: 'acquired' },
                { icon: 'sort', label: t('lobby.quickPlay.sorts.name'), value: 'name' },
              ]}
              value={sort}
              onValueChange={(next) => {
                setSort(next === 'name' ? 'name' : 'acquired')
              }}
            />
          </div>

          <RadioGroup
            aria-label={title}
            value={draft === null ? NONE : ''}
            onValueChange={() => {
              setDraft(null)
            }}
          >
            <Radio label={t('champSelect.emotes.none')} value={NONE} />
          </RadioGroup>

          <p role="status" {...props(text.body3, styles.empty)}>
            {shown.length === 0 ? t(owned.length === 0 ? 'champSelect.emotes.noneOwned' : 'champSelect.emotes.noMatch') : null}
          </p>

          <TileGroup
            aria-label={title}
            style={styles.grid}
            value={draft === null ? [] : [String(draft)]}
            onValueChange={(values) => {
              // Tapping the picked one again keeps it
              if (values[0] !== undefined) {
                setDraft(Number(values[0]))
              }
            }}
          >
            {shown.map((emote) => {
              return (
                <Tile
                  key={emote.itemId}
                  fallbackToLabel
                  image={emote.imagePath ? communityDragonGameDataUrl(emote.imagePath) : ''}
                  label={emote.name || t('champSelect.emotes.unknown', { id: emote.itemId })}
                  loading="lazy"
                  style={styles.tile}
                  value={String(emote.itemId)}
                />
              )
            })}
          </TileGroup>
        </>
      ) : (
        <div {...props(styles.pending)}>
          {hasError ? (
            <>
              <p role="alert" {...props(text.body2, styles.error)}>
                {t('champSelect.emotes.catalogError')}
              </p>

              <Button variant="secondary" onClick={onRetry}>
                {t('common.retry')}
              </Button>
            </>
          ) : (
            <Loader aria-label={t('common.loading')} />
          )}
        </div>
      )}
    </BottomSheet>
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
