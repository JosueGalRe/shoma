import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

// Figma "Decoration" behind the picks: two nested mana-400 frames, open at the sides, drawn from its six 2px strokes
export function PicksDecoration() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      preserveAspectRatio="none"
      stroke="currentColor"
      stroke-width="2"
      viewBox="0 0 345 396"
      width="345"
      {...attrs(styles.root)}
    >
      <path
        d="M1 164V1H344V164M1 231V395H90M344 232V395H256M29 281V29H316V281M29 300V367H90M316 300V367H256"
        vector-effect="non-scaling-stroke"
      />
    </svg>
  )
}

// As in the picks' panel
const SPARE = '(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 566px)'

const styles = create({
  // Figma: 396 tall and 53 below the top of the champion's circle, centered under it; shorter with the picks
  root: {
    color: color.textLabel,
    height: `clamp(188px, 188px + ${SPARE} * 0.8157, 396px)`,
    left: '50%',
    pointerEvents: 'none',
    position: 'absolute',
    top: `clamp(22px, 22px + ${SPARE} * 0.1216, 53px)`,
    transform: 'translateX(-50%)',
  },
})
