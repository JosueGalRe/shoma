import { t } from '@/i18n'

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
}): { isError: boolean; text: string } | undefined {
  if (isSaving) {
    return { isError: false, text: t('champSelect.account.saving') }
  }

  if (problem) {
    return { isError: true, text: t(`champSelect.account.problems.${problem}`) }
  }

  if (isBlocked) {
    return { isError: true, text: t('champSelect.companions.blocked') }
  }

  if (!isModeClear) {
    return { isError: true, text: t('champSelect.account.unclearMode') }
  }

  if (!isOpen) {
    return { isError: false, text: t('champSelect.account.notYet') }
  }

  return isKnown ? undefined : { isError: false, text: t('champSelect.account.identifying') }
}
