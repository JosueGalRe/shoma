import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, keyframes, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { getConnectionStatusMessage, isConnectionPending } from '../connect-utils'
import { useConnectView } from '../hooks/use-connect-view'
import { useConnectionFlow } from '../hooks/use-connection-flow'

import { PairingForm } from './pairing-form'
import { RecentSessionsScreen } from './recent-sessions-screen'
import { ScanScreen } from './scan-screen'

import type { ConnectScreenProps } from '../connect-types'

// The code form, with the scanner and the recent sessions as screens over it. Any of them connects the same way, and the
// Loader holds the screen until the relay answers
export function ConnectScreen({ installButtonLabel, onInstallClick }: ConnectScreenProps) {
  const { t } = useTranslation()
  const {
    clientState,
    code,
    error,
    fillAndConnect,
    handleCancel,
    handleConnect,
    onRemoveRecent,
    recentSessions,
    setCode,
    status,
  } = useConnectionFlow()
  const { close, closedView, isScanTapped, open, view } = useConnectView()

  const hasRecentSessions = recentSessions.length > 0
  const isConnecting = isConnectionPending({ clientState, status })
  const openView = view === 'sessions' && !hasRecentSessions ? undefined : view

  const connectAndClose = (nextCode: string) => {
    fillAndConnect(nextCode)
    close()
  }

  const renderScreen = () => {
    if (isConnecting) {
      return (
        <main {...props(styles.connecting)}>
          <Loader aria-label={getConnectionStatusMessage({ clientState, error, status }, t)} style={styles.loader} />

          <Button size="medium" variant="tertiary" onClick={handleCancel}>
            {t('common.cancel')}
          </Button>
        </main>
      )
    }

    if (openView === 'scan') {
      return <ScanScreen autoStart={isScanTapped} onClose={close} onCode={connectAndClose} />
    }

    if (openView === 'sessions') {
      return (
        <RecentSessionsScreen
          sessions={recentSessions}
          onClose={close}
          onReconnect={connectAndClose}
          onRemove={onRemoveRecent}
        />
      )
    }

    return (
      <PairingForm
        closedView={closedView}
        code={code}
        error={error}
        hasRecentSessions={hasRecentSessions}
        onCodeChange={setCode}
        onConnect={handleConnect}
        onOpen={open}
      />
    )
  }

  return (
    <div {...props(styles.screen)}>
      <ScreenBackground />

      <div key={isConnecting ? 'connecting' : openView} {...props(styles.content)}>
        {renderScreen()}
      </div>

      {isConnecting || !openView ? (
        <footer {...props(styles.footer)}>
          {installButtonLabel && onInstallClick ? (
            <Button size="medium" variant="tertiary" onClick={onInstallClick}>
              {installButtonLabel}
            </Button>
          ) : null}

          <a href={__GIT_COMMIT_URL__} rel="noopener noreferrer" target="_blank" {...props(text.body4, styles.build)}>
            Build {__GIT_COMMIT_SHORT__}
          </a>
        </footer>
      ) : null}
    </div>
  )
}

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

const styles = create({
  build: {
    color: color.textMuted,
    textDecoration: 'none',
  },
  connecting: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 40,
    justifyContent: 'center',
  },
  // Remounts when the screens swap, so each fades in instead of cutting
  content: {
    animationDuration: '200ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
  },
  footer: {
    alignItems: 'center',
    animationDuration: '200ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    paddingBlock: 24,
  },
  loader: {
    height: 113,
    width: 113,
  },
  // Native scroll, not ScrollArea: Radix's display:table viewport breaks the flexGrow centering
  screen: {
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    overflowY: 'auto',
  },
})
