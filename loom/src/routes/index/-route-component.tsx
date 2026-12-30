import { ConnectScreen } from '@/features/connect'
import { useInstallPrompt } from '@/features/install'
import { useTranslation } from '@/i18n'

export function IndexRouteComponent() {
  const { t } = useTranslation()
  const { canInstall, promptInstall } = useInstallPrompt()

  return (
    <ConnectScreen
      installButtonLabel={canInstall() ? t('pwa.install') : undefined}
      onInstallClick={() => {
        void promptInstall()
      }}
    />
  )
}
