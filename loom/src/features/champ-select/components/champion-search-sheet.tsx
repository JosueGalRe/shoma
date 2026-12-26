import { useState } from 'react'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { searchChampions } from './picker-utils'

import type { ChampionSearchSheetProps } from './picker-types'

const MAX_SUGGESTIONS = 8

// Figma "Search" (159:12738): the champions whose name matches, under the field. One of them, or SEARCH with what's
// Typed, takes its name to the grid's own search
export function ChampionSearchSheet({ champions, isLoaded, onOpenChange, onSearch, open, search }: ChampionSearchSheetProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(search)
  const [wasOpen, setWasOpen] = useState(open)
  const suggestions = searchChampions(champions, draft).slice(0, MAX_SUGGESTIONS)

  // Each opening starts on the grid's search; resetting on close would change the list while the sheet slides away
  if (open !== wasOpen) {
    setWasOpen(open)

    if (open) {
      setDraft(search)
    }
  }

  function apply(next: string) {
    onSearch(next)
    onOpenChange(false)
  }

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      footer={
        <Button
          style={styles.action}
          onClick={() => {
            apply(draft)
          }}
        >
          {t('lobby.quickPlay.searchSheet')}
        </Button>
      }
      open={open}
      title={t('lobby.quickPlay.searchSheet')}
      onOpenChange={onOpenChange}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          apply(draft)
        }}
      >
        <TextField
          autoComplete="off"
          clearLabel={t('lobby.quickPlay.clearSearch')}
          enterKeyHint="search"
          label={t('lobby.quickPlay.search')}
          value={draft}
          onValueChange={setDraft}
        />
      </form>

      <p role="status" {...props(text.body3, styles.empty)}>
        {isLoaded && suggestions.length === 0 ? t('lobby.quickPlay.noChampions') : null}
      </p>

      <ul aria-label={t('lobby.quickPlay.searchSuggestions')} {...props(styles.list)}>
        {suggestions.map((champion) => {
          return (
            <li key={champion.id}>
              <button
                type="button"
                {...props(text.marcellus16, styles.suggestion)}
                onClick={() => {
                  apply(champion.name)
                }}
              >
                {champion.name}
              </button>
            </li>
          )
        })}
      </ul>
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
    // Over an open keyboard, with nothing to say, not even the gap of its place
    marginBlockEnd: { ':empty': { '@media (max-height: 500px)': -10, default: 0 }, default: 0 },
  },
  list: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
  },
  // Figma "Dropdown Item": 48px, as in Select's list
  suggestion: {
    WebkitTapHighlightColor: 'transparent',
    backgroundColor: color.menu,
    backgroundImage: {
      ':active': `linear-gradient(${color.pressed}, ${color.pressed})`,
      ':hover': `linear-gradient(${color.pressed}, ${color.pressed})`,
      default: 'none',
    },
    borderWidth: 0,
    color: color.text,
    cursor: 'pointer',
    display: 'block',
    margin: 0,
    minHeight: 48,
    outlineColor: color.focusRing,
    outlineOffset: -2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    paddingInline: 16,
    textAlign: 'start',
    touchAction: 'manipulation',
    width: '100%',
  },
})
