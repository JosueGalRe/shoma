import { flush } from 'solid-js'

import { EmptySlot } from '@shoma/ui/empty-slot'
import { RoundTile } from '@shoma/ui/round-tile'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'

function buttonNamed(container: HTMLElement, name: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find((element) => {
    return (element.getAttribute('aria-label') ?? element.textContent) === name
  })

  if (!button) {
    throw new Error(`No button named ${name}`)
  }

  return button
}

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Tile', () => {
  it('picks a tile by its label and reports the group value', () => {
    const onValueChange = vi.fn()
    const view = render(() => {
      return (
        <TileGroup aria-label="Champion" value={['Jinx']} onValueChange={onValueChange}>
          <Tile image="jinx.png" label="Jinx" value="Jinx" />

          <Tile image="ahri.png" label="Ahri" value="Ahri" />
        </TileGroup>
      )
    })

    expect(buttonNamed(view.container, 'Jinx').getAttribute('aria-pressed')).toBe('true')
    expect(buttonNamed(view.container, 'Ahri').getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(buttonNamed(view.container, 'Ahri'))
    flush()

    expect(onValueChange).toHaveBeenCalledWith(['Ahri'])
  })

  it('opens the info without picking the tile', () => {
    const onValueChange = vi.fn()
    const onInfo = vi.fn()
    const view = render(() => {
      return (
        <TileGroup multiple aria-label="Summoner spells" value={[]} onValueChange={onValueChange}>
          <Tile image="flash.png" infoLabel="Flash details" label="Flash" value="SummonerFlash" onInfoClick={onInfo} />
        </TileGroup>
      )
    })

    fireEvent.click(buttonNamed(view.container, 'Flash details'))
    flush()

    expect(onInfo).toHaveBeenCalledOnce()
    expect(onValueChange).not.toHaveBeenCalled()
  })
})

describe('@shoma/ui RoundTile', () => {
  it('is named by its label since it shows no text', () => {
    const onValueChange = vi.fn()
    const view = render(() => {
      return (
        <TileGroup aria-label="Primary path" value={['Precision']} onValueChange={onValueChange}>
          <RoundTile image="precision.png" label="Precision" value="Precision" />

          <RoundTile image="sorcery.png" label="Sorcery" value="Sorcery" />
        </TileGroup>
      )
    })

    expect(buttonNamed(view.container, 'Precision').getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(buttonNamed(view.container, 'Sorcery'))
    flush()

    expect(onValueChange).toHaveBeenCalledWith(['Sorcery'])
  })
})

describe('@shoma/ui EmptySlot', () => {
  it('is a named button that ignores clicks while disabled', () => {
    const onClick = vi.fn()
    const view = render(() => {
      return <EmptySlot disabled aria-label="Pick a champion" icon={null} onClick={onClick} />
    })

    fireEvent.click(buttonNamed(view.container, 'Pick a champion'))
    flush()

    expect(onClick).not.toHaveBeenCalled()
  })
})
