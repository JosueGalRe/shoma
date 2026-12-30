import { flush, For, Show } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { getRecentSessions } from '../recent-sessions-store'

import { ConnectHeader } from './connect-header'

import type { RecentSessionsScreenProps } from './recent-sessions-screen-types'

// Figma "Recent Sessions" (480:15302): the Conduits paired before, to reconnect with a tap. The code under the name and
// The button that removes the row aren't in the Figma
export function RecentSessionsScreen(props: RecentSessionsScreenProps) {
  const { t } = useTranslation()

  return (
    <>
      <ConnectHeader
        title={t('connection.recentSessions')}
        onBack={() => {
          props.onClose()
        }}
      />

      <main {...attrs(styles.root)}>
        <ul {...attrs(styles.list)}>
          <For
            each={props.sessions}
            keyed={(session) => {
              return session.code
            }}
          >
            {(session) => {
              return (
                <li {...attrs(styles.item)}>
                  <button
                    type="button"
                    onClick={() => {
                      props.onReconnect(session().code)
                    }}
                    {...attrs(styles.reconnect)}
                  >
                    <span {...attrs(text.heading3, styles.name)}>{session().deviceName ?? session().code}</span>

                    <Show when={session().deviceName}>
                      <span {...attrs(text.body4, styles.code)}>{session().code}</span>
                    </Show>
                  </button>

                  <IconButton
                    aria-label={t('connection.removeRecentSession', { name: session().deviceName ?? session().code })}
                    onClick={(event: MouseEvent) => {
                      if (event.currentTarget instanceof HTMLElement) {
                        removeSession({
                          button: event.currentTarget,
                          code: session().code,
                          onClose: props.onClose,
                          onRemove: props.onRemove,
                        })
                      }
                    }}
                  >
                    <Icon name="close" />
                  </IconButton>
                </li>
              )
            }}
          </For>
        </ul>
      </main>
    </>
  )
}

interface RemoveSessionOptions {
  button: HTMLElement
  code: string
  onClose: () => void
  onRemove: (code: string) => void
}

function removeSession({ button, code, onClose, onRemove }: RemoveSessionOptions): void {
  const row = button.closest('li')
  const list = row?.parentElement
  const neighbor = row?.nextElementSibling ?? row?.previousElementSibling

  slideUpAfter(row, () => {
    onRemove(code)
  })

  // What's left, not what was on screen: another tab may have removed or added some
  if (getRecentSessions().length === 0) {
    onClose()

    return
  }

  // Not on the next remove button, which a second press would hit
  const focusedRow = neighbor?.isConnected ? neighbor : list?.firstElementChild

  focusedRow?.querySelector('button')?.focus()
}

// The rows under the removed one slide into its place instead of jumping
function slideUpAfter(row: Element | null, removeRow: () => void): void {
  const rows = [...(row?.parentElement?.children ?? [])]
  const following = row ? rows.slice(rows.indexOf(row) + 1) : []
  const height = row?.getBoundingClientRect().height ?? 0

  removeRow()
  flush()

  if (typeof Element.prototype.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return
  }

  for (const item of following) {
    item.animate([{ transform: `translateY(${height}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' })
  }
}

const styles = create({
  code: {
    color: color.textSecondary,
  },
  item: {
    alignItems: 'center',
    borderBottomWidth: { ':last-child': 0, default: 1 },
    borderColor: color.text,
    borderStyle: 'solid',
    display: 'flex',
    gap: 8,
    paddingInlineEnd: 8,
  },
  list: {
    borderColor: color.text,
    borderRadius: 8,
    borderStyle: 'solid',
    borderWidth: 1,
    marginInline: 'auto',
    maxWidth: 348,
    overflow: 'hidden',
  },
  // A long PC name ends in an ellipsis
  name: {
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  reconnect: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'flex-start',
    backgroundColor: { ':active': color.pressed, default: 'transparent' },
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 2,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 0,
    outlineColor: color.focusRing,
    outlineOffset: -2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 10,
    textAlign: 'start',
    touchAction: 'manipulation',
  },
  root: {
    paddingBlock: 32,
    paddingInline: 24,
  },
})
