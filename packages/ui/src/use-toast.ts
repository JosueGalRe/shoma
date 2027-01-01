import type { JSX } from '@solidjs/web'
import { createContext, useContext } from 'solid-js'

import type { IconName } from './icon-paths'

export type ToastType = 'error' | 'info' | 'success'

export interface ToastData {
  buttons?: () => JSX.Element
  icon?: IconName
  image?: string
}

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastOptions extends ToastData {
  action?: ToastAction
  // Adding again with the same id updates that toast in place
  id?: string
  secondaryAction?: ToastAction
  timeout?: number
  title: string
  type: ToastType
  urgent?: boolean
}

export interface ToastManager {
  add: (options: ToastOptions) => string
  close: (id: string) => void
}

export const ToastContext = createContext<ToastManager | null>(null)

// Shows a toast in the nearest ToastProvider (@shoma/ui/toast). `image` replaces the type's icon (a mode's art, as the
// Figma's invite snackbar), and `buttons` (icon buttons that answer it) replace the close: such a toast stays until
// Answered, so it neither times out on its own nor swipes away
export function useToast(): ToastManager {
  const manager = useContext(ToastContext)

  if (!manager) {
    throw new Error('useToast must be used within a ToastProvider.')
  }

  return manager
}
