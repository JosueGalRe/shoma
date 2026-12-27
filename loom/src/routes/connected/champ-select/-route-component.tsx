import { useEffect, useState } from 'react'

import { BottomNav, BottomNavTab } from '@shoma/ui/bottom-nav'
import { Icon } from '@shoma/ui/icon'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { Tabs, TabsPanel } from '@shoma/ui/tabs'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { screenFoot } from '@/components/layout/toast-feet'
import { useChampSelect } from '@/features/champ-select'
import { useCompanionEditor } from '@/features/champ-select/hooks/use-companion-editor'
import { useEmoteEditor } from '@/features/champ-select/hooks/use-emote-editor'
import { focusSectionTab } from '@/features/champ-select/hooks/use-return-focus'

import { AssignedPositions } from './-components/assigned-positions'
import { ChampSelectHeader } from './-components/champ-select-header'
import { isBanStage, readChampSelectStage, STAGE_TITLES } from './-components/champ-select-screen-utils'
import { ChampionPanel } from './-components/champion-panel'
import { ChampionTradeModal } from './-components/champion-trade-modal'
import { CompanionsPanel } from './-components/companions-panel'
import { EmotesPanel } from './-components/emotes-panel'
import { PicksPanel } from './-components/picks-panel'
import { RunesPanel } from './-components/runes-panel'
import { SpellsPanel } from './-components/spells-panel'
import { TeamStrip } from './-components/team-strip'
import { WardsPanel } from './-components/wards-panel'
import { useChampSelectMap } from './-hooks/use-champ-select-map'

import type { ChampSelectTab } from './-components/champ-select-screen-types'

// How long champ select opens on the assigned positions, as the client's intro does
const INTRO_MS = 3000

// Figma "Champion Selection": the turn's title and timer, the section picked in the bottom tabs, the teams, and the
// Section's button between them
export function ChampSelectRouteComponent() {
  const { t } = useTranslation()
  const champSelect = useChampSelect()
  const { context, session } = champSelect
  const stage = readChampSelectStage(session)
  const mapUrl = useChampSelectMap(session)
  // Here, so what isn't saved yet stays through the other sections
  const emotes = useEmoteEditor(champSelect, context)
  const companions = useCompanionEditor(champSelect, context)
  // The loadout waits for the end of the deal, even after the player picks a card.
  const isPickingCards = session?.allowSubsetChampionPicks === true && session.timer?.phase === 'BAN_PICK'
  // Arena has no runes or wards; ARAM has no wards.
  const hasWards = !isPickingCards && !champSelect.isArena && !champSelect.isAram
  const hasRunes = !isPickingCards && !champSelect.runeTarget.suppressesRunes
  const [chosenTab, setChosenTab] = useState<ChampSelectTab>('champion')
  // A section this queue turned out not to have
  const isGone =
    (chosenTab === 'ward' && !hasWards) ||
    (chosenTab === 'emote' && !emotes.isEnabled) ||
    (chosenTab === 'companion' && !companions.isEnabled)
  const tab = isGone ? 'picks' : chosenTab
  const [isTeamsOpen, setIsTeamsOpen] = useState(false)
  const [actionSlot, setActionSlot] = useState<HTMLDivElement | null>(null)
  const [isIntroShown, setIsIntroShown] = useState(stage === 'planning')
  const [askedTradeId, setAskedTradeId] = useState<number | null>(null)
  // Figma "prepare for battle": once the game is starting nothing can change, so only the picks stay
  const isStarting = session?.timer?.phase === 'GAME_STARTING'
  const isLoadout = !isStarting && tab !== 'champion' && tab !== 'picks'
  const hasPositions = champSelect.team.some((member) => {
    return Boolean(member.assignedPosition)
  })

  // A closed loadout tab must not reopen when the deal ends or runes return.
  if ((isPickingCards && chosenTab !== 'champion' && chosenTab !== 'picks') || (chosenTab === 'rune' && !hasRunes)) {
    setChosenTab('picks')
  }

  // From Picks, whose tapped button goes away with it
  function openTab(next: ChampSelectTab) {
    flushSync(() => {
      setChosenTab(next)
    })

    focusSectionTab()
  }

  // External system sync: the intro fades away on its own, as the client's does
  useEffect(() => {
    const timeout = isIntroShown
      ? setTimeout(() => {
          setIsIntroShown(false)
        }, INTRO_MS)
      : undefined

    return () => {
      clearTimeout(timeout)
    }
  }, [isIntroShown])

  return (
    <Tabs
      style={styles.screen}
      value={isStarting ? 'picks' : tab}
      onValueChange={(value: ChampSelectTab) => {
        setChosenTab(value)
        setIsTeamsOpen(false)
      }}
    >
      <ScreenBackground image={mapUrl} />

      <ChampSelectHeader
        secondsLeft={champSelect.timer}
        secondsTotal={Math.ceil((session?.timer?.totalTimeInPhase ?? 0) / 1000)}
        title={t(isLoadout ? 'champSelect.prepareYourLoadout' : STAGE_TITLES[stage])}
        tone={isBanStage(stage) ? 'ban' : 'pick'}
      />

      <TabsPanel style={[styles.panel, styles.championPanel]} value="champion">
        <ChampionPanel actionSlot={actionSlot} champSelect={champSelect} contextId={context.id} stage={stage} />
      </TabsPanel>

      {isPickingCards ? null : (
        <TabsPanel style={styles.panel} value="spell">
          <SpellsPanel key={context.id} actionSlot={actionSlot} champSelect={champSelect} isChecking={context.isChecking} />
        </TabsPanel>
      )}

      <TabsPanel style={styles.panel} value="picks">
        <PicksPanel
          actionSlot={actionSlot}
          champSelect={champSelect}
          companions={companions}
          contextId={context.id}
          emotes={emotes}
          hasWards={hasWards}
          isPickingCards={isPickingCards}
          isStarting={isStarting}
          onOpenTab={openTab}
        />
      </TabsPanel>

      {hasRunes ? (
        <TabsPanel style={styles.panel} value="rune">
          <RunesPanel actionSlot={actionSlot} champSelect={champSelect} />
        </TabsPanel>
      ) : null}

      {hasWards ? (
        <TabsPanel style={styles.panel} value="ward">
          <WardsPanel actionSlot={actionSlot} champSelect={champSelect} />
        </TabsPanel>
      ) : null}

      {companions.isEnabled ? (
        <TabsPanel style={styles.panel} value="companion">
          <CompanionsPanel key={context.id} actionSlot={actionSlot} contextId={context.id} editor={companions} />
        </TabsPanel>
      ) : null}

      {emotes.isEnabled ? (
        <TabsPanel style={styles.panel} value="emote">
          <EmotesPanel
            key={context.id}
            actionSlot={actionSlot}
            champSelect={champSelect}
            contextId={context.id}
            editor={emotes}
          />
        </TabsPanel>
      ) : null}

      <TeamStrip
        champSelect={champSelect}
        open={isTeamsOpen}
        onOpenChange={setIsTeamsOpen}
        onTrade={(trade) => {
          if (trade.state === 'SENT') {
            void champSelect.swapChampion(trade.id, 'cancel')

            return
          }

          setAskedTradeId(trade.id)
        }}
      />

      {isStarting ? null : (
        <div ref={screenFoot} {...props(styles.foot)}>
          <div ref={setActionSlot} {...props(styles.action)} />

          <BottomNav
            data-sections
            aria-label={t('champSelect.sections')}
            dense={hasRunes && companions.isEnabled && emotes.isEnabled}
          >
            <BottomNavTab icon={<Icon name="champion" />} value="champion">
              {t('champSelect.champion')}
            </BottomNavTab>

            {isPickingCards ? null : (
              <BottomNavTab icon={<Icon name="spell" />} value="spell">
                {t('champSelect.spell')}
              </BottomNavTab>
            )}

            <BottomNavTab icon={<Icon name="dashboard" />} value="picks">
              {t('champSelect.picks')}
            </BottomNavTab>

            {hasRunes ? (
              <BottomNavTab icon={<Icon name="rune" />} value="rune">
                {t('champSelect.rune')}
              </BottomNavTab>
            ) : null}

            {hasWards ? (
              <BottomNavTab icon={<Icon name="sentinel" />} value="ward">
                {t('champSelect.wards')}
              </BottomNavTab>
            ) : null}

            {companions.isEnabled ? (
              <BottomNavTab icon={<Icon name="tacticians" />} value="companion">
                {t('champSelect.companions.tab')}
              </BottomNavTab>
            ) : null}

            {emotes.isEnabled ? (
              <BottomNavTab icon={<Icon name="emote" />} value="emote">
                {t('champSelect.emotes.title')}
              </BottomNavTab>
            ) : null}
          </BottomNav>
        </div>
      )}

      {hasPositions ? (
        <AssignedPositions
          localCellId={champSelect.localPlayerCellId}
          mapUrl={mapUrl}
          members={champSelect.team}
          open={isIntroShown && stage === 'planning'}
        />
      ) : null}

      <ChampionTradeModal askedTradeId={askedTradeId} champSelect={champSelect} onAskedChange={setAskedTradeId} />
    </Tabs>
  )
}

const styles = create({
  // Figma "Bottom Action": 16 above and below the button, 24 at the sides; gone when the section has no button
  action: {
    backgroundColor: color.background,
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    paddingBlock: { ':empty': 0, default: 16 },
    paddingInline: 24,
  },
  // Over an open keyboard there's no room for a grid that scrolls inside: it takes its own height, and the screen scrolls
  // Over the bottom action
  championPanel: {
    flexShrink: { '@media (max-height: 500px)': 0, default: 1 },
  },
  foot: {
    bottom: 0,
    flexShrink: 0,
    position: { '@media (max-height: 500px)': 'sticky', default: 'static' },
    zIndex: { '@media (max-height: 500px)': 1, default: 'auto' },
  },
  panel: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    overflowY: { '@media (max-height: 500px)': 'auto', default: 'visible' },
    overscrollBehavior: 'contain',
  },
})
