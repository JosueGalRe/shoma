import { expect, test } from 'bun:test'

import { appReducer, initialAppState } from '../app-utils'

import {
  addApproval,
  followVisibility,
  overlayIds,
  removeApproval,
  updateToShow,
  windowChange,
} from './use-native-window-utils'

const phone = { approvalId: 'a', browser: 'Safari', device: 'iPhone' }
const tablet = { approvalId: 'b', browser: 'Chrome', device: 'Tablet' }

test('the window hides only after its last overlay closes', () => {
  const settings = { approvals: [], settingsRequest: 1, updateVersion: null }
  const steps = [
    settings,
    { ...settings, approvals: [phone] },
    { ...settings, approvals: [phone, tablet] },
    { ...settings, approvals: [phone, tablet], settingsRequest: null },
    { ...settings, approvals: [tablet], settingsRequest: null },
    { ...settings, settingsRequest: null },
  ].map(overlayIds)

  const changes = steps.map((step, index) => {
    return windowChange(steps[index - 1] ?? [], step)
  })

  expect(changes).toEqual(['show', 'show', 'show', null, null, 'hide'])
})

test('an update keeps the window open after the settings close', () => {
  const open = overlayIds({ approvals: [], settingsRequest: 1, updateVersion: '9.9.9' })
  const update = overlayIds({ approvals: [], settingsRequest: null, updateVersion: '9.9.9' })

  expect(windowChange(open, update)).toBeNull()
  expect(windowChange(update, [])).toBe('hide')
})

test('asking for the settings again brings the window back', () => {
  const once = appReducer(initialAppState, { type: 'OPEN_SETTINGS' })
  const twice = appReducer(once, { type: 'OPEN_SETTINGS' })
  const ids = [once, twice].map((state) => {
    return overlayIds({ approvals: [], settingsRequest: state.settingsRequest, updateVersion: null })
  })

  expect(twice.showSettings).toBe(true)
  expect(windowChange(ids[0] ?? [], ids[1] ?? [])).toBe('show')
})

test('approval requests wait for their turn and expire on their own', () => {
  const queue = addApproval(addApproval(addApproval([], phone), tablet), tablet)

  expect(queue).toEqual([phone, tablet])
  expect(removeApproval(queue, phone.approvalId)).toEqual([tablet])
})

test('a request left by a closed connection makes way for the next one', () => {
  const pending = addApproval([], phone)
  const next = addApproval(removeApproval(pending, phone.approvalId), tablet)

  expect(next[0]).toEqual(tablet)
  // Its own expiry, late, leaves the other alone
  expect(removeApproval(next, phone.approvalId)).toEqual([tablet])
})

const followed = async (isVisible: boolean, during?: string) => {
  const handlers = new Map<string, () => void>()
  const seen: boolean[] = []

  await followVisibility(
    {
      isVisible: () => {
        if (during) {
          handlers.get(during)?.()
        }

        return Promise.resolve(isVisible)
      },
      listen: (event, handler) => {
        handlers.set(event, handler)

        return Promise.resolve(() => {
          handlers.delete(event)
        })
      },
    },
    (visible) => {
      seen.push(visible)
    },
  )

  return seen
}

test('the native window counts as it is, whatever happened before anyone listened', async () => {
  expect(await followed(true)).toEqual([true])
  expect(await followed(false)).toEqual([false])
})

test('a change while asking is newer than the answer', async () => {
  expect(await followed(true, 'native-window-closed')).toEqual([false])
  expect(await followed(false, 'native-window-shown')).toEqual([true])
})

test('a held update is neither drawn nor shows the window', () => {
  const updateInfo = { date: null, notes: null, version: '9.9.9' }
  const held = updateToShow({ holdsUpdate: true, isNative: true, updateInfo })

  expect(held).toBeNull()
  expect(updateToShow({ holdsUpdate: false, isNative: true, updateInfo })).toEqual(updateInfo)
  // The classic window never waits
  expect(updateToShow({ holdsUpdate: true, isNative: false, updateInfo })).toEqual(updateInfo)
})
