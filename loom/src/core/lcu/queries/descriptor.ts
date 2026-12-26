import { queryOptions } from '@tanstack/react-query'
import { object } from 'valibot'

import { finiteNumber, parseObjectOrNull } from '../parsers/base'

import type { LcuTransport } from '../../relay/lcu-transport'
import type { LcuQueryDescriptor } from './descriptor-types'

const ErrorStatusSchema = object({
  status: finiteNumber,
})

function readErrorStatus(error: unknown): number | null {
  return parseObjectOrNull(ErrorStatusSchema, error)?.status ?? null
}

function assertGoodAnswer(path: string, status: number): void {
  if (status < 200 || status >= 300) {
    throw new Error(`LCU request failed (${status}): ${path}`)
  }
}

// What the client says right now, past the cache: for a write that depends on it. Anything but a good answer throws,
// Save a missing resource where the descriptor doesn't mind it
export async function readLcuNow<TDomain>(
  descriptor: LcuQueryDescriptor<TDomain>,
  transport: LcuTransport | null,
): Promise<TDomain | null> {
  if (!transport) {
    throw new Error('No transport')
  }

  const { content, status } = await transport.request(descriptor.path)

  if (status === 404 && (!descriptor.strict || descriptor.notFoundValue !== undefined)) {
    return descriptor.notFoundValue ?? null
  }

  assertGoodAnswer(descriptor.path, status)

  const parsed = descriptor.parse(content)

  if (parsed === null && descriptor.strict) {
    throw new TypeError(`LCU answer not understood: ${descriptor.path}`)
  }

  return parsed
}

export function createLcuQueryOptions<TDomain>(descriptor: LcuQueryDescriptor<TDomain>, transport: LcuTransport | null) {
  return queryOptions({
    enabled: descriptor.enabled ? descriptor.enabled(transport) : Boolean(transport),
    queryFn: async (context) => {
      if (!transport) {
        throw new Error('No transport')
      }

      try {
        if (descriptor.strict) {
          // Asking for the signal is what has the query cancelled as its last observer goes
          const signal = descriptor.dropsUnused ? context.signal : undefined
          const now = await readLcuNow(descriptor, transport)

          signal?.throwIfAborted()

          return now
        }

        const result = await transport.request(descriptor.path)
        const parsed = result.status === 404 ? (descriptor.notFoundValue ?? null) : descriptor.parse(result.content)

        return parsed
      } catch (error) {
        if (!descriptor.strict && readErrorStatus(error) === 404) {
          return descriptor.notFoundValue ?? null
        }

        throw error
      }
    },
    queryKey: descriptor.queryKey,
    staleTime: descriptor.staleTime ?? 5000,
  })
}
