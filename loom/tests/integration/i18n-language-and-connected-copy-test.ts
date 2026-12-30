import { createComponent, render } from '@solidjs/web'
import { flush } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { i18n, useTranslation } from '@/i18n'

describe('i18n language switching and connected copy', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('updates a mounted button label when switching from English to Spanish', async () => {
    const root = document.createElement('div')
    const dispose = render(() => {
      const { t } = useTranslation()

      return createComponent(Button, {
        get children() {
          return t('connection.title')
        },
      })
    }, root)

    try {
      flush()
      const button = root.querySelector('button')

      expect(button?.textContent).toBe("Connect to Sho'ma")
      await i18n.changeLanguage('es')
      flush()
      expect(button?.textContent).toBe("Conectar con Sho'ma")
    } finally {
      dispose()
    }
  })

  it('resolves current queue and ready-check copy', async () => {
    const { t } = useTranslation()

    expect(t('queue.findingMatch')).toBe('Finding match')

    await i18n.changeLanguage('es')

    expect(t('queue.findingMatch')).toBe('Encontrando partida')
    expect(t('readyCheck.accept')).toBe('Aceptar')
  })
})
