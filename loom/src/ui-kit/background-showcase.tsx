import { createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { attrs, create } from '@stylexjs/stylex'

// Stand-in for the map art the dashboard and lobby put behind the screen
const art = 'https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Ahri_0.jpg'

// The Loader of the pairing screen, and the screen background this whole catalog sits on: plain (connect, social)
// Or over map art (dashboard, lobby, champ select)
export function BackgroundShowcase() {
  const [withArt, setWithArt] = createSignal(false)

  return (
    <section {...attrs(styles.section)}>
      <ScreenBackground image={withArt() ? art : undefined} />

      <h2 {...attrs(text.heading3, styles.heading)}>Loader, ScreenBackground</h2>

      <Loader aria-label="Connecting" />

      <div>
        <Button
          variant="secondary"
          onClick={() => {
            setWithArt((current) => {
              return !current
            })
          }}
        >
          {withArt() ? 'Plain background' : 'Background with art'}
        </Button>
      </div>
    </section>
  )
}

const styles = create({
  heading: {
    margin: 0,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
  },
})
