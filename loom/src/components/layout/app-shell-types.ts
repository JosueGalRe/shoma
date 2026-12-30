import type { JSX } from '@solidjs/web'

export interface AppShellProps {
  children: JSX.Element
  // Room for Social's panel beside the screens, in a wide window once connected
  wide?: boolean
}
