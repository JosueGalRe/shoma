import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { useUiStore } from '@/core/state/ui-store'
import { i18n } from '@/i18n'

import {
  AHRI,
  connectedHarness,
  createReadyCheck,
  emit,
  findAnswer,
  openAt,
  openChat,
  pressEscape,
  readHidden,
  settle,
  write,
} from './connected-layout-harness'

export const MEMBER = 'lobby.memberMenu.promote'
export const ACCEPT: [string, string] = ['readyCheck.accept', LcuPaths.matchmaking.readyCheckAccept]
export const DECLINE: [string, string] = ['readyCheck.decline', LcuPaths.matchmaking.readyCheckDecline]

export function installInertFocusGuard(): void {
  let restoreFocus: (() => void) | null = null

  beforeEach(() => {
    const originalFocus: unknown = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'focus')?.value

    // As browsers do, unlike jsdom
    const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function skipInert(this: HTMLElement, options) {
      if (!this.closest('[inert]') && typeof originalFocus === 'function') {
        Reflect.apply(originalFocus, this, [options])
      }
    })

    restoreFocus = () => {
      spy.mockRestore()
    }
  })

  afterEach(() => {
    restoreFocus?.()
    restoreFocus = null
  })
}

export function findMemberSheet(): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"]:not([data-social])')].find(({ textContent }) => {
    return textContent.includes(i18n.t(MEMBER))
  })
}

export async function openMemberSheet(): Promise<void> {
  const opener = document.querySelector<HTMLElement>(`button[aria-label="${i18n.t(MEMBER)}"]`)

  opener?.focus()
  opener?.click()
  flush()
  await settle(400)
}

export async function closeMemberSheet(closing: 'click' | 'keyboard'): Promise<void> {
  if (closing === 'click') {
    findMemberSheet()
      ?.querySelector<HTMLElement>(`button[aria-label="${i18n.t('common.back')}"]`)
      ?.click()

    flush()
    await settle(400)
  } else {
    await pressEscape()
  }

  expect(findMemberSheet()).toBeUndefined()
}

export async function expectOnlyMemberSheet(): Promise<void> {
  expect(document.querySelectorAll('[role$="dialog"]')).toHaveLength(1)
  expect(findMemberSheet()?.contains(document.activeElement)).toBe(true)
  expect(readHidden()).toBeNull()
  expect(useUiStore.getState().isSocialOpen).toBe(true)
}

export async function openMatch({
  key,
  open,
  timer = 3,
  wide,
}: {
  key: string
  open: string
  timer?: number
  wide: boolean
}): Promise<{ readPosts: () => string[] }> {
  await openAt('/connected/lobby', { party: true, phase: 'Matchmaking', wide })

  if (open === 'a chat') {
    await openChat(AHRI.id)
    await write('one sec')
  } else if (open === "the lobby's sheet") {
    await openMemberSheet()
  } else if (open !== 'nothing') {
    useUiStore.getState().setSocialOpen(true)
    flush()
    await settle(400)
  }

  if (open === "Social's sheet") {
    document.querySelector<HTMLElement>(`button[aria-label="${i18n.t('social.options.title')}"]`)?.click()
    flush()
  }

  await settle(400)
  await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(timer))
  await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
  await settle(400)
  findAnswer(key)?.focus()
  flush()

  const sent = vi.spyOn(connectedHarness.transport, 'request')

  return {
    readPosts: () => {
      return sent.mock.calls.flatMap(([to, method]) => {
        return method === 'POST' ? [to] : []
      })
    },
  }
}
