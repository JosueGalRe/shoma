import { Match, Switch } from '@solidjs/web'

import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { useTranslation } from '@/i18n'

import type { BanRowSlotProps } from './champ-select-screen-types'

// A slot of the ban row: the banned champion's art, the ban mark when the ban was none, or an empty frame while it's
// Still to come. Its edge takes the team's color, as the team strip's circles
export function BanRowSlot(props: BanRowSlotProps) {
  const { t } = useTranslation()
  const team = () => {
    return props.isAlly ? styles.ally : styles.enemy
  }

  return (
    <Switch
      fallback={
        <div aria-label={props.name} role="img" {...attrs(styles.frame, team())}>
          <FadeImage
            src={communityDragonGameDataUrl(`/lol-game-data/assets/v1/champion-icons/${props.championId}.png`)}
            style={styles.image}
          />
        </div>
      }
    >
      <Match when={props.isPending}>
        <div aria-label={t('champSelect.banPending')} role="img" {...attrs(styles.frame, team())} />
      </Match>

      <Match when={!props.championId || props.championId <= 0}>
        <div aria-label={t('champSelect.noBan')} role="img" {...attrs(styles.frame, team(), styles.empty)}>
          <Icon name="block" size={16} />
        </div>
      </Match>
    </Switch>
  )
}

const styles = create({
  ally: {
    borderColor: color.info,
  },
  empty: {
    alignItems: 'center',
    color: color.textSecondary,
    display: 'flex',
    justifyContent: 'center',
  },
  enemy: {
    borderColor: color.tileBorder,
  },
  // 32px, shrinking with the row on narrow phones. A width rather than a flex basis, so an empty slot sizes the team as
  // A filled one does and the row keeps its size while the bans come in
  frame: {
    aspectRatio: '1',
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    flexShrink: 1,
    minWidth: 0,
    overflow: 'hidden',
    width: 32,
  },
  image: {
    display: 'block',
    height: '100%',
    objectFit: 'cover',
    width: '100%',
  },
})
