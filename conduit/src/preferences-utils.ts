/** What the user chose, and when: in milliseconds, or 0 if nobody wrote it down */
export interface Choice {
  at: number
  value: string
}

/** Only what the user chose. `null` stands for the system's language, and for no version. */
export interface Preferences {
  dismissedVersion: Choice | null
  language: Choice | null
}

export type Preference = keyof Preferences

const STORAGE_KEYS = {
  dismissedVersion: 'conduit-dismissed-version',
  language: 'conduit-language',
} as const satisfies Record<Preference, string>

const PREFERENCES = ['dismissedVersion', 'language'] as const satisfies Preference[]

interface PreferencesParts {
  /** Gives the app what is here, and gets what counts: the newest of each */
  importAll: (webview: Preferences) => Promise<Preferences>
  /** Any use of it may throw */
  storage: () => Pick<Storage, 'getItem' | 'setItem'>
}

/** The webview's copy of the preferences, which work here even if neither the storage nor the app takes them */
export const createPreferences = ({ importAll, storage }: PreferencesParts) => {
  const known = new Map<Preference, Choice>()

  /** Next to each value goes when it was chosen, and the value again: an older Conduit changes only the first one */
  const readStored = (preference: Preference): Choice | null => {
    const value = storage().getItem(STORAGE_KEYS[preference])
    const chosen = storage().getItem(`${STORAGE_KEYS[preference]}-chosen`)

    if (value === null) {
      return null
    }

    if (chosen === null) {
      return { at: 0, value }
    }

    const [time, chosenValue] = chosen.split(' ')
    const at = Number(time)

    if (!Number.isSafeInteger(at) || at < 0) {
      return { at: 0, value }
    }

    return { at: value === chosenValue ? at : at + 1, value }
  }

  const store = (preference: Preference, { at, value }: Choice) => {
    try {
      // In this order: a time without its value would make the old one pass for a new choice
      storage().setItem(STORAGE_KEYS[preference], value)
      storage().setItem(`${STORAGE_KEYS[preference]}-chosen`, `${at} ${value}`)
    } catch (error) {
      console.error('failed to store a preference in the webview:', error)
    }
  }

  const readPreference = (preference: Preference): Choice | null => {
    try {
      return known.get(preference) ?? readStored(preference)
    } catch (error) {
      console.error('failed to read a preference of the webview:', error)

      return null
    }
  }

  /** Takes what the app has, unless there's something newer here */
  const adopt = (preference: Preference, choice: Choice) => {
    if ((known.get(preference)?.at ?? 0) > choice.at) {
      return
    }

    try {
      const stored = readStored(preference)

      if (stored && stored.at > choice.at) {
        return
      }

      known.set(preference, choice)
      store(preference, choice)
    } catch {
      // What is stored may be newer: it stays for when it can be read
      known.set(preference, choice)
    }
  }

  /** Gives the app all the preferences, and takes what is newer there. What fails to arrive goes with the next ones. */
  const sharePreferences = async () => {
    try {
      const chosen = await importAll({
        dismissedVersion: readPreference('dismissedVersion'),
        language: readPreference('language'),
      })

      for (const preference of PREFERENCES) {
        const choice = chosen[preference]

        if (choice) {
          adopt(preference, choice)
        }
      }
    } catch (error) {
      console.error('failed to share the preferences with the app:', error)
    }
  }

  /** Takes what the user chooses now, which is newer than anything here */
  const choosePreference = (preference: Preference, value: string) => {
    const choice = { at: Math.max(Date.now(), (readPreference(preference)?.at ?? -1) + 1), value }

    known.set(preference, choice)
    store(preference, choice)

    return sharePreferences()
  }

  return { choosePreference, readPreference, sharePreferences }
}
