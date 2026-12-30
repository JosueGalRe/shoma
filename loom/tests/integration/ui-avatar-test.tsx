import { createSignal, flush } from 'solid-js'

import { Avatar } from '@shoma/ui/avatar'
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

import type { AvatarProps } from '@shoma/ui/avatar'

function renderAvatar(avatarProps: AvatarProps) {
  const view = render(() => {
    return <Avatar {...avatarProps} />
  })

  return view.container
}

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Avatar', () => {
  it('falls back to the initials while there is no picture', () => {
    const container = renderAvatar({ name: 'Bryan Galdamez' })

    expect(container.textContent).toBe('BG')
  })

  it('shows the name and status beside the picture', () => {
    const container = renderAvatar({ name: 'Dylan Siliezar', status: 'En partida' })

    expect(container.textContent).toContain('Dylan Siliezar')
    expect(container.textContent).toContain('En partida')
  })

  it('shows initials until the picture loads and removes the img if it fails', () => {
    const container = renderAvatar({ image: 'https://example.invalid/avatar.png', name: 'Paola Carias' })
    const img = screen.getByRole('img', { name: 'Paola Carias' })

    expect(screen.getByText('PC').isConnected).toBe(true)
    fireEvent.load(img)
    flush()

    expect(container.textContent).toBe('')
    expect(container.querySelector('img')).not.toBeNull()

    const failing = renderAvatar({ image: 'https://example.invalid/missing.png', name: 'Ana Rivera' })
    const failingImg = screen.getByRole('img', { name: 'Ana Rivera' })
    const fallback = screen.getByText('AR')

    fireEvent.error(failingImg)
    flush()

    expect(failing.querySelector('img')).toBeNull()
    expect(fallback.isConnected).toBe(true)
  })

  it.each(['load', 'error'] as const)('ignores a late %s from a replaced image', (event) => {
    const [src, setSrc] = createSignal('a.png')

    render(() => {
      return <Avatar image={src()} name="Ana Rivera" />
    })

    const first = screen.getByRole('img')

    expect(first.getAttribute('src')).toBe('a.png')
    setSrc('b.png')
    flush()

    const second = screen.getByRole('img')

    expect(second).not.toBe(first)
    expect(second.getAttribute('src')).toBe('b.png')
    fireEvent[event](first)
    flush()
    expect(screen.getByRole('img')).toBe(second)
    expect(screen.getByText('AR').isConnected).toBe(true)
    fireEvent.load(second)
    flush()
    expect(screen.queryByText('AR')).toBeNull()
    expect(screen.getByRole('img')).toBe(second)
    fireEvent[event](first)
    flush()
    expect(screen.queryByText('AR')).toBeNull()
    expect(screen.getByRole('img')).toBe(second)
  })
})
