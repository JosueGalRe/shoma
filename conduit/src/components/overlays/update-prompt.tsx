import { useState } from 'react'

import { Button, Card, Icon } from '@shoma/design-system'
import { invoke } from '@tauri-apps/api/core'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type DownloadEvent } from '@tauri-apps/plugin-updater'

import { formatUpdateDate, installUpdate } from './update-prompt-utils'

import type { UpdatePromptProps } from './update-prompt-types'

const canInstall = () => {
  return invoke<boolean>('can_install_update')
}

export function UpdatePrompt({ version, date, notes, onDismiss, t }: UpdatePromptProps) {
  const [isInstalling, setIsInstalling] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const formattedDate = formatUpdateDate(date)

  const handleInstall = async () => {
    try {
      setIsInstalling(true)
      setError(null)

      let downloaded = 0
      let contentLength = 0

      const onEvent = (event: DownloadEvent) => {
        switch (event.event) {
          case 'Started': {
            contentLength = event.data.contentLength || 0
            setProgress(0)
            break
          }
          case 'Progress': {
            downloaded += event.data.chunkLength

            if (contentLength > 0) {
              setProgress(Math.round((downloaded / contentLength) * 100))
            }

            break
          }
          case 'Finished': {
            setProgress(100)
            break
          }
        }
      }

      const problem = await installUpdate({ canInstall, check, onEvent, relaunch })

      if (problem) {
        setError(t(problem))
        setIsInstalling(false)
      }
    } catch (installError) {
      console.error('Failed to install update:', installError)
      setError(installError instanceof Error ? installError.message : String(installError))
      setIsInstalling(false)
    }
  }

  const handleLater = () => {
    localStorage.setItem('conduit-dismissed-version', version)
    onDismiss()
  }

  return (
    <Card className="absolute right-4 bottom-4 left-4 z-[150] flex flex-col gap-3 border border-[var(--shoma-border-gold)]/30 bg-[var(--conduit-surface)]/95 p-4 shadow-xl backdrop-blur-md">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--shoma-primary)]">
            <Icon name="download" size="sm" />

            <span>{t('update.available', { version })}</span>
          </div>

          {formattedDate && (
            <div className="text-xs text-[var(--shoma-text)]" suppressHydrationWarning>
              {formattedDate}
            </div>
          )}
        </div>

        {!isInstalling && (
          <button
            aria-label={t('update.dismiss')}
            type="button"
            onClick={handleLater}
            className="cursor-pointer border-none bg-transparent p-1 text-[var(--shoma-text)] transition-colors hover:text-[var(--shoma-text)]"
          >
            <Icon name="x" size="sm" />
          </button>
        )}
      </div>

      {notes && <div className="max-h-20 overflow-y-auto text-left text-xs text-[var(--shoma-text)]/80">{notes}</div>}

      {error && (
        <div className="rounded border border-[var(--shoma-destructive)]/20 bg-[var(--shoma-destructive)]/10 p-2 text-xs text-[var(--shoma-destructive)]">
          {error}
        </div>
      )}

      <div className="mt-1 flex items-center justify-end gap-2">
        {isInstalling ? (
          <div className="flex w-full items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--shoma-surface)]">
              <div
                className="h-full bg-[var(--shoma-primary)] transition-[width] duration-200 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>

            <span className="min-w-[3ch] text-right text-xs text-[var(--shoma-text)]">{progress}%</span>
          </div>
        ) : (
          <>
            <Button variant="secondary" onClick={handleLater} className="min-h-0 px-3 py-1 text-xs">
              {t('update.later')}
            </Button>

            <Button variant="primary" onClick={handleInstall} className="min-h-0 px-3 py-1 text-xs">
              {error ? t('update.retry') : t('update.installNow')}
            </Button>
          </>
        )}
      </div>
    </Card>
  )
}
