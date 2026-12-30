import { createMemo } from 'solid-js'

import { Tile } from '@shoma/ui/tile'
import { create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { useTranslation } from '@/i18n'

import type { OwnedCompanion } from '@/features/champ-select/cosmetic-utils'

interface CompanionTileProps {
  disabledIds: ReadonlySet<string> | null
  isSaving: boolean
  onInfo: (companionId: number, opener: HTMLElement) => void
  owner: OwnedCompanion
  selectedId: number | null
}

export function CompanionTile(props: CompanionTileProps) {
  const { t } = useTranslation()
  const allowed = createMemo(() => {
    return props.owner.levels.filter(({ contentId }) => {
      return !props.disabledIds?.has(contentId)
    })
  })
  const shown = createMemo(() => {
    return (
      props.owner.levels.find(({ itemId }) => {
        return itemId === props.selectedId
      }) ??
      allowed().at(-1) ??
      props.owner.companion
    )
  })

  return (
    <Tile
      disabled={props.isSaving || allowed().length === 0}
      image={shown().loadoutsIcon ? communityDragonGameDataUrl(shown().loadoutsIcon) : ''}
      infoLabel={t('champSelect.companions.about', { name: shown().name })}
      label={shown().name}
      loading="lazy"
      style={styles.tile}
      value={String(shown().itemId)}
      onInfoClick={(event) => {
        if (event.currentTarget instanceof HTMLElement) {
          props.onInfo(props.owner.companion.itemId, event.currentTarget)
        }
      }}
    />
  )
}

const styles = create({
  tile: {
    aspectRatio: '1',
    height: 'auto',
    width: '100%',
  },
})
