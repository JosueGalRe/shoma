import { useState } from 'react'

interface AccountDraft<TValue> {
  contextId: number
  value: TValue
}

// What's picked and not saved yet, only for the account and the champ select it was first picked in (`useChampSelectContext`):
// In any other it's gone, even if that one comes back
export function useAccountDraft<TValue>(contextId: number) {
  const [draft, setDraft] = useState<AccountDraft<TValue> | null>(null)

  if (draft && draft.contextId !== contextId) {
    setDraft(null)
  }

  return {
    // With a value, only while it's still that one
    clear: (value?: TValue) => {
      setDraft((current) => {
        return value === undefined || current?.value === value ? null : current
      })
    },
    edit: (change: (value: TValue | null) => TValue) => {
      setDraft((current) => {
        return { contextId: current?.contextId ?? contextId, value: change(current?.value ?? null) }
      })
    },
    value: draft?.value ?? null,
  }
}
