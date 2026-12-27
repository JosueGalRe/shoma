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

// What the client last told of a resource, kept for as long as something may be decided over it: a read that says otherwise
// May be an old one, even if it was asked for after or once the connection came back. Only an update settles it, or a read
// That says the same
export interface FollowedLcu<TDomain> {
  // How many updates came
  readonly count: number
  readonly descriptor: LcuQueryDescriptor<TDomain>
  // Whether an update that couldn't be read came after the last one
  readonly isUnread: boolean
  // The last one that could be read
  readonly last: TDomain | undefined
  // What it'd be with what was sent, whose update may not come
  readonly sent: TDomain | undefined
  // Until it stops for everyone who follows it
  follow: () => () => void
  // It's this by a read nothing speaks against
  learn: (content: TDomain) => void
  // It may be this from now on
  send: (content: TDomain) => void
}

export function followLcu<TDomain>(descriptor: LcuQueryDescriptor<TDomain>, transport: LcuTransport): FollowedLcu<TDomain> {
  let count = 0
  let isUnread = false
  let last: TDomain | undefined
  let sent: TDomain | undefined
  let followers = 0
  let stop: (() => void) | undefined

  function start() {
    const observing = transport.observe(
      descriptor.path,
      ({ content, status }) => {
        const parsed = status >= 200 && status < 300 ? descriptor.parse(content) : null

        count += 1
        isUnread = parsed === null
        last = parsed ?? last
        sent = parsed === null ? sent : undefined
      },
      { isUpdatesOnly: true },
    )

    return () => {
      observing
        .then((stopObserving) => {
          stopObserving()
        })
        .catch(() => {
          // It never got to observe
        })
    }
  }

  return {
    get count() {
      return count
    },
    descriptor,
    follow: () => {
      let isFollowing = true

      if (followers === 0) {
        stop = start()
      }

      followers += 1

      return () => {
        if (!isFollowing) {
          return
        }

        isFollowing = false
        followers -= 1

        if (followers === 0) {
          stop?.()
        }
      }
    },
    get isUnread() {
      return isUnread
    },
    get last() {
      return last
    },
    learn: (content) => {
      isUnread = false
      last = content
      sent = undefined
    },
    send: (content) => {
      sent = content
    },
    get sent() {
      return sent
    },
  }
}
