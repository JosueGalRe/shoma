import { Match, Switch } from '@solidjs/web'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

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
  return (
    <div aria-label="Loom phone preview" role="group" {...attrs(styles.device, props.style)}>
      <div {...attrs(styles.screen)}>
        <Switch>
          <Match when={props.scene === 'match-found'}>
            <ReadyCheckPreview onSceneChange={props.onSceneChange} />
          </Match>

          <Match when={props.scene === 'champ-select'}>
            <ChampionPreview initialChampion={props.initialChampion ?? 'Ahri'} />
          </Match>

          <Match when={props.scene === 'queue' || props.scene === 'lobby'}>
            <LobbyPreview queued={props.scene === 'queue'} onSceneChange={props.onSceneChange} />
          </Match>
        </Switch>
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
  screen: {
    backgroundColor: color.background,
    backgroundImage: `radial-gradient(ellipse at top, rgb(129 190 251 / 12%), transparent 55%),
      linear-gradient(transparent 72%, rgb(2 13 24 / 70%)),
      linear-gradient(${color.artScrim}, rgb(7 12 17 / 88%) 88%), url("/backgrounds/dashboard.webp")`,
    backgroundPosition: 'center top',
    backgroundSize: 'cover',
    borderColor: 'rgb(58 105 119 / 45%)',
    borderRadius: 20,
    borderStyle: 'solid',
    borderWidth: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    justifyContent: 'center',
    minHeight: 416,
    overflowWrap: 'anywhere',
    paddingBlock: 16,
    paddingInline: 14,
  },
})
