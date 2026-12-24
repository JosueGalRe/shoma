import type { DeviceApprovalRequest, UpdateInfo } from '../app-types'

/** What the window does as the version of its update changes: shows for a new one, hides when there's none left */
export const windowChange = (previous: string | null, current: string | null) => {
  if (previous === current) {
    return null
  }

  return current === null ? 'hide' : 'show'
}

interface HeldUpdate {
  holdsUpdate: boolean
  isNative: boolean
  updateInfo: UpdateInfo | null
}

/** The update to draw, which is also the one that shows the window: next to the native window it may have to wait */
export const updateToShow = ({ holdsUpdate, isNative, updateInfo }: HeldUpdate) => {
  return isNative && holdsUpdate ? null : updateInfo
}

interface NativeWindow {
  isVisible: () => Promise<boolean>
  listen: (event: string, handler: () => void) => Promise<() => void>
}

/** Tells whether the native window is open: as it is once the listeners are ready, and from then on as it changes */
export const followVisibility = async ({ isVisible, listen }: NativeWindow, onChange: (visible: boolean) => void) => {
  let hasChanged = false

  const change = (visible: boolean) => {
    return () => {
      hasChanged = true
      onChange(visible)
    }
  }

  const unlisteners = await Promise.all([
    listen('native-window-shown', change(true)),
    listen('native-window-closed', change(false)),
  ])
  const visible = await isVisible()

  // A change meanwhile is newer than the answer
  if (!hasChanged) {
    onChange(visible)
  }

  return () => {
    for (const unlisten of unlisteners) {
      unlisten()
    }
  }
}

export const addApproval = (approvals: DeviceApprovalRequest[], request: DeviceApprovalRequest) => {
  return [...removeApproval(approvals, request.approvalId), request]
}

export const removeApproval = (approvals: DeviceApprovalRequest[], approvalId: string) => {
  return approvals.filter((approval) => {
    return approval.approvalId !== approvalId
  })
}
