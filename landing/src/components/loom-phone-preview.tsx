import { Show } from '@solidjs/web'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'

import { ChampionPreview } from './champion-preview'
import { LobbyPreview } from './lobby-preview'
import { ReadyCheckPreview } from './ready-check-preview'

import type { StyleXStyles } from '@stylexjs/stylex'

export type PhoneScene = 'champ-select' | 'lobby' | 'match-found' | 'queue'

export interface LoomPhonePreviewProps {
  readonly initialChampion?: string
  readonly onSceneChange: (scene: PhoneScene) => void
  readonly scene: PhoneScene
  readonly style?: StyleXStyles
}

export function LoomPhonePreview(props: LoomPhonePreviewProps) {
  const messages = useMessages()

  return (
    <div aria-label={messages().loom.preview} role="group" {...attrs(styles.device, props.style)}>
      <div data-phone-viewport {...attrs(styles.viewport)}>
        <div {...attrs(styles.screen)}>
          <Show
            when={props.scene === 'champ-select'}
            fallback={
              <>
                <LobbyPreview scene={props.scene} onSceneChange={props.onSceneChange} />

                <Show when={props.scene === 'match-found'}>
                  <ReadyCheckPreview onSceneChange={props.onSceneChange} />
                </Show>
              </>
            }
          >
            <ChampionPreview initialChampion={props.initialChampion ?? 'Ahri'} onSceneChange={props.onSceneChange} />
          </Show>
        </div>
      </div>
    </div>
  )
}

const styles = create({
  device: {
    '::after': {
      backgroundColor: 'rgb(201 222 228 / 28%)',
      borderRadius: 4,
      content: '""',
      height: 4,
      marginBlock: 8,
      marginInline: 'auto',
      width: 78,
    },
    '::before': {
      backgroundColor: 'rgb(146 180 195 / 22%)',
      borderRadius: 4,
      content: '""',
      height: 4,
      marginBlock: 8,
      marginInline: 'auto',
      width: 48,
    },
    backgroundColor: '#050a10',
    borderColor: 'rgb(146 180 195 / 32%)',
    borderRadius: 28,
    borderStyle: 'solid',
    borderWidth: 1,
    boxShadow: '0 32px 72px rgb(1 6 12 / 80%), inset 0 1px 0 rgb(201 222 228 / 22%)',
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    maxWidth: 320,
    minWidth: 0,
    paddingInline: 8,
    width: '100%',
  },
  // Scale all Loom controls together. The Figma's 40px Android status bar belongs to the OS.
  screen: {
    height: 877,
    position: 'absolute',
    transform: 'scale(tan(atan2(100cqw, 412px)))',
    transformOrigin: 'top left',
    width: 412,
  },
  viewport: {
    aspectRatio: '412 / 877',
    backgroundColor: color.background,
    borderRadius: 20,
    containerType: 'inline-size',
    overflow: 'clip',
    position: 'relative',
    width: '100%',
  },
})
