import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { i18n, useTranslation } from '@/i18n'

describe('i18n language switching and connected copy', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('switches from English to Spanish', async () => {
    const { t } = useTranslation()

    expect(t('connection.title')).toBe("Connect to Sho'ma")

    await i18n.changeLanguage('es')

    expect(t('connection.title')).toBe("Conectar con Sho'ma")
  })

  it('resolves current queue and ready-check copy', async () => {
    const { t } = useTranslation()

    expect(t('queue.findingMatch')).toBe('Finding match')

    await i18n.changeLanguage('es')

    expect(t('queue.findingMatch')).toBe('Encontrando partida')
    expect(t('readyCheck.accept')).toBe('Aceptar')
  })
})
