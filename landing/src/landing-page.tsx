import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { ArchitectureSection } from './components/architecture-section'
import { DownloadSection } from './components/download-section'
import { FaqSection } from './components/faq-section'
import { HeroSection } from './components/hero-section'
import { SiteFooter } from './components/site-footer'
import { SiteHeader } from './components/site-header'
import { WalkthroughSection } from './components/walkthrough-section'
import { useDocumentLocale, useMessages } from './i18n/locale'
import { landingLayout } from './landing-styles'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface LandingPageProps {
  readonly style?: StyleXStyles
}

export function LandingPage(props: LandingPageProps) {
  const messages = useMessages()

  useDocumentLocale()

  return (
    <div {...attrs(styles.page, props.style)}>
      <SiteHeader />

      <main>
        <HeroSection />

        <WalkthroughSection />

        <hr {...attrs(landingLayout.hairline)} />

        <ArchitectureSection copy={messages().architecture} />

        <DownloadSection />

        <FaqSection copy={messages().faq} />
      </main>

      <SiteFooter copy={messages().footer} />
    </div>
  )
}

const styles = create({
  page: { backgroundColor: color.background, color: color.text, minHeight: '100dvh' },
})
