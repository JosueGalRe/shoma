import type { JSX } from '@solidjs/web'

import { render } from '@solidjs/testing-library'

import { createLocale, LocaleContext } from '../src/i18n/locale'
import { LandingPage } from '../src/landing-page'

export function renderLocalized(ui: () => JSX.Element) {
  return render(() => {
    const language = createLocale()

    return <LocaleContext value={language}>{ui()}</LocaleContext>
  })
}

export function renderLandingPage() {
  return renderLocalized(() => {
    return <LandingPage />
  })
}
