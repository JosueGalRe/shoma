import { Show } from '@solidjs/web'
import { createEffect, createMemo, createSignal, flush, onCleanup, untrack } from 'solid-js'

import { BottomNav, BottomNavTab } from '@shoma/ui/bottom-nav'
import { Icon } from '@shoma/ui/icon'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { Tabs, TabsPanel } from '@shoma/ui/tabs'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { screenFoot } from '@/components/layout/toast-feet'
import { useChampSelect } from '@/features/champ-select'
import { useCompanionEditor } from '@/features/champ-select/hooks/use-companion-editor'
import { useEmoteEditor } from '@/features/champ-select/hooks/use-emote-editor'
import { focusSectionTab } from '@/features/champ-select/hooks/use-return-focus'
import { useTranslation } from '@/i18n'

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

function isChampSelectTab(value: string): value is ChampSelectTab {
  return (
    value === 'champion' ||
    value === 'companion' ||
    value === 'emote' ||
    value === 'picks' ||
    value === 'rune' ||
    value === 'spell' ||
    value === 'ward'
  )
}

interface ChampSelectFootProps {
  hasCompanions: boolean
  hasEmotes: boolean
  hasRunes: boolean
  hasWards: boolean
  isPickingCards: boolean
  setActionSlot: (element: HTMLDivElement | null) => void
}

// Separate component inside <Show when={!isStarting()}> so screenFoot cleans up its height when the footer unmounts
function ChampSelectFoot(props: ChampSelectFootProps) {
  const { t } = useTranslation()
  const footRef = screenFoot()

  onCleanup(() => {
    props.setActionSlot(null)
  })

  return (
    <div ref={footRef} data-sections="" {...attrs(styles.foot)}>
      <div ref={props.setActionSlot} {...attrs(styles.action)} />

      <BottomNav aria-label={t('champSelect.sections')} dense={props.hasRunes && props.hasCompanions && props.hasEmotes}>
        <BottomNavTab icon={<Icon name="champion" />} value="champion">
          {t('champSelect.champion')}
        </BottomNavTab>

        <Show when={!props.isPickingCards}>
          <BottomNavTab icon={<Icon name="spell" />} value="spell">
            {t('champSelect.spell')}
          </BottomNavTab>
        </Show>

        <BottomNavTab icon={<Icon name="dashboard" />} value="picks">
          {t('champSelect.picks')}
        </BottomNavTab>

        <Show when={props.hasRunes}>
          <BottomNavTab icon={<Icon name="rune" />} value="rune">
            {t('champSelect.rune')}
          </BottomNavTab>
        </Show>

        <Show when={props.hasWards}>
          <BottomNavTab icon={<Icon name="sentinel" />} value="ward">
            {t('champSelect.wards')}
          </BottomNavTab>
        </Show>

        <Show when={props.hasCompanions}>
          <BottomNavTab icon={<Icon name="tacticians" />} value="companion">
            {t('champSelect.companions.tab')}
          </BottomNavTab>
        </Show>

        <Show when={props.hasEmotes}>
          <BottomNavTab icon={<Icon name="emote" />} value="emote">
            {t('champSelect.emotes.title')}
          </BottomNavTab>
        </Show>
      </BottomNav>
    </div>
  )
}

// Figma "Champion Selection": the turn's title and timer, the section picked in the bottom tabs, the teams, and the
// Section's button between them
export function ChampSelectRouteComponent() {
  const { t } = useTranslation()
  const champSelect = useChampSelect()
  const stage = createMemo(() => {
    return readChampSelectStage(champSelect.session)
  })
  const mapUrl = useChampSelectMap(() => {
    return champSelect.session
  })
  // Here, so what isn't saved yet stays through the other sections
  const emotes = useEmoteEditor(champSelect, champSelect.context)
  const companions = useCompanionEditor(champSelect, champSelect.context)
  // The loadout waits for the end of the deal, even after the player picks a card.
  const isPickingCards = createMemo(() => {
    return champSelect.session?.allowSubsetChampionPicks === true && champSelect.session.timer?.phase === 'BAN_PICK'
  })
  // Arena has no runes or wards; ARAM has no wards.
  const hasWards = createMemo(() => {
    return !isPickingCards() && !champSelect.isArena && !champSelect.isAram
  })
  const hasRunes = createMemo(() => {
    return !isPickingCards() && !champSelect.runeTarget.suppressesRunes
  })
  // A closed loadout tab must not reopen when the deal ends or runes return.
  const [chosenTab, setChosenTab] = createSignal<ChampSelectTab>((prev: ChampSelectTab = 'champion') => {
    const pickingCards = isPickingCards()
    const runesAvailable = hasRunes()

    if ((pickingCards && prev !== 'champion' && prev !== 'picks') || (prev === 'rune' && !runesAvailable)) {
      return 'picks'
    }

    return prev
  })
  // A section this queue turned out not to have
  const tab = createMemo<ChampSelectTab>(() => {
    const current = chosenTab()
    const isGone =
      (current === 'ward' && !hasWards()) ||
      (current === 'emote' && !emotes.isEnabled) ||
      (current === 'companion' && !companions.isEnabled)

    return isGone ? 'picks' : current
  })
  const [isTeamsOpen, setIsTeamsOpen] = createSignal(false)
  const [actionSlot, setActionSlot] = createSignal<HTMLDivElement | null>(null, { ownedWrite: true })
  const [isIntroShown, setIsIntroShown] = createSignal(untrack(stage) === 'planning')
  const [askedTradeId, setAskedTradeId] = createSignal<number | null>(null)
  // Figma "prepare for battle": once the game is starting nothing can change, so only the picks stay
  const isStarting = createMemo(() => {
    return champSelect.session?.timer?.phase === 'GAME_STARTING'
  })
  const isLoadout = createMemo(() => {
    return !isStarting() && tab() !== 'champion' && tab() !== 'picks'
  })
  const hasPositions = createMemo(() => {
    return champSelect.team.some((member) => {
      return Boolean(member.assignedPosition)
    })
  })

  // From Picks, whose tapped button goes away with it
  function openTab(next: ChampSelectTab) {
    setChosenTab(next)
    flush()
    focusSectionTab()
  }

  // External system sync: the intro fades away on its own, as the client's does
  createEffect(isIntroShown, (shown) => {
    if (!shown) {
      return undefined
    }

    const timeout = setTimeout(() => {
      setIsIntroShown(false)
    }, INTRO_MS)

    return () => {
      clearTimeout(timeout)
    }
  })

  return (
    <Tabs
      style={styles.screen}
      value={isStarting() ? 'picks' : tab()}
      onValueChange={(value) => {
        if (isChampSelectTab(value)) {
          setChosenTab(value)
          setIsTeamsOpen(false)
        }
      }}
    >
      <ScreenBackground image={mapUrl()} />

      <ChampSelectHeader
        secondsLeft={champSelect.timer}
        secondsTotal={Math.ceil((champSelect.session?.timer?.totalTimeInPhase ?? 0) / 1000)}
        title={t(isLoadout() ? 'champSelect.prepareYourLoadout' : STAGE_TITLES[stage()])}
        tone={isBanStage(stage()) ? 'ban' : 'pick'}
      />

      <TabsPanel style={[styles.panel, styles.championPanel]} value="champion">
        <ChampionPanel actionSlot={actionSlot()} champSelect={champSelect} contextId={champSelect.context.id} stage={stage()} />
      </TabsPanel>

      <Show when={!isPickingCards()}>
        <TabsPanel style={styles.panel} value="spell">
          <Show keyed when={champSelect.context.id + 1}>
            <SpellsPanel actionSlot={actionSlot()} champSelect={champSelect} isChecking={champSelect.context.isChecking} />
          </Show>
        </TabsPanel>
      </Show>

      <TabsPanel style={styles.panel} value="picks">
        <PicksPanel
          actionSlot={actionSlot()}
          champSelect={champSelect}
          companions={companions}
          contextId={champSelect.context.id}
          emotes={emotes}
          hasWards={hasWards()}
          isPickingCards={isPickingCards()}
          isStarting={isStarting()}
          onOpenTab={openTab}
        />
      </TabsPanel>

      <Show when={hasRunes()}>
        <TabsPanel style={styles.panel} value="rune">
          <RunesPanel actionSlot={actionSlot()} champSelect={champSelect} />
        </TabsPanel>
      </Show>

      <Show when={hasWards()}>
        <TabsPanel style={styles.panel} value="ward">
          <WardsPanel actionSlot={actionSlot()} champSelect={champSelect} />
        </TabsPanel>
      </Show>

      <Show when={companions.isEnabled}>
        <TabsPanel style={styles.panel} value="companion">
          <Show keyed when={champSelect.context.id + 1}>
            <CompanionsPanel actionSlot={actionSlot()} contextId={champSelect.context.id} editor={companions} />
          </Show>
        </TabsPanel>
      </Show>

      <Show when={emotes.isEnabled}>
        <TabsPanel style={styles.panel} value="emote">
          <Show keyed when={champSelect.context.id + 1}>
            <EmotesPanel
              actionSlot={actionSlot()}
              champSelect={champSelect}
              contextId={champSelect.context.id}
              editor={emotes}
            />
          </Show>
        </TabsPanel>
      </Show>

      <TeamStrip
        champSelect={champSelect}
        open={isTeamsOpen()}
        onOpenChange={setIsTeamsOpen}
        onTrade={(trade) => {
          if (trade.state === 'SENT') {
            void champSelect.swapChampion(trade.id, 'cancel')

            return
          }

          setAskedTradeId(trade.id)
        }}
      />

      <Show when={!isStarting()}>
        <ChampSelectFoot
          hasCompanions={companions.isEnabled}
          hasEmotes={emotes.isEnabled}
          hasRunes={hasRunes()}
          hasWards={hasWards()}
          isPickingCards={isPickingCards()}
          setActionSlot={setActionSlot}
        />
      </Show>

      <Show when={hasPositions()}>
        <AssignedPositions
          localCellId={champSelect.localPlayerCellId}
          mapUrl={mapUrl()}
          members={champSelect.team}
          open={isIntroShown() && stage() === 'planning'}
        />
      </Show>

      <ChampionTradeModal askedTradeId={askedTradeId()} champSelect={champSelect} onAskedChange={setAskedTradeId} />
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
