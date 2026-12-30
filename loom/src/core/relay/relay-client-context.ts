import { createContext } from 'solid-js'

import type { RelayContextValue } from '@/core/relay/relay-client-provider-types'

export const RelayClientContext = createContext<RelayContextValue | null>(null)
