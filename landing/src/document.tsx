import { For, HydrationScript } from '@solidjs/web'

// eslint-disable-next-line import/no-unassigned-import -- Vite collects this stylesheet for both generated entries.
import './styles.css'
import type { JSX } from '@solidjs/web'

import { createLocale, LocaleContext } from './i18n/locale'
import { DEFAULT_LOCALE, getAlternateLocales, LOCALE_METADATA, PRERENDER_ROUTES } from './i18n/locale-config'

interface DocumentProps {
  readonly children: JSX.Element
}

const origin = 'https://shoma.lol'
const image = `${origin}/og-image.png`

export default function Document(props: DocumentProps) {
  const language = createLocale()
  const { locale, messages } = language
  const meta = () => {
    return LOCALE_METADATA[locale()]
  }
  const canonical = () => {
    return origin + meta().path
  }

  return (
    <html dir={meta().direction} lang={meta().hreflang}>
      <head>
        <meta charset="utf-8" />

        <meta name="viewport" content="width=device-width, initial-scale=1" />

        <meta name="theme-color" content="#090f15" />

        <style>{'html { background: #090f15 }'}</style>

        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />

        <link rel="apple-touch-icon" href="/shoma.png" />

        <title>{messages().meta.title}</title>

        <meta name="description" content={messages().meta.description} />

        <link rel="canonical" href={canonical()} />

        <For each={PRERENDER_ROUTES}>
          {(route) => {
            return <link rel="alternate" hreflang={route.hreflang} href={origin + route.path} />
          }}
        </For>

        <link rel="alternate" hreflang="x-default" href={origin + LOCALE_METADATA[DEFAULT_LOCALE].path} />

        <meta property="og:type" content="website" />

        <meta property="og:site_name" content="Sho’ma" />

        <meta property="og:url" content={canonical()} />

        <meta property="og:locale" content={meta().ogLocale} />

        <For each={getAlternateLocales(locale())}>
          {(alternate) => {
            return <meta property="og:locale:alternate" content={alternate.ogLocale} />
          }}
        </For>

        <meta property="og:title" content={messages().meta.title} />

        <meta property="og:description" content={messages().meta.description} />

        <meta property="og:image" content={image} />

        <meta property="og:image:type" content="image/png" />

        <meta property="og:image:width" content="1200" />

        <meta property="og:image:height" content="630" />

        <meta property="og:image:alt" content={messages().meta.image} />

        <meta name="twitter:card" content="summary_large_image" />

        <meta name="twitter:title" content={messages().meta.title} />

        <meta name="twitter:description" content={messages().meta.description} />

        <meta name="twitter:image" content={image} />

        <meta name="twitter:image:alt" content={messages().meta.image} />

        {/* SSR bypasses StyleX's transformIndexHtml hook in development. */}
        {import.meta.env.DEV && (
          <>
            <link rel="stylesheet" href="/virtual:stylex.css" />

            <script type="module" src="/@id/virtual:stylex:runtime" />
          </>
        )}

        <HydrationScript />
      </head>

      <body>
        <LocaleContext value={language}>{props.children}</LocaleContext>
      </body>
    </html>
  )
}
