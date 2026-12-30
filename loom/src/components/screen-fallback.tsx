import { Loader } from '@shoma/ui/loader'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

export function ScreenFallback() {
  const { t } = useTranslation()

  return (
    <main {...attrs(styles.loading)}>
      <Loader aria-label={t('common.loading')} />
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
