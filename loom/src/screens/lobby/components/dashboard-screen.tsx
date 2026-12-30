import { createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Chip } from '@shoma/ui/chip'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { TopBar } from '@/components/layout/top-bar'
import { Logo } from '@/components/logo'
import { useNavigationStore } from '@/core/navigation'
import { useRelayStore } from '@/core/state/relay-store'
import { useTranslation } from '@/i18n'

import { SettingsSheet } from './settings-sheet'

// Figma "Dashboard": connected with no lobby yet, the way into the create-lobby steps. DISCONNECTED (Figma Errors)
// While the relay is away, until the session comes back by itself
export function DashboardScreen() {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const relay = useRelayStore()
  const [isSettingsOpen, setIsSettingsOpen] = createSignal(false)
  const isLost = () => {
    return relay.status === 'lost'
  }

  return (
    <div {...attrs(styles.screen)}>
      <ScreenBackground image="/backgrounds/dashboard.webp" />

      <TopBar
        title={<Logo size="small" />}
        onOpenSettings={() => {
          setIsSettingsOpen(true)
        }}
      />

      <main {...attrs(styles.content)}>
        <Chip style={isLost() ? styles.lostChip : undefined}>
          {t(isLost() ? 'connection.status.disconnected' : 'connection.status.connected')}
        </Chip>

        <hr {...attrs(styles.divider)} />

        <div>
          <h1 {...attrs(text.heading2, styles.welcome)}>{t('dashboard.welcome')}</h1>

          <p {...attrs(text.heading2, styles.welcome)}>{t('dashboard.ready')}</p>
        </div>

        <Button
          disabled={isLost()}
          onClick={() => {
            navigation.pushScreen({ screen: 'create-lobby' })
          }}
        >
          {t('dashboard.createLobby')}
        </Button>
      </main>

      <SettingsSheet open={isSettingsOpen()} onOpenChange={setIsSettingsOpen} />
    </div>
  )
}

const styles = create({
  content: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 30,
    justifyContent: 'center',
    // The Figma sits the block about 30px above the screen's center
    paddingBlockEnd: 128,
    paddingInline: 16,
  },
  divider: {
    backgroundColor: color.text,
    borderWidth: 0,
    height: 1,
    margin: 0,
    width: 227,
  },
  lostChip: {
    backgroundColor: color.chipLost,
    color: color.text,
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
  welcome: {
    color: color.text,
    margin: 0,
    textAlign: 'center',
  },
})
