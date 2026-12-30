import { createMemo, Match, Show, Switch } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { useConnectionFlow } from '@/features/connect'
import { PairingForm } from '@/features/connect/components/pairing-form'
import { RecentSessionsScreen } from '@/features/connect/components/recent-sessions-screen'
import { ScanScreen } from '@/features/connect/components/scan-screen'
import { getConnectionStatusMessage, isConnectionPending } from '@/features/connect/connect-utils'
import { useConnectView } from '@/features/connect/hooks/use-connect-view'
import { useInstallPrompt } from '@/features/install'
import { useTranslation } from '@/i18n'

export interface ConnectScreenProps {
  installButtonLabel?: string
  onInstallClick?: () => void
}

// The code form, with the scanner and the recent sessions as screens over it. Any of them connects the same way, and the
// Loader holds the screen until the relay answers
export function ConnectScreen(props: ConnectScreenProps) {
  const { t } = useTranslation()
  const { canInstall, promptInstall } = useInstallPrompt()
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

  const installLabel = createMemo(() => {
    if (canInstall()) {
      return props.installButtonLabel ?? t('pwa.install')
    }

    return props.onInstallClick ? props.installButtonLabel : undefined
  })

  const hasRecentSessions = createMemo(() => {
    return recentSessions().length > 0
  })

  const isConnecting = createMemo(() => {
    return isConnectionPending({ clientState: clientState(), status: status() })
  })

  const openView = createMemo(() => {
    return view() === 'sessions' && !hasRecentSessions() ? undefined : view()
  })

  const activeScreen = createMemo<'connecting' | 'form' | 'scan' | 'sessions'>(() => {
    if (isConnecting()) {
      return 'connecting'
    }

    return openView() ?? 'form'
  })

  const connectAndClose = (nextCode: string) => {
    fillAndConnect(nextCode)
    close()
  }

  const handleInstall = () => {
    if (props.onInstallClick) {
      props.onInstallClick()
    } else {
      void promptInstall()
    }
  }

  return (
    <div {...attrs(styles.screen)}>
      <ScreenBackground />

      <Show when={activeScreen()} keyed>
        {(screen) => {
          return (
            <div {...attrs(styles.content)}>
              <Switch>
                <Match when={screen === 'connecting'}>
                  <main {...attrs(styles.connecting)}>
                    <Loader
                      aria-label={getConnectionStatusMessage(
                        { clientState: clientState(), error: error(), status: status() },
                        t,
                      )}
                      style={styles.loader}
                    />

                    <Button size="medium" variant="tertiary" onClick={handleCancel}>
                      {t('common.cancel')}
                    </Button>
                  </main>
                </Match>

                <Match when={screen === 'scan'}>
                  <ScanScreen autoStart={isScanTapped()} onClose={close} onCode={connectAndClose} />
                </Match>

                <Match when={screen === 'sessions'}>
                  <RecentSessionsScreen
                    sessions={recentSessions()}
                    onClose={close}
                    onReconnect={connectAndClose}
                    onRemove={onRemoveRecent}
                  />
                </Match>

                <Match when={screen === 'form'}>
                  <PairingForm
                    closedView={closedView()}
                    code={code()}
                    error={error()}
                    hasRecentSessions={hasRecentSessions()}
                    onCodeChange={setCode}
                    onConnect={handleConnect}
                    onOpen={open}
                  />
                </Match>
              </Switch>
            </div>
          )
        }}
      </Show>

      <Show when={isConnecting() || !openView()}>
        <footer {...attrs(styles.footer)}>
          <Button
            disabled={!installLabel()}
            size="medium"
            style={!installLabel() && styles.unavailable}
            variant="tertiary"
            onClick={handleInstall}
          >
            {installLabel() ?? t('pwa.install')}
          </Button>

          <a href={__GIT_COMMIT_URL__} rel="noopener noreferrer" target="_blank" {...attrs(text.body4, styles.build)}>
            Build {__GIT_COMMIT_SHORT__}
          </a>
        </footer>
      </Show>
    </div>
  )
}

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

const styles = create({
  build: {
    color: color.textSecondary,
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
  // Keep the button's natural height before the browser offers installation.
  unavailable: {
    visibility: 'hidden',
  },
})
