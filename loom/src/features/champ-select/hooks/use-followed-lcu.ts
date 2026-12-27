import { useEffect, useState } from 'react'

import { type FollowedLcu, followLcu, type LcuQueryDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

// Follows a resource from when the screen shows it, so what's saved over it later knows what the PC did meanwhile,
// Through a lost connection too. It starts again in another place
export function useFollowedLcu<TDomain>(
  descriptor: LcuQueryDescriptor<TDomain>,
  isNeeded: boolean,
  placeId: number,
): FollowedLcu<TDomain> | null {
  const transport = useSharedLCUTransport()
  const [following, setFollowing] = useState(() => {
    return { followed: transport && followLcu(descriptor, transport), from: transport, of: placeId }
  })

  const { followed, from, of } = following

  if (from !== transport || of !== placeId) {
    setFollowing({ followed: transport && followLcu(descriptor, transport), from: transport, of: placeId })
  }

  // External system sync: LCU observer stream subscription
  useEffect(() => {
    return isNeeded ? followed?.follow() : undefined
  }, [followed, isNeeded])

  return followed
}
