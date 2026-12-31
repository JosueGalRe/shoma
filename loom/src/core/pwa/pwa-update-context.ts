import { createContext, useContext } from 'solid-js'

import type { PwaUpdateController } from './use-pwa-update'

export const PwaUpdateContext = createContext<PwaUpdateController | null>(null)

export function usePwaUpdateContext(): PwaUpdateController | null {
  return useContext(PwaUpdateContext)
}
