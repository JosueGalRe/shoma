import { readLcuNow } from './descriptor'

import type { LcuTransport } from '../../relay/lcu-transport'
import type { LcuQueryDescriptor } from './descriptor-types'

export interface LiveLcu<TDomain> {
  // Asks the client again
  refresh: () => Promise<void>
  // All it has said since, by answer or by event. Which came last here isn't which is newer there, as answers and events
  // Travel on their own: a write goes only if every one of them allows it
  said: readonly (TDomain | null)[]
  stop: () => void
}

// Follows what the client says of a resource while something else is waited for, so a write can check it as it leaves,
// With nothing to wait for in between. For a resource the screen already observes: a new subscription may miss an event
export function watchLcu<TDomain>(descriptor: LcuQueryDescriptor<TDomain>, transport: LcuTransport | null): LiveLcu<TDomain> {
  if (!transport) {
    throw new Error('No transport')
  }

  const said: (TDomain | null)[] = []
  const observing = transport.observe(
    descriptor.path,
    ({ content }) => {
      said.push(descriptor.parse(content) ?? descriptor.notFoundValue ?? null)
    },
    // An answer asked for before this isn't news
    { isUpdatesOnly: true },
  )

  return {
    refresh: async () => {
      said.push(await readLcuNow(descriptor, transport))
    },
    said,
    stop: () => {
      observing
        .then((stop) => {
          stop()
        })
        .catch(() => {
          // It never got to observe
        })
    },
  }
}
