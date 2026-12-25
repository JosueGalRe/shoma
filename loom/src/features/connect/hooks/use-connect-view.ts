import { useState } from 'react'

import { useCanGoBack, useNavigate, useRouter, useSearch } from '@tanstack/react-router'

import type { ConnectSearch, ConnectView } from '../connect-types'

export function useConnectView() {
  const router = useRouter()
  const navigate = useNavigate({ from: '/' })
  const canGoBack = useCanGoBack()
  const { view }: ConnectSearch = useSearch({ from: '/' })
  const [shownView, setShownView] = useState(view)
  const [closedView, setClosedView] = useState<ConnectView>()
  const [isScanTapped, setIsScanTapped] = useState(false)

  // However it closed (the arrow, the browser's Back), the form knows where the focus was and a Forward isn't a tap
  if (view !== shownView) {
    setShownView(view)
    setClosedView(shownView)

    if (shownView === 'scan') {
      setIsScanTapped(false)
    }
  }

  const open = (nextView: ConnectView) => {
    setIsScanTapped(nextView === 'scan')

    void navigate({
      search: (previous) => {
        return { ...previous, view: nextView }
      },
    })
  }

  // The form is the entry before, unless the URL opened this view
  const close = () => {
    if (canGoBack) {
      router.history.back()

      return
    }

    void navigate({
      replace: true,
      search: (previous) => {
        return { ...previous, view: undefined }
      },
    })
  }

  return { close, closedView, isScanTapped, open, view }
}
