import type { ChampSelectSession } from '../champ-select-actions'
import type { OwnedCompanion } from '../cosmetic-utils'
import type { CatalogEmote } from '@/core/lcu/parsers/cosmetics'
import type { Perk, PerkPage, PerkStyle, RecommendedPage } from '@/core/lcu/parsers/perks'
import type { SummonerSpell } from '@/core/lcu/queries/summoner'
import type { BottomSheetProps } from '@shoma/ui/bottom-sheet'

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
  // Only to read about one, which picks nothing, even of those that can't be picked
  onInfo?: (championId: number, opener: HTMLElement) => void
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

// What takes the focus as it closes, if not what had it before
interface ReturnFocusProps {
  finalFocus?: BottomSheetProps['finalFocus']
}

export type ChampionSort = 'favorite' | 'mastery' | 'name'

export interface SortSheetProps<Sort extends string> extends ReturnFocusProps {
  onApply: (sort: Sort) => void
  onOpenChange: (open: boolean) => void
  open: boolean
  sort: Sort
  // From the default one, which CLEAR goes back to
  sorts: readonly [{ label: string; value: Sort }, ...{ label: string; value: Sort }[]]
}

export interface AbilitiesSheetProps extends ReturnFocusProps {
  // Nothing to show of one that isn't known yet, or of Valentía's: it closes
  championId: number
  onOpenChange: (open: boolean) => void
  open: boolean
}

export interface EmotePickerSheetProps extends ReturnFocusProps {
  // Null while unknown
  catalog: readonly CatalogEmote[] | null
  championNames: ReadonlyMap<number, string>
  hasError: boolean
  onOpenChange: (open: boolean) => void
  onPick: (itemId: number | null) => void
  onRetry: () => void
  // Null while checking the account and its loadout: keep the draft but remove the sheet.
  open: boolean | null
  title: string
  // Null for none
  value: number | null
}

export interface EmoteSlotButtonProps {
  disabled: boolean
  // Undefined with none, '' for one without art
  image: string | undefined
  label: string
  // The emote's
  name: string
  onClick: (button: HTMLElement) => void
}

export interface CompanionSheetProps extends ReturnFocusProps {
  // Null before the first one is opened
  companion: OwnedCompanion | null
  disabledIds: ReadonlySet<string> | null
  onOpenChange: (open: boolean) => void
  onPick: (itemId: number) => void
  open: boolean
  value: number | null
}

export interface SaveConfirmModalProps extends ReturnFocusProps {
  changes: readonly { from: string; id: string; label: string; to: string }[]
  description: string
  isAllowed: (session: ChampSelectSession | null) => boolean
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
  open: boolean
}

export interface InfoSheetProps extends ReturnFocusProps {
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
