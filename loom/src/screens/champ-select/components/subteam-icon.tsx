import { Show } from '@solidjs/web'

import { FadeImage } from '@shoma/ui/fade-image'
import { create } from '@stylexjs/stylex'

import { ARENA_SUBTEAMS, arenaSubteamIconUrl } from '@/features/champ-select/arena'
import { useTranslation } from '@/i18n'

interface SubteamIconProps {
  subteam: number
}

export function SubteamIcon(props: SubteamIconProps) {
  const { t } = useTranslation()
  const name = () => {
    return ARENA_SUBTEAMS[props.subteam]
  }

  return (
    <Show when={name()}>
      {(subteamName) => {
        return (
          <FadeImage
            alt={t(`champSelect.subteams.${subteamName()}`)}
            src={arenaSubteamIconUrl(subteamName())}
            style={styles.subteamIcon}
          />
        )
      }}
    </Show>
  )
}

const styles = create({
  // Figma Arena: each rival team's icon at its row's start
  subteamIcon: {
    aspectRatio: '1',
    flexShrink: 0,
    height: 'auto',
    maxWidth: '100%',
    width: 28,
  },
})
