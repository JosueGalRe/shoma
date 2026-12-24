interface InstallParts<Event> {
  canInstall: () => Promise<boolean>
  check: () => Promise<{
    close: () => Promise<void>
    download: (onEvent: (event: Event) => void) => Promise<void>
    install: () => Promise<void>
  } | null>
  onEvent: (event: Event) => void
  relaunch: () => Promise<void>
}

/**
 * Installs the update and restarts, or gives why there's none to install. Without `canInstall` the updater would replace
 * something else than the app.
 */
export const installUpdate = async <Event>({ canInstall, check, onEvent, relaunch }: InstallParts<Event>) => {
  if (!(await canInstall())) {
    return 'update.notInstalled'
  }

  const update = await check()

  if (!update) {
    return 'update.notFound'
  }

  try {
    await update.download(onEvent)

    // Once more: the app may have been moved while it downloaded
    if (!(await canInstall())) {
      return 'update.notInstalled'
    }

    await update.install()
  } finally {
    // Neither the restart nor the error waits for it
    update.close().catch((error: unknown) => {
      console.error('Failed to release the update:', error)
    })
  }

  await relaunch()

  return null
}

export function formatUpdateDate(date: string | undefined): string | null {
  if (!date) {
    return null
  }

  const parsed = new Date(date)

  if (Number.isNaN(parsed.getTime())) {
    return null
  }

  return parsed.toLocaleDateString()
}
