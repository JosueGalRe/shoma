import { type Accessor, createEffect, createMemo } from 'solid-js'

import { type FollowedLcu, followLcu, type LcuQueryDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

// Follows a resource from when the screen shows it, so what's saved over it later knows what the PC did meanwhile,
// Through a lost connection too. It starts again in another place
export function useFollowedLcu<TDomain>(
  descriptor: LcuQueryDescriptor<TDomain>,
  isNeeded: Accessor<boolean> | boolean,
  placeId: Accessor<number> | number,
): Accessor<FollowedLcu<TDomain> | null> {
  const transport = useSharedLCUTransport()

  const readIsNeeded = () => {
    return typeof isNeeded === 'function' ? isNeeded() : isNeeded
  }

  const readPlaceId = () => {
    return typeof placeId === 'function' ? placeId() : placeId
  }

  const followed = createMemo<FollowedLcu<TDomain> | null>(() => {
    readPlaceId()

    const currentTransport = transport()

    return currentTransport ? followLcu(descriptor, currentTransport) : null
  })

  // External system sync: LCU observer stream subscription
  createEffect(
    () => {
      return { active: readIsNeeded(), target: followed() }
    },
    ({ active, target }) => {
      if (!active || !target) {
        return undefined
      }

      return target.follow()
    },
  )

  return followed
}
