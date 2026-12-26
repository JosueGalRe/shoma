import { useEffect } from 'react'

import { useQueryClient } from '@tanstack/react-query'

import type { LcuTransport } from '@/core/relay/lcu-transport'

interface LcuObserverSyncDescriptor<TDomain> {
  path: string
  queryKey: readonly unknown[]
  parse: (content: unknown) => TDomain | null
  notFoundValue?: TDomain | null
  strict?: boolean
  supersedesReads?: boolean
}

export function useLcuObserverSync<TDomain>(
  descriptor: LcuObserverSyncDescriptor<TDomain>,
  transport: LcuTransport | null,
): void {
  const queryClient = useQueryClient()

  // External system sync: LCU observer stream subscription
  const { path } = descriptor
  const { parse } = descriptor
  const { queryKey } = descriptor
  const { notFoundValue } = descriptor
  const { strict } = descriptor
  const { supersedesReads } = descriptor

  useEffect(() => {
    if (!transport) {
      return undefined
    }

    const unsubscribe = transport.observe(path, (result) => {
      const isMissing = strict && result.status === 404 && notFoundValue !== undefined
      const parsed = isMissing ? null : parse(result.content)

      if (strict && !isMissing && (parsed === null || result.status < 200 || result.status >= 300)) {
        return
      }

      const value = parsed ?? notFoundValue ?? null

      queryClient.setQueryData(queryKey, value)

      // After it's set, which is what cancelling goes back to
      if (supersedesReads) {
        void queryClient.cancelQueries({ exact: true, queryKey })
      }
    })

    return () => {
      unsubscribe
        .then((fn) => {
          return fn()
        })
        .catch(() => {
          // Cleanup errors are safe to ignore.
        })
    }
  }, [path, parse, queryKey, notFoundValue, strict, supersedesReads, queryClient, transport])
}
