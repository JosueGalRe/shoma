import { type Accessor, createEffect } from 'solid-js'

import { useQueryClient } from '@tanstack/solid-query'

import type { LcuTransport } from '@/core/relay/lcu-transport'
import type { LcuResult } from '@shoma/protocol-contract'

export interface LcuObserverSyncDescriptor<TDomain> {
  path: string
  queryKey: readonly unknown[]
  parse: (content: unknown) => TDomain | null
  notFoundValue?: TDomain | null
  strict?: boolean
  supersedesReads?: boolean
  isUpdatesOnly?: boolean
}

export function useLcuObserverSync<TDomain>(
  descriptor: Accessor<LcuObserverSyncDescriptor<TDomain>> | LcuObserverSyncDescriptor<TDomain>,
  transport: Accessor<LcuTransport | null> | LcuTransport | null,
): void {
  const queryClient = useQueryClient()

  // External system sync: LCU observer stream subscription
  createEffect(
    () => {
      const currentDescriptor = typeof descriptor === 'function' ? descriptor() : descriptor
      const currentTransport = typeof transport === 'function' ? transport() : transport

      return {
        isUpdatesOnly: currentDescriptor.isUpdatesOnly,
        notFoundValue: currentDescriptor.notFoundValue,
        parse: currentDescriptor.parse,
        path: currentDescriptor.path,
        queryKey: currentDescriptor.queryKey,
        strict: currentDescriptor.strict,
        supersedesReads: currentDescriptor.supersedesReads,
        transport: currentTransport,
      }
    },
    ({ isUpdatesOnly, notFoundValue, parse, path, queryKey, strict, supersedesReads, transport: activeTransport }) => {
      if (!activeTransport) {
        return undefined
      }

      function sync(result: LcuResult) {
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
      }

      const unsubscribe = activeTransport.observe(path, sync, { isUpdatesOnly })

      return () => {
        unsubscribe
          .then((fn) => {
            return fn()
          })
          .catch(() => {
            // Cleanup errors are safe to ignore.
          })
      }
    },
  )
}
