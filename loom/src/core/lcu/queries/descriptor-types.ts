import type { LcuTransport } from '../../relay/lcu-transport'

export interface LcuQueryDescriptor<TDomain> {
  path: string
  queryKey: readonly unknown[]
  parse: (content: unknown) => TDomain | null
  enabled?: (transport: LcuTransport | null) => boolean
  notFoundValue?: TDomain | null
  staleTime?: number
  // Any answer but a good one is an error, a missing one too, instead of reading what it brings
  strict?: boolean
}
