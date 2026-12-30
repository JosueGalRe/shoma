import { For } from 'solid-js'

import { BottomNav, BottomNavTab } from '@shoma/ui/bottom-nav'
import { Icon } from '@shoma/ui/icon'
import { Tabs, TabsPanel } from '@shoma/ui/tabs'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import type { IconName } from '@shoma/ui/icon'

const sections: readonly { icon: IconName; label: string; value: string }[] = [
  { icon: 'champion', label: 'Champion', value: 'champion' },
  { icon: 'spell', label: 'Spell', value: 'spell' },
  { icon: 'dashboard', label: 'Picks', value: 'picks' },
  { icon: 'rune', label: 'Rune', value: 'rune' },
  { icon: 'sentinel', label: 'Wards', value: 'wards' },
]

// Champ select's sections in Summoner's Rift draft
export function BottomNavShowcase() {
  return (
    <section {...attrs(styles.section)}>
      <h2 {...attrs(text.heading3, styles.heading)}>BottomNav</h2>

      <Tabs defaultValue="champion" style={styles.screen}>
        <For each={sections}>
          {(section) => {
            return (
              <TabsPanel style={styles.panel} value={section.value}>
                {`${section.label} section`}
              </TabsPanel>
            )
          }}
        </For>

        <BottomNav aria-label="Champ select">
          <For each={sections}>
            {(section) => {
              return (
                <BottomNavTab icon={<Icon name={section.icon} />} value={section.value}>
                  {section.label}
                </BottomNavTab>
              )
            }}
          </For>
        </BottomNav>
      </Tabs>
    </section>
  )
}

const styles = create({
  heading: {
    margin: 0,
  },
  panel: {
    color: color.textSecondary,
    paddingBlock: 24,
  },
  // Full bleed like the Figma's 412px bar
  screen: {
    marginInline: -24,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
  },
})
