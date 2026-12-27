import type { LcuTransport } from '../../relay/lcu-transport'

export interface LcuQueryDescriptor<TDomain> {
  path: string
  queryKey: readonly unknown[]
  parse: (content: unknown) => TDomain | null
  enabled?: (transport: LcuTransport | null) => boolean
  notFoundValue?: TDomain | null
  staleTime?: number
  // Any answer but a good one is an error, a missing one or one that can't be read too, instead of reading what it brings.
  // Observed, it isn't news. With a `notFoundValue` of its own, a missing one is that
  strict?: boolean
  // Its answer is dropped once nobody shows it, instead of coming late over a newer one
  dropsUnused?: boolean
  // Observed, it drops the read on its way, asked for before it, instead of being replaced by its answer
  supersedesReads?: boolean
  // The query owns the initial read. An observer snapshot might arrive after a newer query result.
  isUpdatesOnly?: boolean
}
