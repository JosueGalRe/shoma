import { createSignal, Show } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { formatLogs } from '@/core/logger'
import { useTranslation } from '@/i18n/use-translation'

export function CopyLogsButton() {
  const { t } = useTranslation()
  const [status, setStatus] = createSignal<'logsCopied' | 'copyFailed' | 'noLogs' | null>(null)

  async function copyLogs(): Promise<void> {
    const logs = formatLogs()

    if (!logs) {
      setStatus('noLogs')

      return
    }

    setStatus(null)

    try {
      await navigator.clipboard.writeText(logs)
      setStatus('logsCopied')
    } catch {
      setStatus('copyFailed')
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          void copyLogs()
        }}
      >
        {t('settings.diagnostics.copyLogs')}
      </Button>

      <Show when={status()}>
        {(key) => {
          return (
            <p role="status" {...attrs(text.body4, styles.description)}>
              {t(`settings.diagnostics.${key()}`)}
            </p>
          )
        }}
      </Show>
    </>
  )
}

const styles = create({
  description: {
    color: color.textSecondary,
  },
})
