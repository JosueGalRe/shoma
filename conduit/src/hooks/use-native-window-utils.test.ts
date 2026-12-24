import { expect, test } from 'bun:test'

import { addApproval, followVisibility, removeApproval, updateToShow, windowChange } from './use-native-window-utils'

const phone = { approvalId: 'a', browser: 'Safari', device: 'iPhone' }
const tablet = { approvalId: 'b', browser: 'Chrome', device: 'Tablet' }

test('the window shows for an update and hides after it', () => {
  expect(windowChange(null, '9.9.8')).toBe('show')
  expect(windowChange('9.9.8', '9.9.8')).toBeNull()
  expect(windowChange('9.9.8', '9.9.9')).toBe('show')
  expect(windowChange('9.9.9', null)).toBe('hide')
  expect(windowChange(null, null)).toBeNull()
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
