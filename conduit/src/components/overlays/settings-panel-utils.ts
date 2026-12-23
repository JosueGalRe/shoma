import type { DeviceEntry } from '../../app-types'

interface ApprovedDevices {
  list: () => Promise<DeviceEntry[]>
  listen: (event: string, handler: () => void) => Promise<() => void>
}

/** Keeps the list of approved devices up to date. An answer from before a change never undoes it. */
export const followDevices = ({ list, listen }: ApprovedDevices, onChange: (devices: DeviceEntry[]) => void) => {
  let devices: DeviceEntry[] = []
  let latest = 0
  let stopped = false

  const change = (next: DeviceEntry[]) => {
    devices = next
    onChange(next)
  }

  const read = async () => {
    if (stopped) {
      return
    }

    latest += 1

    const current = latest

    try {
      const next = await list()

      if (current === latest) {
        change(next)
      }
    } catch (error) {
      console.error('Failed to fetch approved devices', error)
    }
  }

  const listening = listen('approved-devices-changed', () => {
    void read()
  })

  void read()

  listening
    // Again, for a device approved before anyone listened
    .then(read)
    .catch((error) => {
      console.error('Failed to follow the approved devices', error)
    })

  return {
    /** Once `identity` is revoked: it goes now, and what was being read, which may still have it, doesn't count */
    revoked: (identity: string) => {
      change(
        devices.filter((device) => {
          return device.identity !== identity
        }),
      )

      void read()
    },
    stop: () => {
      stopped = true
      latest += 1

      listening
        .then((unlisten) => {
          return unlisten()
        })
        .catch(() => {
          return null
        })
    },
  }
}
