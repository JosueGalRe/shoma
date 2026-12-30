import { createSignal, flush } from 'solid-js'

import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { Avatar } from '../src/components/avatar'
import { BottomNav, BottomNavTab } from '../src/components/bottom-nav'
import { BottomSheet } from '../src/components/bottom-sheet'
import { Button } from '../src/components/button'
import { Checkbox } from '../src/components/checkbox'
import { Chip } from '../src/components/chip'
import { EmptySlot } from '../src/components/empty-slot'
import { FadeImage } from '../src/components/fade-image'
import { Icon } from '../src/components/icon'
import { IconButton } from '../src/components/icon-button'
import { Loader } from '../src/components/loader'
import { MessageBubble } from '../src/components/message-bubble'
import { Modal } from '../src/components/modal'
import { OtpField } from '../src/components/otp-field'
import { Radio, RadioGroup } from '../src/components/radio-group'
import { RoundTile } from '../src/components/round-tile'
import { ScreenBackground } from '../src/components/screen-background'
import { ScrollArea } from '../src/components/scroll-area'
import { Select } from '../src/components/select'
import { Stepper } from '../src/components/stepper'
import { Switch } from '../src/components/switch'
import { Tab, Tabs, TabsList, TabsPanel } from '../src/components/tabs'
import { TextField } from '../src/components/text-field'
import { Tile, TileGroup } from '../src/components/tile'
import { ToastProvider } from '../src/components/toast'
import { OverlayContainer, OverlayCounter } from '../src/overlay-container'
import { useToast } from '../src/use-toast'

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      disconnect(): void {}
      observe(): void {}
      unobserve(): void {}
    }
  }
})

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Solid 2 components', () => {
  it('renders buttons, icon buttons, icons (including crown and search), empty slots, chips, loader, bubbles, stepper, avatar, background, scroll area, fade image', () => {
    const onClick = vi.fn()
    const view = render(() => {
      return (
        <div>
          <ScreenBackground />

          <Button onClick={onClick}>Find Match</Button>

          <Button disabled variant="secondary">
            Cancel
          </Button>

          <IconButton aria-label="Search champions" variant="filled">
            <Icon name="search" size={20} />
          </IconButton>

          <Icon name="crown" size={14} />

          <EmptySlot aria-label="Invite friend" icon={<Icon name="add" />} variant="friend" />

          <Chip>Connected</Chip>

          <Loader aria-label="Connecting" />

          <MessageBubble variant="received">Ready?</MessageBubble>

          <MessageBubble variant="sent">On my way</MessageBubble>

          <Stepper aria-label="Create lobby" aria-valuetext="Step 2 of 3" step={2} steps={3} />

          <Avatar online name="Ahri Fox" status="In Lobby" />

          <ScrollArea>
            <FadeImage alt="Map art" src="https://example.invalid/art.png" />
          </ScrollArea>
        </div>
      )
    })

    fireEvent.click(view.getByRole('button', { name: 'Find Match' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(view.getByLabelText('Search champions')).toBeTruthy()
    expect(view.getByLabelText('Invite friend')).toBeTruthy()
    expect(view.getByText('Connected')).toBeTruthy()
    expect(view.getByRole('progressbar', { name: 'Connecting' })).toBeTruthy()
    expect(view.getByText('Ready?')).toBeTruthy()
    expect(view.getByText('On my way')).toBeTruthy()
    expect(view.getByText('Ahri Fox')).toBeTruthy()
    expect(view.getByText('In Lobby')).toBeTruthy()
  })

  it('toggles Checkbox, Switch, and RadioGroup state', () => {
    const onCheck = vi.fn()
    const onSwitch = vi.fn()
    const onRadio = vi.fn()

    const view = render(() => {
      const [checked, setChecked] = createSignal(false)
      const [openParty, setOpenParty] = createSignal(false)
      const [sort, setSort] = createSignal('alpha')

      return (
        <div>
          <Checkbox
            checked={checked()}
            label="Group offline"
            onCheckedChange={(next) => {
              setChecked(next)
              onCheck(next)
            }}
          />

          <Switch
            aria-label="Open party"
            checked={openParty()}
            onCheckedChange={(next) => {
              setOpenParty(next)
              onSwitch(next)
            }}
          />

          <RadioGroup
            aria-label="Sort"
            value={sort()}
            onValueChange={(next) => {
              setSort(next)
              onRadio(next)
            }}
          >
            <Radio label="Alphabetical" value="alpha" />

            <Radio label="By status" value="status" />
          </RadioGroup>
        </div>
      )
    })

    fireEvent.click(view.getByLabelText('Group offline'))
    fireEvent.click(view.getByLabelText('Open party'))
    fireEvent.click(view.getByLabelText('By status'))
    flush()

    expect(onCheck).toHaveBeenCalledWith(true)
    expect(onSwitch).toHaveBeenCalledWith(true)
    expect(onRadio).toHaveBeenCalledWith('status')
  })

  it('handles TextField typing, clear button, and error display', () => {
    const view = render(() => {
      const [value, setValue] = createSignal('Ahri')

      return (
        <TextField
          clearLabel="Clear search"
          error={value() === '' ? 'Required' : undefined}
          label="Champion"
          value={value()}
          onValueChange={setValue}
        />
      )
    })

    const input = view.getByLabelText('Champion')

    expect(input instanceof HTMLInputElement && input.value).toBe('Ahri')

    fireEvent.click(view.getByRole('button', { name: 'Clear search' }))
    flush()

    expect(input instanceof HTMLInputElement && input.value).toBe('')
    expect(view.getByText('Required')).toBeTruthy()
  })

  it('handles OtpField numeric input, completion, and invalid character rejection', () => {
    const onComplete = vi.fn()
    const onInvalid = vi.fn()

    const view = render(() => {
      const [code, setCode] = createSignal('')

      return (
        <OtpField
          label="Pairing Code"
          length={6}
          value={code()}
          onValueChange={setCode}
          onValueComplete={onComplete}
          onValueInvalid={onInvalid}
        />
      )
    })

    const input = view.getByLabelText('Pairing Code')

    fireEvent.input(input, { target: { value: '12ab' } })
    flush()
    expect(onInvalid).toHaveBeenCalledTimes(1)

    fireEvent.input(input, { target: { value: '482917' } })
    flush()
    expect(onComplete).toHaveBeenCalledWith('482917')
  })

  it('selects options in Select and switches Tabs & BottomNav', async () => {
    const onSelect = vi.fn()
    const onTab = vi.fn()

    const view = render(() => {
      const [role, setRole] = createSignal<string | null>('mid')
      const [tab, setTab] = createSignal('picks')

      return (
        <div>
          <Select
            label="Primary role"
            options={[
              { icon: 'position-top', label: 'Top', value: 'top' },
              { icon: 'position-middle', label: 'Mid', value: 'mid' },
            ]}
            value={role()}
            onValueChange={(next) => {
              setRole(next)
              onSelect(next)
            }}
          />

          <Tabs
            value={tab()}
            onValueChange={(next) => {
              setTab(next)
              onTab(next)
            }}
          >
            <TabsList>
              <Tab value="picks">Picks</Tab>

              <Tab value="runes">Runes</Tab>
            </TabsList>

            <TabsPanel value="picks">Picks Body</TabsPanel>

            <TabsPanel value="runes">Runes Body</TabsPanel>
          </Tabs>

          <Tabs defaultValue="champion">
            <BottomNav aria-label="Sections">
              <BottomNavTab icon={<Icon name="champion" />} value="champion">
                Champion
              </BottomNavTab>

              <BottomNavTab icon={<Icon name="spell" />} value="spells">
                Spells
              </BottomNavTab>
            </BottomNav>
          </Tabs>
        </div>
      )
    })

    expect(view.getByText('Picks Body')).toBeTruthy()
    fireEvent.click(view.getByRole('tab', { name: 'Runes' }))
    flush()
    expect(onTab).toHaveBeenCalledWith('runes')

    const trigger = view.getByRole('button', { name: /Primary role/i })

    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    flush()

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Top' })).toBeTruthy()
    })

    const topOption = screen.getByRole('option', { name: 'Top' })

    fireEvent.pointerDown(topOption)
    fireEvent.click(topOption)
    flush()
    expect(onSelect).toHaveBeenCalledWith('top')
  })

  it('supports single and multiple TileGroup with Tile, RoundTile, and TileInfo', () => {
    const onSingle = vi.fn()
    const onMulti = vi.fn()
    const onInfo = vi.fn()

    const view = render(() => {
      const [champ, setChamp] = createSignal<string[]>(['ahri'])
      const [spells, setSpells] = createSignal<string[]>(['flash'])

      return (
        <div>
          <TileGroup
            aria-label="Champions"
            value={champ()}
            onValueChange={(next) => {
              setChamp(next)
              onSingle(next)
            }}
          >
            <Tile
              image=""
              infoLabel="About Ahri"
              label="Ahri"
              value="ahri"
              onInfoClick={() => {
                onInfo('ahri')
              }}
            />

            <Tile image="" label="Thresh" value="thresh" />
          </TileGroup>

          <TileGroup
            multiple
            aria-label="Spells"
            value={spells()}
            onValueChange={(next) => {
              setSpells(next)
              onMulti(next)
            }}
          >
            <RoundTile image="flash.png" label="Flash" value="flash" />

            <RoundTile image="ignite.png" label="Ignite" value="ignite" />
          </TileGroup>
        </div>
      )
    })

    fireEvent.click(view.getByRole('button', { name: 'Thresh' }))
    fireEvent.click(view.getByLabelText('About Ahri'))
    fireEvent.click(view.getByRole('button', { name: 'Ignite' }))
    flush()

    expect(onSingle).toHaveBeenCalledWith(['thresh'])
    expect(onInfo).toHaveBeenCalledWith('ahri')
    expect(onMulti).toHaveBeenCalledWith(['flash', 'ignite'])
  })

  it('mounts Modal and full-height BottomSheet in OverlayContainer and tracks OverlayCounter + coverScreenFoot', async () => {
    const counter = vi.fn()
    const portalHost = document.createElement('div')

    document.body.append(portalHost)

    const view = render(() => {
      const [modalOpen, setModalOpen] = createSignal(false)
      const [sheetOpen, setSheetOpen] = createSignal(false)

      return (
        <OverlayContainer
          value={() => {
            return portalHost
          }}
        >
          <OverlayCounter value={counter}>
            <Button
              onClick={() => {
                setModalOpen(true)
              }}
            >
              Open Modal
            </Button>

            <Button
              onClick={() => {
                setSheetOpen(true)
              }}
            >
              Open Sheet
            </Button>

            <Modal description="Confirm swap" open={modalOpen()} title="Champion Swap" onOpenChange={setModalOpen}>
              <Button
                onClick={() => {
                  setModalOpen(false)
                }}
              >
                Accept
              </Button>
            </Modal>

            <BottomSheet
              fullHeight
              closeLabel="Back"
              footer={<Button>Send Invites</Button>}
              open={sheetOpen()}
              title="Invite Friends"
              onOpenChange={setSheetOpen}
            >
              <p>Friends list</p>
            </BottomSheet>
          </OverlayCounter>
        </OverlayContainer>
      )
    })

    fireEvent.click(view.getByRole('button', { name: 'Open Modal' }))

    await waitFor(() => {
      expect(portalHost.textContent).toContain('Champion Swap')
    })

    expect(counter).toHaveBeenCalledWith(1)

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    flush()

    await waitFor(() => {
      expect(view.getByRole('button', { name: 'Open Sheet' })).toBeTruthy()
    })

    fireEvent.click(view.getByRole('button', { name: 'Open Sheet' }))

    await waitFor(() => {
      expect(portalHost.textContent).toContain('Invite Friends')
    })

    expect(document.documentElement.style.getPropertyValue('--toast-screen')).toBe('0')

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    flush()

    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue('--toast-screen')).toBe('')
    })

    portalHost.remove()
  })

  it('shows, updates in place, and closes toasts through ToastProvider + useToast', async () => {
    const onAction = vi.fn()

    function ToastDriver() {
      const toast = useToast()

      return (
        <div>
          <Button
            onClick={() => {
              toast.add({
                action: { label: 'Undo', onClick: onAction },
                id: 'status',
                title: 'Saved runes',
                type: 'success',
              })
            }}
          >
            Show Toast
          </Button>

          <Button
            onClick={() => {
              toast.add({
                id: 'status',
                title: 'Updated runes',
                type: 'info',
              })
            }}
          >
            Update Toast
          </Button>

          <Button
            onClick={() => {
              toast.close('status')
            }}
          >
            Close Toast
          </Button>
        </div>
      )
    }

    const view = render(() => {
      return (
        <ToastProvider closeLabel="Close">
          <ToastDriver />
        </ToastProvider>
      )
    })

    fireEvent.click(view.getByRole('button', { name: 'Show Toast' }))

    await waitFor(() => {
      expect(screen.getByText('Saved runes')).toBeTruthy()
    })

    fireEvent.click(view.getByRole('button', { name: 'Update Toast' }))

    await waitFor(() => {
      expect(screen.getByText('Updated runes')).toBeTruthy()
    })

    fireEvent.click(view.getByRole('button', { name: 'Close Toast' }))
    flush()
  })
})
