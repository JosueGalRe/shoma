import { For } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { toast } from '@shoma/ui/tokens/toast.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { readRole } from '@/core/lcu/parsers/lobby'
import { useNavigationStore } from '@/core/navigation'
import { PositionOption } from '@/features/lobby/components/position-option'
import { setSlotPosition } from '@/features/lobby/utils/quick-play-slots'
import { useTranslation } from '@/i18n'

import { QuickPlayScreen } from './quick-play-screen'

import type { QuickPlayPickerProps } from './quick-play-screen-types'
import type { LobbyRole } from '@/features/lobby/lobby-store'

const POSITIONS: LobbyRole[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']

// Figma Swift Play "Select Position": the option's position, in mana for option I and shimmer for II. Taking the other
// Option's position swaps the two, as in the client; PRIORITY marks the ones matchmaking is short of
export function QuickPlayPositionScreen(props: QuickPlayPickerProps) {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const current = createMemo(() => {
    return props.quickPlay.slots[props.option]?.positionPreference ?? 'UNSELECTED'
  })
  // None until picked here, for the option's own as it is by then
  const [picked, setPicked] = createSignal<LobbyRole>()
  const position = createMemo(() => {
    return picked() ?? current()
  })
  const preview = createMemo(() => {
    return setSlotPosition(props.quickPlay.slots, { option: props.option, position: position() }, [])
  })

  function goToLobby() {
    navigation.goBack({ screen: 'lobby' })
  }

  function readPriority(role: LobbyRole) {
    const currentPreview = preview()

    if (readRole(currentPreview[0]?.positionPreference) === role) {
      return 'primary'
    }

    return readRole(currentPreview[1]?.positionPreference) === role ? 'secondary' : null
  }

  return (
    <QuickPlayScreen
      confirmDisabled={readRole(position()) === 'UNSELECTED' || props.quickPlay.isPending}
      hasError={props.quickPlay.error !== null}
      title={t('lobby.selectPosition')}
      onConfirm={() => {
        const nextPosition = position()

        if (nextPosition === current()) {
          goToLobby()

          return
        }

        props.quickPlay.setPosition(props.option, nextPosition, goToLobby)
      }}
    >
      <div {...attrs(styles.grid)}>
        <For each={POSITIONS}>
          {(role) => {
            return (
              <PositionOption
                caption={props.quickPlay.scarcePositions.includes(role) ? t('lobby.quickPlay.priority') : null}
                priority={readPriority(role)}
                role={role}
                onToggle={() => {
                  setPicked(role)
                }}
              />
            )
          }}
        </For>
      </div>
    </QuickPlayScreen>
  )
}

const styles = create({
  grid: {
    display: 'grid',
    gap: 16,
    gridTemplateColumns: '1fr 1fr',
    // To scroll the last ones above a toast
    marginBlockEnd: toast.room,
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'margin-block-end',
    transitionTimingFunction: 'ease-out',
  },
})
