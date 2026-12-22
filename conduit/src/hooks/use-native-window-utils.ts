import type { DeviceApprovalRequest, UpdateInfo } from '../app-types'

interface Overlays {
  approvals: DeviceApprovalRequest[]
  /** Which request opened the settings, or null when closed: asking again brings the window back to the front */
  settingsRequest: number | null
  updateVersion: string | null
}

export const overlayIds = ({ approvals, settingsRequest, updateVersion }: Overlays) => {
  const ids = approvals.map((approval) => {
    return `approval:${approval.approvalId}`
  })

  if (settingsRequest !== null) {
    ids.push(`settings:${settingsRequest}`)
  }

  if (updateVersion !== null) {
    ids.push(`update:${updateVersion}`)
  }

  return ids
}

/** What the window does as its overlays change: shows for a new one, hides after the last one */
export const windowChange = (previous: string[], current: string[]) => {
  if (current.length === 0) {
    return previous.length > 0 ? 'hide' : null
  }

  const hasNew = current.some((id) => {
    return !previous.includes(id)
  })

  return hasNew ? 'show' : null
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
