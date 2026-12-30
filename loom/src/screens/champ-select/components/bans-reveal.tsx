import { ScrollArea } from '@shoma/ui/scroll-area'
import { create } from '@stylexjs/stylex'

import { BansRevealTeam } from './bans-reveal-team'

import type { BansRevealProps } from './champ-select-screen-types'

// Figma "Bans locked in": both teams' bans over the grid for the few seconds the client reveals them, a row each, so
// They fit any phone without a scroll
export function BansReveal(props: BansRevealProps) {
  return (
    <ScrollArea contentStyle={styles.content} style={styles.scroll}>
      <BansRevealTeam isAlly champSelect={props.champSelect} />

      <BansRevealTeam champSelect={props.champSelect} isAlly={false} />
    </ScrollArea>
  )
}

const styles = create({
  // Centered in the room the grid leaves
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 32,
    justifyContent: 'center',
    minHeight: '100%',
    paddingBlock: 16,
    paddingInline: 24,
  },
  scroll: {
    flexGrow: 1,
  },
})
