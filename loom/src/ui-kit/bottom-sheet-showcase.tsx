import { createSignal } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { attrs, create } from '@stylexjs/stylex'

type SheetKind = 'add-friend' | 'kit' | 'options'

// The Figma UI KIT "Bottom Sheet" plus the two sheets of the Social screens: "Options" (short) and "Add Friend" (tall)
export function BottomSheetShowcase() {
  const [open, setOpen] = createSignal<SheetKind | null>(null)
  const [gameName, setGameName] = createSignal('')
  const [tagLine, setTagLine] = createSignal('')

  function handleOpenChange(sheet: SheetKind) {
    return (next: boolean) => {
      setOpen(next ? sheet : null)
    }
  }

  return (
    <section {...attrs(styles.section)}>
      <h2 {...attrs(text.heading3, styles.heading)}>BottomSheet</h2>

      <div {...attrs(styles.row)}>
        <Button
          variant="secondary"
          onClick={() => {
            setOpen('kit')
          }}
        >
          UI kit
        </Button>

        <Button
          variant="secondary"
          onClick={() => {
            setOpen('options')
          }}
        >
          Options
        </Button>

        <Button
          variant="secondary"
          onClick={() => {
            setOpen('add-friend')
          }}
        >
          Add friend
        </Button>
      </div>

      <BottomSheet
        description="Here you can have text"
        open={open() === 'kit'}
        title="Title"
        onOpenChange={handleOpenChange('kit')}
      >
        {null}
      </BottomSheet>

      <BottomSheet closeLabel="Back" open={open() === 'options'} title="Options" onOpenChange={handleOpenChange('options')}>
        <p {...attrs(text.body1, styles.option)}>Sort Alphabetically</p>

        <p {...attrs(text.body1, styles.option)}>Sort by Status</p>

        <p {...attrs(text.body1, styles.option)}>Group Offline</p>
      </BottomSheet>

      <BottomSheet
        closeLabel="Back"
        open={open() === 'add-friend'}
        style={styles.tall}
        title="Add Friend"
        onOpenChange={handleOpenChange('add-friend')}
      >
        <TextField label="Game name" placeholder="Type game name" value={gameName()} onValueChange={setGameName} />

        <TextField label="Tag line" placeholder="#" value={tagLine()} onValueChange={setTagLine} />

        <Button disabled={gameName() === '' || tagLine() === ''} style={styles.fullWidth}>
          Add friend
        </Button>
      </BottomSheet>
    </section>
  )
}

const styles = create({
  fullWidth: {
    width: '100%',
  },
  heading: {
    margin: 0,
  },
  option: {
    margin: 0,
    paddingBlock: 5,
  },
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 24,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
  },
  // Add Friend fills the screen below the status bar in the Figma
  tall: {
    height: 'calc(100dvh - 72px + 48px)',
  },
})
