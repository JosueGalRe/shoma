import { createSignal, For } from 'solid-js'

import { EmptySlot } from '@shoma/ui/empty-slot'
import { Icon } from '@shoma/ui/icon'
import { RoundTile } from '@shoma/ui/round-tile'
import { text } from '@shoma/ui/text'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

const cdn = 'https://ddragon.leagueoflegends.com/cdn'
const version = '14.24.1'

const champions = ['Ahri', 'Camille', 'Jinx', 'Viktor', 'Lux', 'Thresh'].map((id) => {
  return { id, image: `${cdn}/${version}/img/champion/${id}.png` }
})

const spellIds: Record<string, string> = { Cleanse: 'SummonerBoost', Ghost: 'SummonerHaste', Ignite: 'SummonerDot' }

const spells = ['Flash', 'Ghost', 'Heal', 'Barrier', 'Exhaust', 'Teleport', 'Ignite', 'Cleanse'].map((name) => {
  const id = spellIds[name] ?? `Summoner${name}`

  return { id, image: `${cdn}/${version}/img/spell/${id}.png`, name }
})

const perks = 'https://ddragon.leagueoflegends.com/cdn/img/perk-images/Styles'

const paths = [
  { file: '7201_Precision', name: 'Precision' },
  { file: '7200_Domination', name: 'Domination' },
  { file: '7202_Sorcery', name: 'Sorcery' },
  { file: '7204_Resolve', name: 'Resolve' },
  { file: '7203_Whimsy', name: 'Inspiration' },
]

const keystones = [
  { file: 'PressTheAttack/PressTheAttack', name: 'Press the Attack' },
  { file: 'LethalTempo/LethalTempoTemp', name: 'Lethal Tempo' },
  { file: 'FleetFootwork/FleetFootwork', name: 'Fleet Footwork' },
  { file: 'Conqueror/Conqueror', name: 'Conqueror' },
]

const skins = [
  { id: 0, name: 'Jinx' },
  { id: 1, name: 'Mafia Jinx' },
  { id: 4, name: 'Firecracker Jinx' },
].map(({ id, name }) => {
  return { id: `Jinx_${id}`, image: `${cdn}/img/champion/splash/Jinx_${id}.jpg`, name }
})

// Champ select's champion grid, spell picker and skins; the rune editor's paths and keystones; the lobby's empty slots.
export function SlotsShowcase() {
  const [champion, setChampion] = createSignal(['Jinx'])
  const [picked, setPicked] = createSignal(['SummonerFlash'])
  const [skin, setSkin] = createSignal(['Jinx_0'])
  const [path, setPath] = createSignal(['Precision'])
  const [keystone, setKeystone] = createSignal(['Conqueror'])
  const [info, setInfo] = createSignal('')

  return (
    <section {...attrs(styles.section)}>
      <h2 {...attrs(text.heading3, styles.heading)}>Tile, EmptySlot</h2>

      <TileGroup aria-label="Champion" style={styles.championGrid} value={champion()} onValueChange={setChampion}>
        <For each={champions}>
          {(item) => {
            return <Tile disabled={item.id === 'Thresh'} image={item.image} label={item.id} value={item.id} />
          }}
        </For>
      </TileGroup>

      <TileGroup
        aria-label="Summoner spells"
        multiple
        style={styles.spellGrid}
        value={picked()}
        onValueChange={(next) => {
          if (next.length <= 2) {
            setPicked(next)
          }
        }}
      >
        <For each={spells}>
          {(spell) => {
            return (
              <Tile
                image={spell.image}
                infoLabel={`${spell.name} details`}
                label={spell.name}
                value={spell.id}
                onInfoClick={() => {
                  setInfo(spell.name)
                }}
              />
            )
          }}
        </For>
      </TileGroup>

      <p {...attrs(text.body1, styles.caption)}>{`${picked().length} out of 2${info() ? ` · info: ${info()}` : ''}`}</p>

      <TileGroup aria-label="Skin" style={styles.skinGrid} value={skin()} onValueChange={setSkin}>
        <For each={skins}>
          {(item) => {
            return <Tile image={item.image} label={item.name} size="large" value={item.id} />
          }}
        </For>
      </TileGroup>

      <TileGroup aria-label="Primary path" style={styles.pathRow} value={path()} onValueChange={setPath}>
        <For each={paths}>
          {(item) => {
            return <RoundTile image={`${perks}/${item.file}.png`} label={item.name} size="medium" value={item.name} />
          }}
        </For>
      </TileGroup>

      <TileGroup aria-label="Keystone" style={styles.keystoneRow} value={keystone()} onValueChange={setKeystone}>
        <For each={keystones}>
          {(item) => {
            return (
              <RoundTile
                image={`${perks}/Precision/${item.file}.png`}
                infoLabel={`${item.name} details`}
                label={item.name}
                size="small"
                value={item.name}
                onInfoClick={() => {
                  setInfo(item.name)
                }}
              />
            )
          }}
        </For>
      </TileGroup>

      <div {...attrs(styles.row)}>
        <EmptySlot aria-label="Pick a champion" icon={<Icon name="champion" size={32} />} />

        <EmptySlot aria-label="Pick a spell" icon={<Icon name="spell" size={16} />} style={styles.small} />

        <EmptySlot aria-label="Teammate's champion" disabled icon={<Icon name="champion" size={32} />} />

        <EmptySlot aria-label="Invite a friend" icon={<Icon name="add" />} variant="friend" />

        <EmptySlot aria-label="Invite a friend" icon={<Icon name="add" size={20} />} style={styles.small} variant="friend" />
      </div>
    </section>
  )
}

const styles = create({
  caption: {
    color: color.text,
    margin: 0,
  },
  championGrid: {
    display: 'grid',
    gap: 16,
    gridTemplateColumns: 'repeat(3, 80px)',
    justifyContent: 'center',
    paddingBlock: 8,
  },
  heading: {
    margin: 0,
  },
  keystoneRow: {
    gap: 32,
    paddingBlock: 8,
    paddingInlineStart: 48,
  },
  pathRow: {
    gap: 0,
    justifyContent: 'space-between',
    paddingBlock: 8,
  },
  row: {
    alignItems: 'center',
    display: 'flex',
    flexWrap: 'wrap',
    gap: 24,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
  },
  skinGrid: {
    display: 'grid',
    gap: 16,
    gridTemplateColumns: 'repeat(2, 175px)',
    paddingBlock: 8,
  },
  small: {
    height: 40,
    width: 40,
  },
  spellGrid: {
    display: 'grid',
    gap: 15,
    gridTemplateColumns: 'repeat(4, 80px)',
    paddingBlock: 8,
  },
})
