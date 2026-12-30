import type { JSX } from '@solidjs/web'
import type { Accessor } from 'solid-js'

import type { UseRelayClientResult } from '@/core/relay/hooks'
import type { LcuTransport } from '@/core/relay/lcu-transport'

export interface RelayClientProviderProps {
  children?: JSX.Element
}

export type RelayContextValue = UseRelayClientResult & {
  transport: Accessor<LcuTransport | null>
}
