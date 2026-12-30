import { Avatar } from '@shoma/ui/avatar'
import { cleanup, render } from '@solidjs/testing-library'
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
})
