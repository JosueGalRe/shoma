import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'
import { SIM_CHAMPIONS } from '../landing-data'

import { ChampionTimer } from './champion-timer'
import { PreviewTopBar } from './preview-top-bar'
import { TeamPreview } from './team-preview'

import type { PhoneScene } from './loom-phone-preview'

interface ChampionPreviewProps {
  readonly initialChampion: string
  readonly onSceneChange: (scene: PhoneScene) => void
}

const lanes = ['All', 'Top', 'Jungle', 'Mid', 'Bot', 'Support'] as const

function art(name: string) {
  return `/preview/${name.toLowerCase().replace(' ', '-')}`
}

export function ChampionPreview(props: ChampionPreviewProps) {
  const messages = useMessages()
  const [selection, setSelection] = createSignal<string>()
  const [locked, setLocked] = createSignal(false)
  const [search, setSearch] = createSignal('')
  const [position, setPosition] = createSignal<(typeof lanes)[number]>('All')
  const [filters, setFilters] = createSignal(false)
  const [teams, setTeams] = createSignal(true)
  const champion = () => {
    return selection() ?? props.initialChampion
  }
  const shown = createMemo(() => {
    const query = search().trim().toLowerCase()

    return SIM_CHAMPIONS.filter((item) => {
      return (position() === 'All' || item.lane === position()) && item.name.toLowerCase().includes(query)
    })
  })

  return (
    <div {...attrs(styles.screen)}>
      <FadeImage src={`${art(champion())}-splash.webp`} style={styles.splash} />

      <PreviewTopBar
        onBack={() => {
          props.onSceneChange('lobby')
        }}
      />

      <ChampionTimer locked={locked()} />

      <div {...attrs(styles.search)}>
        <TextField
          aria-label={messages().loom.searchLabel}
          clearLabel={messages().loom.clear}
          enterkeyhint="search"
          placeholder={
            position() === 'All' ? messages().loom.search : `${messages().loom.search} · ${messages().loom.lanes[position()]}`
          }
          style={styles.field}
          value={search()}
          onValueChange={setSearch}
        />

        <IconButton
          aria-expanded={filters() ? 'true' : 'false'}
          aria-label={messages().loom.filter}
          size="large"
          variant={position() === 'All' ? 'default' : 'filled'}
          onClick={() => {
            setFilters(!filters())
          }}
        >
          <Icon name="sort" size={32} />
        </IconButton>

        <Show when={filters()}>
          <div {...attrs(styles.positions)}>
            <For each={lanes}>
              {(lane) => {
                return (
                  <Button
                    aria-pressed={lane === position() ? 'true' : 'false'}
                    size="medium"
                    style={lane === position() ? styles.active : undefined}
                    variant="tertiary"
                    onClick={() => {
                      setPosition(lane)
                      setFilters(false)
                    }}
                  >
                    {messages().loom.lanes[lane]}
                  </Button>
                )
              }}
            </For>
          </div>
        </Show>
      </div>

      <div {...attrs(styles.scroll, teams() && styles.short)}>
        <Show when={shown().length === 0}>
          <p {...attrs(text.body2, styles.empty)}>{messages().loom.empty}</p>
        </Show>

        <TileGroup
          aria-label={messages().loom.champions}
          style={styles.grid}
          value={[champion()]}
          onValueChange={(values) => {
            if (values[0]) {
              setSelection(values[0])
              setLocked(false)
            }
          }}
        >
          <For each={shown()}>
            {(item) => {
              return <Tile image={`${art(item.name)}.webp`} label={item.name} value={item.name} />
            }}
          </For>
        </TileGroup>
      </div>

      <TeamPreview image={`${art(champion())}.webp`} open={teams()} onOpenChange={setTeams} />

      <div {...attrs(styles.footer)}>
        <Button
          aria-label={locked() ? `${messages().loom.locked} · ${champion()}` : `${messages().loom.lock} ${champion()}`}
          disabled={locked()}
          onClick={() => {
            setLocked(true)
          }}
        >
          {locked() ? `${messages().loom.locked} · ${champion()}` : messages().loom.lock}
        </Button>
      </div>
    </div>
  )
}

const styles = create({
  active: { backgroundColor: color.selected, color: color.text },
  empty: { backgroundColor: color.artLabel, padding: 16, textAlign: 'center' },
  field: { backgroundColor: color.artLabel, flexGrow: 1 },
  footer: { backgroundColor: color.background, display: 'grid', paddingBlock: 16, paddingInline: 24 },
  grid: { display: 'grid', gap: 16, gridTemplateColumns: 'repeat(3, 80px)', justifyContent: 'center' },
  positions: {
    backgroundColor: color.sheet,
    borderColor: color.border,
    borderWidth: 1,
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    insetInline: 24,
    padding: 8,
    position: 'absolute',
    top: 56,
    zIndex: 1,
  },
  screen: {
    backgroundImage: `linear-gradient(${color.artLabel}, ${color.artScrim} 32%, transparent 52%, ${color.artScrim})`,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
  },
  scroll: {
    flexGrow: 1,
    minHeight: 0,
    overflowY: 'auto',
    paddingBlock: 10,
    scrollPaddingBlock: 10,
    scrollbarWidth: 'none',
  },
  search: { display: 'flex', flexShrink: 0, gap: 8, marginBottom: 22, paddingInline: 24, position: 'relative' },
  short: { paddingBlockEnd: 247, scrollPaddingBlockEnd: 247 },
  splash: { height: '100%', inset: 0, objectFit: 'cover', position: 'absolute', width: '100%', zIndex: -1 },
})
