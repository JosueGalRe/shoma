import { For, Show } from '@solidjs/web'
import { createSignal, onSettled, useContext } from 'solid-js'

import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { LocaleContext } from '../i18n/locale'
import { LOCALE_METADATA, PRERENDER_ROUTES } from '../i18n/locale-config'
import { landingActions } from '../landing-styles'

import type { LocaleMeta } from '../i18n/locale-config'

const INLINE_LOCALE_LIMIT = 3

export interface LanguageOption {
  readonly code: string
  readonly hreflang: string
  readonly nativeName: string
  readonly shortLabel: string
}

interface LanguageSwitcherProps {
  readonly label: string
  readonly onSelect?: (code: string) => void
  readonly options?: readonly LanguageOption[]
  readonly selectedCode?: string
}

export function LanguageSwitcher(props: LanguageSwitcherProps) {
  const context = useContext(LocaleContext)
  const [isOpen, setIsOpen] = createSignal(false)
  const [menuContainer, setMenuContainer] = createSignal<HTMLDivElement | null>(null)

  const options = (): readonly LanguageOption[] => {
    return props.options ?? PRERENDER_ROUTES
  }

  const currentCode = (): string => {
    return props.selectedCode ?? context?.locale() ?? PRERENDER_ROUTES[0].code
  }

  const currentOption = (): LanguageOption => {
    const active = currentCode()

    return (
      options().find((option) => {
        return option.code === active
      }) ?? LOCALE_METADATA[PRERENDER_ROUTES[0].code]
    )
  }

  function selectOption(code: string) {
    setIsOpen(false)

    if (props.onSelect) {
      props.onSelect(code)

      return
    }

    const match = PRERENDER_ROUTES.find((route: LocaleMeta) => {
      return route.code === code
    })

    if (match && context) {
      context.setLocale(match.code)
    }
  }

  function handlePointerDown(event: PointerEvent) {
    const container = menuContainer()

    if (!isOpen() || !container) {
      return
    }

    if (event.target instanceof Node && !container.contains(event.target)) {
      setIsOpen(false)
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (isOpen() && event.key === 'Escape') {
      setIsOpen(false)
    }
  }

  onSettled(() => {
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  })

  return (
    <Show
      when={options().length > INLINE_LOCALE_LIMIT}
      fallback={
        <div aria-label={props.label} role="group" {...attrs(styles.group)}>
          <For each={options()}>
            {(option) => {
              const selected = () => {
                return currentCode() === option.code
              }

              return (
                <button
                  aria-pressed={selected() ? 'true' : 'false'}
                  lang={option.hreflang}
                  type="button"
                  {...attrs(landingActions.navLink, styles.choice, selected() && styles.selected)}
                  onClick={() => {
                    selectOption(option.code)
                  }}
                >
                  {option.shortLabel}
                </button>
              )
            }}
          </For>
        </div>
      }
    >
      <div ref={setMenuContainer} {...attrs(styles.dropdown)}>
        <button
          aria-expanded={isOpen() ? 'true' : 'false'}
          aria-haspopup="listbox"
          aria-label={props.label}
          type="button"
          {...attrs(landingActions.navLink, styles.trigger, isOpen() && styles.selected)}
          onClick={() => {
            setIsOpen((open) => {
              return !open
            })
          }}
        >
          <span>{currentOption().shortLabel}</span>

          <svg
            aria-hidden="true"
            height="12"
            viewBox="0 0 12 12"
            width="12"
            {...attrs(styles.chevron, isOpen() && styles.chevronOpen)}
          >
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-linecap="square" stroke-width="1.4" />
          </svg>
        </button>

        <Show when={isOpen()}>
          <div aria-label={props.label} role="listbox" {...attrs(styles.menu)}>
            <For each={options()}>
              {(option) => {
                const selected = () => {
                  return currentCode() === option.code
                }

                return (
                  <button
                    aria-selected={selected() ? 'true' : 'false'}
                    lang={option.hreflang}
                    role="option"
                    type="button"
                    {...attrs(styles.menuItem, selected() && styles.selected)}
                    onClick={() => {
                      selectOption(option.code)
                    }}
                  >
                    <span {...attrs(styles.nativeName)}>{option.nativeName}</span>

                    <span {...attrs(styles.shortCode)}>{option.shortLabel}</span>
                  </button>
                )
              }}
            </For>
          </div>
        </Show>
      </div>
    </Show>
  )
}

const mobile = '@media (max-width: 760px)'
const styles = create({
  chevron: {
    flexShrink: 0,
    transitionDuration: '150ms',
    transitionProperty: 'transform',
  },
  chevronOpen: {
    transform: 'rotate(180deg)',
  },
  choice: {
    backgroundColor: { ':hover': 'rgb(81 148 167 / 12%)', default: 'transparent' },
    cursor: 'pointer',
    minHeight: { default: 36, [mobile]: 44 },
    outlineOffset: -2,
    transitionProperty: 'background-color, color',
    width: { default: 36, [mobile]: 44 },
  },
  dropdown: {
    flexShrink: 0,
    position: 'relative',
  },
  group: { boxShadow: `inset 0 0 0 1px ${color.border}`, display: 'flex', flexShrink: 0 },
  menu: {
    backdropFilter: 'blur(12px)',
    backgroundColor: 'rgb(11 18 25 / 96%)',
    borderColor: color.borderStrong,
    borderStyle: 'solid',
    borderWidth: 1,
    boxShadow: '0 12px 28px rgb(0 0 0 / 45%)',
    display: 'flex',
    flexDirection: 'column',
    insetInlineEnd: 0,
    maxHeight: 280,
    minWidth: 176,
    overflowY: 'auto',
    position: 'absolute',
    top: 'calc(100% + 6px)',
    zIndex: 40,
  },
  menuItem: {
    alignItems: 'center',
    backgroundColor: { ':hover': 'rgb(81 148 167 / 16%)', default: 'transparent' },
    borderWidth: 0,
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    fontFamily: font.body,
    fontSize: '0.875rem',
    gap: 12,
    justifyContent: 'space-between',
    minHeight: 40,
    paddingBlock: 8,
    paddingInline: 12,
    textAlign: 'start',
    transitionDuration: '120ms',
    transitionProperty: 'background-color, color',
    width: '100%',
  },
  nativeName: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  selected: {
    backgroundColor: { ':hover': 'rgb(220 201 154 / 18%)', default: 'rgb(220 201 154 / 10%)' },
    color: { ':hover': '#dcc99a', default: '#dcc99a' },
  },
  shortCode: {
    color: color.textSecondary,
    fontFamily: font.display,
    fontSize: '0.7rem',
    letterSpacing: '0.08em',
  },
  trigger: {
    alignItems: 'center',
    backgroundColor: { ':hover': 'rgb(81 148 167 / 12%)', default: 'transparent' },
    boxShadow: `inset 0 0 0 1px ${color.border}`,
    cursor: 'pointer',
    display: 'inline-flex',
    gap: 6,
    justifyContent: 'center',
    minHeight: { default: 36, [mobile]: 44 },
    minWidth: { default: 56, [mobile]: 60 },
    outlineOffset: -2,
    paddingInline: 10,
    transitionProperty: 'background-color, color',
  },
})
