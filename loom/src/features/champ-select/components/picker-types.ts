import type { Perk, PerkPage, PerkStyle, RecommendedPage } from '@/core/lcu/parsers/perks'
import type { SummonerSpell } from '@/core/lcu/queries/summoner'

export interface ChampionOption {
  id: number
  name: string
}

export interface ChampionGridProps {
  // Arena's Valentía: its label, for the client's tile before the champions while there's more than one to pick
  bravery?: string
  // Champions shown greyed out, which can't be picked: banned, taken, not owned
  disabledIds?: ReadonlySet<number>
  // Settled, so an empty list means none to show rather than still loading
  isLoaded: boolean
  onPick: (championId: number) => void
  options: readonly ChampionOption[]
  // The sheet of suggestions too, beside the search that filters as it's typed
  suggests?: boolean
  value: number
}

export interface ChampionSearchSheetProps {
  // The ones the search looks through, in the grid's order
  champions: readonly ChampionOption[]
  // Without them all yet, no match means nothing
  isLoaded: boolean
  onOpenChange: (open: boolean) => void
  onSearch: (search: string) => void
  open: boolean
  // The grid's
  search: string
}

export type ChampionSort = 'favorite' | 'mastery' | 'name'

export interface ChampionSortSheetProps {
  onApply: (sort: ChampionSort) => void
  onOpenChange: (open: boolean) => void
  open: boolean
  sort: ChampionSort
}

export interface InfoSheetProps {
  body: string
  onOpenChange: (open: boolean) => void
  open: boolean
  title: string
}

export interface RunePageEditorProps {
  // The last CONFIRM failed
  hasError: boolean
  // The last CONFIRM is on its way
  isSaving: boolean
  onOpenChange: (open: boolean) => void
  // In place of CONFIRM while the page isn't known to be as shown: asks for it again, with the picks kept
  onRetry?: () => void
  onSave: (runes: Pick<PerkPage, 'primaryStyleId' | 'selectedPerkIds' | 'subStyleId'>) => void
  open: boolean
  page: PerkPage
}

export interface RuneRecommenderProps {
  championId: number
  // Why the last CONFIRM failed, where nothing over the sheet says it
  error?: string
  // The last CONFIRM is on its way
  isApplying: boolean
  // Null until the client says, so as not to ask for another map's
  mapId: number | null
  onApply: (page: RecommendedPage) => void
  onOpenChange: (open: boolean) => void
  open: boolean
  // '' where the queue gives none
  position: string
}

export interface RecommendedRunePageProps {
  page: RecommendedPage
  perks: ReadonlyMap<number, Perk>
  spells: SummonerSpell[]
  styles: readonly PerkStyle[]
}
