import { type Accessor, createSignal } from 'solid-js'

interface AccountDraft<TValue> {
  contextId: number
  value: TValue
}

// What's picked and not saved yet, only for the account and the champ select it was first picked in (`useChampSelectContext`):
// In any other it's gone, even if that one comes back
export function useAccountDraft<TValue>(contextId: Accessor<number> | number) {
  const readContextId = () => {
    return typeof contextId === 'function' ? contextId() : contextId
  }

  const [draft, setDraft] = createSignal<AccountDraft<TValue> | null>((prev) => {
    const currentContextId = readContextId()

    return prev && prev.contextId === currentContextId ? prev : null
  })

  return {
    // With a value, only while it's still that one
    clear: (value?: TValue) => {
      setDraft((current) => {
        return value === undefined || current?.value === value ? null : current
      })
    },
    edit: (change: (value: TValue | null) => TValue) => {
      const currentContextId = readContextId()

      setDraft((current) => {
        const active = current && current.contextId === currentContextId ? current : null

        return { contextId: active?.contextId ?? currentContextId, value: change(active?.value ?? null) }
      })
    },
    get value() {
      return draft()?.value ?? null
    },
  }
}
