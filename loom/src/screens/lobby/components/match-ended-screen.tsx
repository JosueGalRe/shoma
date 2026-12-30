import { useDismissEndOfGameStats } from '@/core/lcu/lcu-mutations'
import { useTranslation } from '@/i18n'

import { MatchStatusScreen } from './match-status-screen'

// Mounted while this match's end lasts, so what its Back failed at never shows at the next one's
export function MatchEndedScreen() {
  const { t } = useTranslation()
  const dismissStats = useDismissEndOfGameStats()

  return (
    <MatchStatusScreen
      backDisabled={dismissStats.isPending}
      error={dismissStats.isError ? t('lobby.errors.leaveMatchFailed') : undefined}
      message={t('lobby.matchEnded')}
      onBack={() => {
        void dismissStats.mutate()
      }}
    />
  )
}
