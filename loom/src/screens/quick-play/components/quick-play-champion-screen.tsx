import { createMemo, createSignal } from 'solid-js'

import { Tab, Tabs, TabsList, TabsPanel } from '@shoma/ui/tabs'
import { create } from '@stylexjs/stylex'

import { useSaveChampSelectSettings } from '@/core/lcu/lcu-mutations'
import { champSelectSettingsDescriptor, createLcuQueryOptions, queueChampionsDescriptor } from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { ChampionGrid } from '@/features/champ-select/components/champion-grid'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { useTranslation } from '@/i18n'

import { QuickPlayFrame } from './quick-play-frame'
import { toOptionNumeral } from './quick-play-screen-utils'
import { QuickPlaySkinGrid } from './quick-play-skin-grid'

import type { QuickPlayPickerProps } from './quick-play-screen-types'

type ChampionTab = 'champion' | 'cosmetics'

// Figma "Champion Selection" and "Cosmetic Selection": the option's champion, then its skin once there is one. A
// Picked skin is remembered for the champion in the client's settings, as the client does
export function QuickPlayChampionScreen(props: QuickPlayPickerProps) {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const transport = useSharedLCUTransport()
  const settingsQuery = useQuery(() => {
    return createLcuQueryOptions(champSelectSettingsDescriptor, transport())
  })
  const saveSettings = useSaveChampSelectSettings()
  const championsQuery = useQuery(() => {
    const currentTransport = transport()
    const { queueId, summonerId } = props.quickPlay

    return {
      ...createLcuQueryOptions(queueChampionsDescriptor(summonerId ?? 0, queueId ?? 0), currentTransport),
      enabled: Boolean(currentTransport && summonerId && queueId),
    }
  })
  const slot = createMemo(() => {
    return props.quickPlay.slots[props.option]
  })
  // None until picked here, for the option's own as it is by then
  const [picked, setPicked] = createSignal<{ championId: number; skinId: number }>()
  const selection = createMemo(() => {
    const currentPicked = picked()

    if (currentPicked) {
      return currentPicked
    }

    const currentSlot = slot()

    return { championId: currentSlot?.championId ?? 0, skinId: currentSlot?.skinId ?? 0 }
  })
  const [tab, setTab] = createSignal<ChampionTab>('champion')

  function goToLobby() {
    navigation.goBack({ screen: 'lobby' })
  }

  // The skin the player last took the champion into a game with, or its base one
  function getDefaultSkin(id: number) {
    return readQueryData(settingsQuery)?.data.skins[String(id)] || id * 1000
  }

  function rememberSkin(championId: number, skinId: number) {
    const settings = readQueryData(settingsQuery)

    if (settings && skinId !== getDefaultSkin(championId)) {
      void saveSettings.mutate({
        ...settings,
        data: { ...settings.data, skins: { ...settings.data.skins, [championId]: skinId } },
      })
    }
  }

  function handlePick(id: number) {
    // A champion either option holds keeps its skin
    const holder = props.quickPlay.slots.find((each) => {
      return each.championId === id
    })

    setPicked({ championId: id, skinId: holder?.skinId || getDefaultSkin(id) })
  }

  return (
    <QuickPlayFrame
      confirmDisabled={selection().championId <= 0 || props.quickPlay.isPending}
      hasError={props.quickPlay.error !== null}
      title={
        tab() === 'champion'
          ? t('lobby.quickPlay.selectChampion', { number: toOptionNumeral(props.option) })
          : t('lobby.quickPlay.selectCosmetic')
      }
      onConfirm={() => {
        const { championId, skinId } = selection()
        const currentSlot = slot()

        if (championId === currentSlot?.championId && skinId === currentSlot.skinId) {
          goToLobby()

          return
        }

        props.quickPlay.setChampion(props.option, { championId, skinId }, () => {
          rememberSkin(championId, skinId)
          goToLobby()
        })
      }}
    >
      <Tabs
        style={styles.tabs}
        value={tab()}
        onValueChange={(value) => {
          if (value === 'champion' || value === 'cosmetics') {
            setTab(value)
          }
        }}
      >
        <TabsList style={styles.list}>
          <Tab value="champion">{t('lobby.quickPlay.championTab')}</Tab>

          <Tab disabled={selection().championId <= 0} value="cosmetics">
            {t('lobby.quickPlay.cosmeticsTab')}
          </Tab>
        </TabsList>

        <TabsPanel style={styles.panel} value="champion">
          <ChampionGrid
            suggests
            isLoaded={championsQuery.isSuccess}
            options={readQueryData(championsQuery) ?? []}
            value={selection().championId}
            onPick={handlePick}
          />
        </TabsPanel>

        <TabsPanel style={styles.panel} value="cosmetics">
          <QuickPlaySkinGrid
            championId={selection().championId}
            skinId={selection().skinId}
            summonerId={props.quickPlay.summonerId}
            onPick={(id) => {
              setPicked({ championId: selection().championId, skinId: id })
            }}
          />
        </TabsPanel>
      </Tabs>
    </QuickPlayFrame>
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
    gap: { '@container app (max-height: 500px)': 12, default: 32 },
    minHeight: 0,
  },
  // Over an open keyboard there's no room for a grid that scrolls inside: it takes its own height, and the screen scrolls
  tabs: {
    flexGrow: 1,
    flexShrink: { '@container app (max-height: 500px)': 0, default: 1 },
    gap: { '@container app (max-height: 500px)': 12, default: 32 },
    minHeight: 0,
  },
})
