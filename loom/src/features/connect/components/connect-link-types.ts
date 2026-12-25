import type { ReactNode, Ref } from 'react'

export interface ConnectLinkProps {
  children: ReactNode
  onClick: () => void
  ref?: Ref<HTMLButtonElement>
}
