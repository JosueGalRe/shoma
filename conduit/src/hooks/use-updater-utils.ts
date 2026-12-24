import type { UpdateCheck, UpdateInfo } from '../app-types'

export interface UpdateCheckOptions {
  /** In milliseconds */
  timeout?: number
}

interface FoundUpdate {
  available: boolean
  body?: string
  date?: string
  version: string
}

interface UpdateChecks {
  check: (options?: UpdateCheckOptions) => Promise<FoundUpdate | null>
  onChecking: (isChecking: boolean) => void
  onUpdate: (update: UpdateInfo) => void
}

/** Looks for updates. A check that ends after a newer one started counts for nothing, and gives null. */
export const updateChecker = ({ check, onChecking, onUpdate }: UpdateChecks) => {
  let latest = 0

  const checkForUpdate = async (options?: UpdateCheckOptions): Promise<UpdateCheck | null> => {
    latest += 1

    const attempt = latest

    onChecking(true)

    try {
      const update = await check(options)

      if (attempt !== latest) {
        return null
      }

      if (update?.available) {
        onUpdate({ date: update.date ?? null, notes: update.body ?? null, version: update.version })

        return { failed: false, version: update.version }
      }

      console.log('No update available')

      return { failed: false, version: null }
    } catch (error) {
      console.error('Manual update check failed:', error)

      return attempt === latest ? { failed: true, version: null } : null
    } finally {
      if (attempt === latest) {
        onChecking(false)
      }
    }
  }

  return checkForUpdate
}
