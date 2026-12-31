import { createSignal, onCleanup } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'

import type { StyleXStyles } from '@stylexjs/stylex'

interface ConduitConnectionCodeProps {
  readonly code: string
  readonly style: StyleXStyles
}

export function ConduitConnectionCode(props: ConduitConnectionCodeProps) {
  const messages = useMessages()
  const [copyLabel, setCopyLabel] = createSignal<'copy' | 'copied' | 'failed'>('copy')
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined
  let request = 0

  onCleanup(() => {
    request += 1
    globalThis.clearTimeout(timer)
  })

  async function copyCode() {
    request += 1

    const current = request
    let copied = false

    globalThis.clearTimeout(timer)

    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(props.code)
        copied = true
      } else if (document.execCommand) {
        // The Clipboard API is unavailable on local HTTP previews.
        const field = document.createElement('textarea')
        const focus = document.activeElement

        field.value = props.code
        field.readOnly = true
        field.style.position = 'fixed'
        field.style.opacity = '0'
        document.body.append(field)

        try {
          field.select()
          copied = document.execCommand('copy')
        } finally {
          field.remove()

          if (focus instanceof HTMLElement) {
            focus.focus({ preventScroll: true })
          }
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException)) {
        throw error
      }
    }

    if (current !== request) {
      return
    }

    setCopyLabel(copied ? 'copied' : 'failed')

    timer = globalThis.setTimeout(() => {
      setCopyLabel('copy')
    }, 2000)
  }

  return (
    <>
      <span {...attrs(styles.digits)}>{`${props.code.slice(0, 3)} ${props.code.slice(3)}`}</span>

      <Button aria-live="polite" style={[props.style, styles.copy]} variant="secondary" onClick={copyCode}>
        {messages().conduit[copyLabel()]}
      </Button>
    </>
  )
}

const styles = create({
  copy: { fontSize: 16, height: 48, left: 55.5, position: 'absolute', top: 247.5, width: 211 },
  digits: {
    color: '#fff9eb',
    fontFamily: font.display,
    fontSize: 47,
    left: 26,
    letterSpacing: 3,
    lineHeight: '60px',
    position: 'absolute',
    textAlign: 'center',
    top: 161,
    width: 270,
  },
})
