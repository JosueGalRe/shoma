import type { ComponentType } from 'react'

/** What this window mounts: nothing until the app says whether the main window is the native one */
export const chooseRoot = async (
  checkNative: () => Promise<boolean>,
  roots: { native: ComponentType; webview: ComponentType },
) => {
  try {
    return (await checkNative()) ? roots.native : roots.webview
  } catch (error) {
    console.error('failed to know which window is the main one:', error)

    // Without an answer the app sends no code either
    return roots.webview
  }
}
