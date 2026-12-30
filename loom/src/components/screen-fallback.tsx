import { Show } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

interface ScreenFallbackProps {
  retry?: () => void
}

export function ScreenFallback(props: ScreenFallbackProps) {
  const { t } = useTranslation()

  return (
    <main {...attrs(styles.loading)}>
      <Show fallback={<Loader aria-label={t('common.loading')} />} when={props.retry}>
        <Button
          onClick={() => {
            props.retry?.()
          }}
        >
          {t('common.retry')}
        </Button>
      </Show>
    </main>
  )
}

const styles = create({
  loading: {
    alignItems: 'center',
    display: 'flex',
    flexGrow: 1,
    justifyContent: 'center',
    minHeight: 0,
  },
})
