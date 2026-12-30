import type { JSX } from '@solidjs/web'

export interface ConnectLinkProps {
  children: JSX.Element
  onClick: () => void
  ref?: (element: HTMLButtonElement) => void
}
