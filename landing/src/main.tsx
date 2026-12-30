import { render } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { attrs } from '@stylexjs/stylex'

import { ConduitWindowPreview } from './components/conduit-window-preview'
import { LoomPhonePreview } from './components/loom-phone-preview'
import { landingLayout } from './landing-styles'

import type { PhoneScene } from './components/loom-phone-preview'

const root = document.getElementById('root')

if (root) {
  render(() => {
    const [scene, setScene] = createSignal<PhoneScene>('match-found')

    return (
      <main {...attrs(landingLayout.container)}>
        <ConduitWindowPreview />

        <LoomPhonePreview scene={scene()} onSceneChange={setScene} />
      </main>
    )
  }, root)
}
