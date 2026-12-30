import { createMemo, createSignal } from 'solid-js'

import { useNavigationStore } from '@/core/navigation'

import type { ConnectView } from '../connect-types'

export function useConnectView() {
  const navigation = useNavigationStore()
  const view = createMemo<ConnectView | undefined>(() => {
    return navigation.screen.screen === 'connect' ? navigation.screen.view : undefined
  })

  // However it closed (the arrow, the browser's Back), the form knows where the focus was and a Forward isn't a tap
  const viewTransition = createMemo<{ closed: ConnectView | undefined; current: ConnectView | undefined }>((previous) => {
    const current = view()

    if (!previous) {
      return { closed: undefined, current }
    }

    if (previous.current === current) {
      return previous
    }

    return { closed: previous.current, current }
  })
  const closedView = createMemo(() => {
    return viewTransition().closed
  })
  const [isScanTapped, setIsScanTapped] = createSignal<boolean>((previous) => {
    return closedView() === 'scan' ? false : (previous ?? false)
  })

  const open = (nextView: ConnectView) => {
    setIsScanTapped(nextView === 'scan')
    navigation.pushScreen({ screen: 'connect', view: nextView }, { transition: false })
  }

  // The form is the entry before, unless this view was opened directly
  const close = () => {
    navigation.goBack({ screen: 'connect' })
  }

  return { close, closedView, isScanTapped, open, view }
}
