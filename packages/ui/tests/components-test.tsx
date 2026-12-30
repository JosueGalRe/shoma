import { createSignal, flush } from 'solid-js'

import { Toast } from '@kobalte/core/toast'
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
import { icons } from '../src/icon-paths'
import { OverlayContainer, OverlayCounter } from '../src/overlay-container'
import { useToast } from '../src/use-toast'

function renderToasts() {
  let manager: ReturnType<typeof useToast> | undefined

  function Driver() {
    manager = useToast()

    return null
  }

  const view = render(() => {
    return (
      <ToastProvider closeLabel="Close">
        <Driver />
      </ToastProvider>
    )
  })

  if (!manager) {
    throw new Error('Toast provider did not mount')
  }

  return { ...manager, unmount: view.unmount }
}

function swipeDown(node: HTMLElement) {
  Object.assign(node, { hasPointerCapture: vi.fn().mockReturnValue(false), setPointerCapture: vi.fn() })
  fireEvent.pointerDown(node, { button: 0, clientY: 0 })
  fireEvent.pointerMove(node, { clientY: 20 })
  fireEvent.pointerMove(node, { clientY: 90 })
  fireEvent.pointerUp(node, { clientY: 90 })
}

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
  vi.restoreAllMocks()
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

  it.each([true, false])('rejects invalid OTP input before changing the value or slots (controlled: %s)', (controlled) => {
    const onComplete = vi.fn()
    const onInvalid = vi.fn()
    const onChange = vi.fn()

    const view = render(() => {
      const [code, setCode] = createSignal('')

      return (
        <OtpField
          label="Pairing Code"
          length={6}
          value={controlled ? code() : undefined}
          onValueChange={(value) => {
            onChange(value)
            setCode(value)
          }}
          onValueComplete={onComplete}
          onValueInvalid={onInvalid}
        />
      )
    })

    const input = view.getByLabelText<HTMLInputElement>('Pairing Code')

    fireEvent.input(input, { target: { value: '12' } })
    flush()
    fireEvent.input(input, { target: { value: '12ab' } })
    flush()
    expect(input.value).toBe('12')
    expect(view.container.textContent).toContain('120000')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('12')
    expect(onComplete).not.toHaveBeenCalled()
    expect(onInvalid).toHaveBeenCalledTimes(1)

    fireEvent.input(input, { target: { value: `${input.value}3456` } })
    flush()
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('123456')
    expect(view.container.textContent).toContain('123456')
  })

  it.each([true, false])('rejects invalid OTP input once (cancelable beforeinput: %s)', (cancelable) => {
    const onInvalid = vi.fn()

    render(() => {
      return <OtpField label="Code" length={4} onValueInvalid={onInvalid} />
    })

    const input = screen.getByLabelText<HTMLInputElement>('Code')

    const accepted = fireEvent(input, new InputEvent('beforeinput', { bubbles: true, cancelable, data: '12ab' }))

    expect(accepted).toBe(!cancelable)

    if (accepted) {
      fireEvent.input(input, { target: { value: '12ab' } })
    }

    flush()
    expect(onInvalid).toHaveBeenCalledTimes(1)
    expect(input.value).toBe('')
  })

  it('submits named Select and OTP values only while enabled', () => {
    const [disabled, setDisabled] = createSignal(false)
    const [role, setRole] = createSignal('top')

    render(() => {
      return (
        <form aria-label="Pair">
          <Select
            disabled={disabled()}
            label="Lane"
            name="lane"
            options={[
              { label: 'Top', value: 'top' },
              { label: 'Mid', value: 'mid' },
            ]}
            value={role()}
            onValueChange={setRole}
          />

          <OtpField disabled={disabled()} label="Code" length={4} name="code" />
        </form>
      )
    })

    const form = screen.getByRole<HTMLFormElement>('form')

    fireEvent.input(screen.getByLabelText('Code'), { target: { value: '0123' } })
    setRole('mid')
    flush()

    expect([...new FormData(form)]).toEqual([
      ['lane', 'mid'],
      ['code', '0123'],
    ])

    setDisabled(true)
    flush()
    expect([...new FormData(form)]).toEqual([])
  })

  it('shows a question mark and names the empty and selected icon-only values', () => {
    const [lane, setLane] = createSignal<string | null>(null)

    render(() => {
      return (
        <Select
          iconOnly
          aria-label="Position"
          options={[{ icon: 'position-top', label: 'Top', value: 'top' }]}
          placeholder="Unselected"
          value={lane()}
          onValueChange={setLane}
        />
      )
    })

    const trigger = screen.getByRole('button', { name: 'Position Unselected' })

    expect(trigger.querySelector('[data-placeholder-shown] path')?.getAttribute('d')).toBe(icons['question-mark'].main[0])
    setLane('top')
    flush()
    expect(screen.getByRole('button', { name: 'Position Top' })).toBe(trigger)
    expect(trigger.querySelector('[data-placeholder-shown]')).toBeNull()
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

  it.each([true, false])('keeps info actions in Tab order and preserves tile arrows (multiple: %s)', (multiple) => {
    render(() => {
      return (
        <TileGroup aria-label="Spells" defaultValue={['flash']} multiple={multiple}>
          <Tile image="" infoLabel="About Flash" label="Flash" value="flash" onInfoClick={() => {}} />

          <RoundTile image="heal.png" infoLabel="About Heal" label="Heal" value="heal" onInfoClick={() => {}} />

          <Tile image="" infoLabel="About Ignite" label="Ignite" value="ignite" onInfoClick={() => {}} />
        </TileGroup>
      )
    })

    const flash = screen.getByRole('button', { name: 'Flash' })
    const info = screen.getAllByRole('button', { name: /^About/ })

    flash.focus()
    flush()

    expect(info).toHaveLength(3)

    // Simulate the browser's default Tab action from the focus left by the handlers in jsdom.
    for (const shiftKey of [false, true]) {
      const order = [flash, ...info]

      if (shiftKey) {
        order.reverse()
      }

      for (const target of order.slice(1)) {
        expect(fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey })).toBe(true)
        flush()

        const stops = [...document.querySelectorAll('button')].filter((button) => {
          return button.tabIndex >= 0
        })
        const active = document.activeElement
        const index = active instanceof HTMLButtonElement ? stops.indexOf(active) : -1

        expect(index).toBeGreaterThanOrEqual(0)
        stops[index + (shiftKey ? -1 : 1)]?.focus()
        flush()
        expect(document.activeElement).toBe(target)
      }
    }

    fireEvent.keyDown(flash, { key: 'ArrowRight' })
    flush()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Heal' }))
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

  it('updates the same toast node, removes its old action, then dismisses it', () => {
    const toast = renderToasts()
    const id = toast.add({ action: { label: 'Undo', onClick: vi.fn() }, title: 'Saved runes', type: 'success' })

    flush()

    const node = screen.getByRole('status')

    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    toast.add({ id, title: 'Updated runes', type: 'info' })
    flush()
    expect(screen.getByRole('status')).toBe(node)
    expect(node.textContent).toBe('Updated runes')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    toast.close(id)
    flush()
    expect(node.isConnected).toBe(false)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('restores a pending invite after its error is dismissed', async () => {
    const toast = renderToasts()
    const answer = vi.fn()

    const id = toast.add({
      buttons: () => {
        return <Button onClick={answer}>Accept</Button>
      },
      title: 'Invitation',
      type: 'info',
    })

    flush()
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    toast.add({ title: 'Failed to accept', type: 'error' })

    toast.add({
      buttons: () => {
        return <Button onClick={answer}>Retry</Button>
      },
      id,
      title: 'Updated invitation',
      type: 'info',
    })

    flush()
    expect(screen.getByRole('status').textContent).toBe('Failed to accept')
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(answer).toHaveBeenCalledTimes(2)
  })

  it('lets notices expire in order before returning to the next unanswered invite', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    try {
      const toast = renderToasts()
      const answer = vi.fn()
      const buttons = () => {
        return <Button onClick={answer}>Accept</Button>
      }
      const first = toast.add({ buttons, title: 'First invite', type: 'info' })

      toast.add({ buttons, title: 'Next invite', type: 'info' })
      flush()
      expect(screen.getByText('First invite')).toBeTruthy()
      toast.add({ timeout: 100, title: 'Notice one', type: 'info' })
      toast.add({ timeout: 100, title: 'Notice two', type: 'info' })
      toast.close(first)
      flush()

      for (const title of ['Notice one', 'Notice two']) {
        expect(screen.getByRole('status').textContent).toBe(title)
        await vi.advanceTimersByTimeAsync(100)
        flush()
      }

      expect(screen.getByText('Next invite')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
      expect(answer).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('never registers queued renderers with Kobalte, even when closed before display', () => {
    const show = vi.spyOn(Toast.toaster, 'show')
    const toast = renderToasts()
    const first = toast.add({ title: 'First', type: 'info' })
    const buttons = vi.fn()
    const queued = toast.add({ buttons, title: 'Waiting', type: 'info' })

    flush()
    toast.close(queued)
    toast.close(first)
    flush()
    expect(show).toHaveBeenCalledTimes(1)
    expect(buttons).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('releases the visible toast and never promotes pending callbacks after teardown', async () => {
    const show = vi.spyOn(Toast.toaster, 'show')
    const dismiss = vi.spyOn(Toast.toaster, 'dismiss')
    const toast = renderToasts()
    const buttons = vi.fn()

    toast.add({ title: 'First', type: 'info' })
    toast.add({ buttons, title: 'Waiting', type: 'info' })
    flush()
    toast.unmount()
    await Promise.resolve()
    toast.add({ buttons, title: 'Late answer', type: 'info' })
    flush()
    expect(show).toHaveBeenCalledTimes(1)
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(show.mock.results[0]?.value)
    expect(buttons).not.toHaveBeenCalled()
  })

  it.each(['Escape', 'swipe'])('blocks %s only for button toasts', async (gesture) => {
    const toast = renderToasts()
    const id = toast.add({
      buttons: () => {
        return <button type="button">Accept</button>
      },
      title: 'Invitation',
      type: 'info',
    })
    const dismiss = () => {
      const node = screen.getByRole('status')
      const button = screen.getByRole('button')

      button.focus()

      if (gesture === 'Escape') {
        fireEvent.keyDown(button, { key: 'Escape' })
      } else {
        swipeDown(node)
      }

      flush()
    }

    flush()
    dismiss()
    expect(screen.getByRole('status').hasAttribute('data-swipe')).toBe(false)
    expect(screen.getByRole('status').hasAttribute('data-closed')).toBe(false)
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy()
    toast.close(id)
    toast.add({ title: 'Notice', type: 'info' })
    flush()
    expect(screen.getByRole('status').textContent).toBe('Notice')
    dismiss()

    await waitFor(() => {
      expect(screen.queryByRole('status')).toBeNull()
    })
  })
})
