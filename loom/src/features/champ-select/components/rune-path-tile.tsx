import { RoundTile } from '@shoma/ui/round-tile'
import { create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'

import { RunePathIcon } from './rune-path-icon'

import type { PerkStyle } from '@/core/lcu/parsers/perks'

interface RunePathTileProps {
  row: 'primary' | 'secondary'
  style: PerkStyle
}

export function RunePathTile(props: RunePathTileProps) {
  return (
    <RoundTile
      image={<RunePathIcon iconUrl={communityDragonGameDataUrl(props.style.iconPath)} styleId={props.style.id} />}
      label={props.style.name}
      size="medium"
      style={[styles.path, styles.pathTransition(`rune-path-${props.row}-${props.style.id}`)]}
      value={String(props.style.id)}
    />
  )
}

// Figma's sizes at 412px wide, shrunk so five paths and four keystones still fit at 375
const PATH_SIZE = 'clamp(48px, 21.6vw - 25px, 64px)'

const styles = create({
  path: {
    height: PATH_SIZE,
    width: PATH_SIZE,
  },
  // eslint-disable-next-line arrow-body-style -- StyleX only compiles dynamic styles written as (x) => ({ ... })
  pathTransition: (name: string) => ({ viewTransitionName: name }),
})
