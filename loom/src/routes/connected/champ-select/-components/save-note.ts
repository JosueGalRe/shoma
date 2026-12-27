import type { SaveProblem } from '@/features/champ-select/account-save'

// What to say over the buttons of what's saved to the account, the most pressing first
export function readSaveNote({
  isBlocked = false,
  isKnown,
  isModeClear,
  isOpen,
  isSaving,
  problem,
}: {
  // Without what the client says can be taken
  isBlocked?: boolean
  isKnown: boolean
  isModeClear: boolean
  isOpen: boolean
  isSaving: boolean
  problem: SaveProblem | null
}): { isError: boolean; key: string } | null {
  if (isSaving) {
    return { isError: false, key: 'champSelect.account.saving' }
  }

  if (problem) {
    return { isError: true, key: `champSelect.account.problems.${problem}` }
  }

  if (isBlocked) {
    return { isError: true, key: 'champSelect.companions.blocked' }
  }

  if (!isModeClear) {
    return { isError: true, key: 'champSelect.account.unclearMode' }
  }

  if (!isOpen) {
    return { isError: false, key: 'champSelect.account.notYet' }
  }

  return isKnown ? null : { isError: false, key: 'champSelect.account.identifying' }
}
