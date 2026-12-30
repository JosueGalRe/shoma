import { createEffect, createMemo, createSignal } from 'solid-js'

import { useNavigationStore } from '@/core/navigation'

import type { ConnectView } from '../connect-types'

export function useConnectView() {
  const navigation = useNavigationStore()
  const view = createMemo<ConnectView | undefined>(() => {
    return navigation.screen.screen === 'connect' ? navigation.screen.view : undefined
  })
  const [closedView, setClosedView] = createSignal<ConnectView | undefined>(undefined)
  const [isScanTapped, setIsScanTapped] = createSignal(false)
  const initialScreen = useNavigationStore.getState().screen
  let shownView: ConnectView | undefined = initialScreen.screen === 'connect' ? initialScreen.view : undefined

  // However it closed (the arrow, the browser's Back), the form knows where the focus was and a Forward isn't a tap
  createEffect(view, (nextView) => {
    if (nextView === shownView) {
      return
    }

    const previous = shownView

    shownView = nextView
    setClosedView(previous)

    if (previous === 'scan') {
      setIsScanTapped(false)
    }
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
