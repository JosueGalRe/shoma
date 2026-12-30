import { flush } from 'solid-js'

import { Avatar } from '@shoma/ui/avatar'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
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
    const img = container.querySelector('img')

    expect(img).not.toBeNull()
    expect(container.textContent).toBe('PC')

    if (img) {
      fireEvent.load(img)
      flush()
    }

    expect(container.textContent).toBe('')
    expect(container.querySelector('img')).not.toBeNull()

    const failing = renderAvatar({ image: 'https://example.invalid/missing.png', name: 'Ana Rivera' })
    const failingImg = failing.querySelector('img')

    if (failingImg) {
      fireEvent.error(failingImg)
      flush()
    }

    expect(failing.querySelector('img')).toBeNull()
    expect(failing.textContent).toBe('AR')
  })
})
