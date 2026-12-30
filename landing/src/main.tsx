import { render } from '@solidjs/web'

import { LandingPage } from './landing-page'

const root = document.getElementById('root')

if (root) {
  render(() => {
    return <LandingPage />
  }, root)
}
