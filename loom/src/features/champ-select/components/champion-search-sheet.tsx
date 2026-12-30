import { For, Show } from '@solidjs/web'
import { createMemo, createSignal, untrack } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { searchChampions } from './picker-utils'

import type { ChampionSearchSheetProps } from './picker-types'

const MAX_SUGGESTIONS = 8

// Figma "Search" (159:12738): the champions whose name matches, under the field. One of them, or SEARCH with what's
// Typed, takes its name to the grid's own search
export function ChampionSearchSheet(props: ChampionSearchSheetProps) {
  const { t } = useTranslation()
  // Each opening starts on the grid's search; resetting on close would change the list while the sheet slides away
  const [draft, setDraft] = createSignal<string>((prev) => {
    if (props.open) {
      return untrack(() => {
        return props.search
      })
    }

    return (
      prev ??
      untrack(() => {
        return props.search
      })
    )
  })
  const suggestions = createMemo(() => {
    return searchChampions(props.champions, draft()).slice(0, MAX_SUGGESTIONS)
  })

  function apply(next: string) {
    props.onSearch(next)
    props.onOpenChange(false)
  }

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      footer={
        <Button
          style={styles.action}
          onClick={() => {
            apply(draft())
          }}
        >
          {t('lobby.quickPlay.searchSheet')}
        </Button>
      }
      open={props.open}
      title={t('lobby.quickPlay.searchSheet')}
      onOpenChange={props.onOpenChange}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          apply(draft())
        }}
      >
        <TextField
          autocomplete="off"
          clearLabel={t('lobby.quickPlay.clearSearch')}
          enterkeyhint="search"
          label={t('lobby.quickPlay.search')}
          value={draft()}
          onValueChange={setDraft}
        />
      </form>

      <p role="status" {...attrs(text.body3, styles.empty)}>
        <Show when={props.isLoaded && suggestions().length === 0}>{t('lobby.quickPlay.noChampions')}</Show>
      </p>

      <ul aria-label={t('lobby.quickPlay.searchSuggestions')} {...attrs(styles.list)}>
        <For each={suggestions()}>
          {(champion) => {
            return (
              <li>
                <button
                  type="button"
                  {...attrs(text.marcellus16, styles.suggestion)}
                  onClick={() => {
                    apply(champion.name)
                  }}
                >
                  {champion.name}
                </button>
              </li>
            )
          }}
        </For>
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
    marginBlockEnd: { ':empty': { '@container app (max-height: 500px)': -10, default: 0 }, default: 0 },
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
