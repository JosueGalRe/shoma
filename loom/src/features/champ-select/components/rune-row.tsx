import { For } from '@solidjs/web'

import { RoundTile } from '@shoma/ui/round-tile'
import { TileGroup } from '@shoma/ui/tile'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { useTranslation } from '@/i18n'

import { RuneShardIcon } from './rune-shard-icon'

import type { Perk } from '@/core/lcu/parsers/perks'
import type { StyleXStyles } from '@stylexjs/stylex'

interface RuneRowProps {
  isShard?: boolean
  onInfo: (perk: Perk | undefined) => void
  onPick: (perkId: number) => void
  perks: ReadonlyMap<number, Perk>
  picked: number
  row: readonly number[]
  style: StyleXStyles
}

// One tile group per row: a row holds one pick, and shard rows share perks
export function RuneRow(props: RuneRowProps) {
  const { t } = useTranslation()

  return (
    <TileGroup
      aria-label={props.row
        .map((perkId) => {
          return props.perks.get(perkId)?.name
        })
        .join(', ')}
      style={props.style}
      value={props.picked > 0 ? [String(props.picked)] : []}
      onValueChange={(values) => {
        const perkId = Number(values[0])

        // Tapping the picked rune again keeps it
        if (perkId > 0) {
          props.onPick(perkId)
        }
      }}
    >
      <For each={props.row}>
        {(perkId) => {
          const perk = () => {
            return props.perks.get(perkId)
          }
          const iconUrl = () => {
            const current = perk()

            return current ? communityDragonGameDataUrl(current.iconPath) : ''
          }

          return (
            <RoundTile
              image={props.isShard ? <RuneShardIcon iconUrl={iconUrl()} perkId={perkId} /> : iconUrl()}
              infoLabel={t('lobby.quickPlay.aboutRune', { name: perk()?.name ?? '' })}
              label={perk()?.name ?? String(perkId)}
              size="small"
              value={String(perkId)}
              onInfoClick={() => {
                props.onInfo(perk())
              }}
            />
          )
        }}
      </For>
    </TileGroup>
  )
}
