import { useState } from 'react'

import { Tab, Tabs, TabsList, TabsPanel } from '@shoma/ui/tabs'
import { create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { useSaveChampSelectSettings } from '@/core/lcu/lcu-mutations'
import { champSelectSettingsDescriptor, createLcuQueryOptions, queueChampionsDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { ChampionGrid } from '@/features/champ-select/components/champion-grid'

import { QuickPlayScreen } from './quick-play-screen'
import { toOptionNumeral } from './quick-play-screen-utils'
import { QuickPlaySkinGrid } from './quick-play-skin-grid'

import type { QuickPlayPickerProps } from './quick-play-screen-types'

type ChampionTab = 'champion' | 'cosmetics'

// Figma "Champion Selection" and "Cosmetic Selection": the option's champion, then its skin once there is one. A
// Picked skin is remembered for the champion in the client's settings, as the client does
export function QuickPlayChampionScreen({ option, quickPlay }: QuickPlayPickerProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const transport = useSharedLCUTransport()
  const settings = useQuery(createLcuQueryOptions(champSelectSettingsDescriptor, transport)).data
  const saveSettings = useSaveChampSelectSettings()
  const championsQuery = useQuery({
    ...createLcuQueryOptions(queueChampionsDescriptor(quickPlay.summonerId ?? 0, quickPlay.queueId ?? 0), transport),
    enabled: Boolean(transport && quickPlay.summonerId && quickPlay.queueId),
  })
  const slot = quickPlay.slots[option]
  // None until picked here, for the option's own as it is by then
  const [picked, setPicked] = useState<{ championId: number; skinId: number }>()
  const { championId, skinId } = picked ?? { championId: slot?.championId ?? 0, skinId: slot?.skinId ?? 0 }
  const [tab, setTab] = useState<ChampionTab>('champion')

  function goToLobby() {
    void navigate({ to: '/connected/lobby' })
  }

  // The skin the player last took the champion into a game with, or its base one
  function getDefaultSkin(id: number) {
    return settings?.data.skins[String(id)] || id * 1000
  }

  function rememberSkin() {
    if (settings && skinId !== getDefaultSkin(championId)) {
      saveSettings.mutate({ ...settings, data: { ...settings.data, skins: { ...settings.data.skins, [championId]: skinId } } })
    }
  }

  function handlePick(id: number) {
    // A champion either option holds keeps its skin
    const holder = quickPlay.slots.find((each) => {
      return each.championId === id
    })

    setPicked({ championId: id, skinId: holder?.skinId || getDefaultSkin(id) })
  }

  return (
    <QuickPlayScreen
      confirmDisabled={championId <= 0 || quickPlay.isPending}
      hasError={quickPlay.error !== null}
      title={
        tab === 'champion'
          ? t('lobby.quickPlay.selectChampion', { number: toOptionNumeral(option) })
          : t('lobby.quickPlay.selectCosmetic')
      }
      onConfirm={() => {
        if (championId === slot?.championId && skinId === slot.skinId) {
          goToLobby()

          return
        }

        quickPlay.setChampion(option, { championId, skinId }, () => {
          rememberSkin()
          goToLobby()
        })
      }}
    >
      <Tabs
        style={styles.tabs}
        value={tab}
        onValueChange={(value: ChampionTab) => {
          setTab(value)
        }}
      >
        <TabsList style={styles.list}>
          <Tab value="champion">{t('lobby.quickPlay.championTab')}</Tab>

          <Tab disabled={championId <= 0} value="cosmetics">
            {t('lobby.quickPlay.cosmeticsTab')}
          </Tab>
        </TabsList>

        <TabsPanel style={styles.panel} value="champion">
          <ChampionGrid
            suggests
            isLoaded={championsQuery.isSuccess}
            options={championsQuery.data ?? []}
            value={championId}
            onPick={handlePick}
          />
        </TabsPanel>

        <TabsPanel style={styles.panel} value="cosmetics">
          <QuickPlaySkinGrid
            championId={championId}
            skinId={skinId}
            summonerId={quickPlay.summonerId}
            onPick={(id) => {
              setPicked({ championId, skinId: id })
            }}
          />
        </TabsPanel>
      </Tabs>
    </QuickPlayScreen>
  )
}

const styles = create({
  list: {
    alignSelf: 'center',
  },
  panel: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: { '@media (max-height: 500px)': 12, default: 32 },
    minHeight: 0,
  },
  // Over an open keyboard there's no room for a grid that scrolls inside: it takes its own height, and the screen scrolls
  tabs: {
    flexGrow: 1,
    flexShrink: { '@media (max-height: 500px)': 0, default: 1 },
    gap: { '@media (max-height: 500px)': 12, default: 32 },
    minHeight: 0,
  },
})
