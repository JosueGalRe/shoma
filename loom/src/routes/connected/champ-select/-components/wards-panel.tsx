import { useState } from 'react'

import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { InfoSheet } from '@/features/champ-select/components/info-sheet'

import { ChampSelectAction } from './champ-select-action'

import type { ChampSelectPanelProps } from './champ-select-screen-types'
import type { WardSkin } from '@/core/lcu/parsers/champ-select'

// Figma "Select Ward": the player's ward skins; CONFIRM takes the picked one into the game
export function WardsPanel({ actionSlot, champSelect }: ChampSelectPanelProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const [draft, setDraft] = useState<number>()
  const [isSending, setIsSending] = useState(false)
  // Kept after closing, so the sheet keeps its text while it slides away
  const [info, setInfo] = useState<WardSkin>()
  const [isInfoOpen, setIsInfoOpen] = useState(false)
  const saved = champSelect.selection.wardSkinId
  const value = draft ?? saved

  return (
    <div {...props(styles.root)}>
      <h2 {...props(text.heading2, styles.subtitle)}>{t('champSelect.selectWard')}</h2>

      <ScrollArea contentStyle={styles.content} style={styles.scroll}>
        <TileGroup
          aria-label={t('champSelect.wardSkin')}
          style={styles.grid}
          value={value === null ? [] : [String(value)]}
          onValueChange={(values) => {
            // The default ward is id 0; tapping the picked tile again leaves no value, and keeps the pick
            if (values[0] !== undefined) {
              setDraft(Number(values[0]))
            }
          }}
        >
          {champSelect.wardSkins.map((ward) => {
            const name = ward.name ?? ''

            return (
              <Tile
                key={ward.id}
                image={ward.wardImagePath ? communityDragonGameDataUrl(ward.wardImagePath) : ''}
                infoLabel={t('champSelect.aboutWard', { name })}
                label={name}
                style={styles.tile}
                value={String(ward.id)}
                onInfoClick={() => {
                  setInfo(ward)
                  setIsInfoOpen(true)
                }}
              />
            )
          })}
        </TileGroup>
      </ScrollArea>

      <InfoSheet body={info?.description ?? ''} open={isInfoOpen} title={info?.name ?? ''} onOpenChange={setIsInfoOpen} />

      <ChampSelectAction
        disabled={isSending || value === null || value === saved}
        label={t('createLobby.confirm')}
        slot={actionSlot}
        onClick={() => {
          if (value === null) {
            return
          }

          setIsSending(true)

          void champSelect.changeSelection({ wardSkinId: value }).then((ok) => {
            setIsSending(false)

            if (ok) {
              setDraft(undefined)

              return
            }

            toast.add({ title: t('errors.generic'), type: 'error' })
          })
        }}
      />
    </div>
  )
}

const styles = create({
  // Room for the picked tile's ring and the info badges, which reach past them
  content: {
    padding: 16,
  },
  // Figma: 80px tiles four to a row across the body, 16 between rows. Narrower on a phone under the Figma's 412px, to
  // Keep each badge (10px past its tile) off the next one's ring (5px)
  grid: {
    columnGap: { '@media (max-width: 411px)': 16, default: 12 },
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 80px))',
    justifyContent: 'space-between',
    rowGap: 16,
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 32,
    minHeight: 0,
    paddingBlock: 16,
    paddingInline: 24,
  },
  scroll: {
    flexGrow: 1,
    margin: -16,
  },
  subtitle: {
    color: color.text,
    flexShrink: 0,
    margin: 0,
  },
  tile: {
    aspectRatio: '1',
    height: 'auto',
    width: '100%',
  },
})
