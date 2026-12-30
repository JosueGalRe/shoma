import { Show } from '@solidjs/web'
import { onCleanup } from 'solid-js'

import { BottomNav, BottomNavTab } from '@shoma/ui/bottom-nav'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { screenFoot } from '@/components/layout/toast-feet'
import { useTranslation } from '@/i18n'

interface ChampSelectFootProps {
  hasCompanions: boolean
  hasEmotes: boolean
  hasRunes: boolean
  hasWards: boolean
  isPickingCards: boolean
  setActionSlot: (element: HTMLDivElement | null) => void
}

// Separate component inside <Show when={!isStarting()}> so screenFoot cleans up its height when the footer unmounts
export function ChampSelectFoot(props: ChampSelectFootProps) {
  const { t } = useTranslation()
  const footRef = screenFoot()

  onCleanup(() => {
    props.setActionSlot(null)
  })

  return (
    <div ref={footRef} data-sections="" {...attrs(styles.foot)}>
      <div ref={props.setActionSlot} {...attrs(styles.action)} />

      <BottomNav aria-label={t('champSelect.sections')} dense={props.hasRunes && props.hasCompanions && props.hasEmotes}>
        <BottomNavTab icon={<Icon name="champion" />} value="champion">
          {t('champSelect.champion')}
        </BottomNavTab>

        <Show when={!props.isPickingCards}>
          <BottomNavTab icon={<Icon name="spell" />} value="spell">
            {t('champSelect.spell')}
          </BottomNavTab>
        </Show>

        <BottomNavTab icon={<Icon name="dashboard" />} value="picks">
          {t('champSelect.picks')}
        </BottomNavTab>

        <Show when={props.hasRunes}>
          <BottomNavTab icon={<Icon name="rune" />} value="rune">
            {t('champSelect.rune')}
          </BottomNavTab>
        </Show>

        <Show when={props.hasWards}>
          <BottomNavTab icon={<Icon name="sentinel" />} value="ward">
            {t('champSelect.wards')}
          </BottomNavTab>
        </Show>

        <Show when={props.hasCompanions}>
          <BottomNavTab icon={<Icon name="tacticians" />} value="companion">
            {t('champSelect.companions.tab')}
          </BottomNavTab>
        </Show>

        <Show when={props.hasEmotes}>
          <BottomNavTab icon={<Icon name="emote" />} value="emote">
            {t('champSelect.emotes.title')}
          </BottomNavTab>
        </Show>
      </BottomNav>
    </div>
  )
}

const styles = create({
  // Figma "Bottom Action": 16 above and below the button, 24 at the sides; gone when the section has no button
  action: {
    backgroundColor: color.background,
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    paddingBlock: { ':empty': 0, default: 16 },
    paddingInline: 24,
  },
  foot: {
    bottom: 0,
    flexShrink: 0,
    position: { '@container app (max-height: 500px)': 'sticky', default: 'static' },
    zIndex: { '@container app (max-height: 500px)': 1, default: 'auto' },
  },
})
