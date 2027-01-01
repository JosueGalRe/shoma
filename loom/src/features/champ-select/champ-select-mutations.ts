import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'

import type { ChampSelectActionPatch } from './champ-select-actions'
import type { LcuTransport } from '@/core/relay/lcu-transport'
import type { ChampionId as ChampionIdType, SpellId } from '@/core/types/branded'

function isSuccessfulStatus(status: number): boolean {
  return status >= 200 && status < 300
}

export async function patchChampSelectAction(
  transport: LcuTransport,
  actionId: number,
  patch: ChampSelectActionPatch,
): Promise<boolean> {
  const result = await transport.request(LcuPaths.champSelect.action(actionId), LcuHttpMethod.PATCH, patch)

  return isSuccessfulStatus(result.status)
}

export async function swapBenchChampion(transport: LcuTransport, championId: ChampionIdType): Promise<boolean> {
  const result = await transport.request(LcuPaths.champSelect.benchSwap(championId), LcuHttpMethod.POST)

  return isSuccessfulStatus(result.status)
}

export type SwapCommand =
  | { readonly kind: 'champion'; readonly id: number; readonly call: 'accept' | 'cancel' | 'decline' | 'request' }
  | { readonly kind: 'pickOrder' | 'position'; readonly id: number; readonly call: 'accept' | 'decline' }

export async function postSwap(transport: LcuTransport, command: SwapCommand): Promise<boolean> {
  const path =
    command.kind === 'champion'
      ? LcuPaths.champSelect.championSwap(command.id, command.call)
      : LcuPaths.champSelect[`${command.kind}Swap`](command.id, command.call)
  const result = await transport.request(path, LcuHttpMethod.POST)

  return isSuccessfulStatus(result.status)
}

export interface MySelectionPatch {
  selectedSkinId?: number
  spell1Id?: SpellId
  spell2Id?: SpellId
}

// The client keeps the ward skin in the account's loadout, not in champ select's selection
export async function patchWardSkin(transport: LcuTransport, loadoutId: string, wardSkinId: number): Promise<boolean> {
  const result = await transport.request(LcuPaths.loadouts.loadout(loadoutId), LcuHttpMethod.PATCH, {
    id: loadoutId,
    loadout: { WARD_SKIN_SLOT: { inventoryType: 'WARD_SKIN', itemId: wardSkinId } },
  })

  return isSuccessfulStatus(result.status)
}

export async function patchMySelection(
  transport: LcuTransport,
  patch: MySelectionPatch,
  isWanted?: () => boolean,
): Promise<boolean> {
  const result = await transport.request(LcuPaths.champSelect.mySelection, LcuHttpMethod.PATCH, patch, isWanted)

  return isSuccessfulStatus(result.status)
}
