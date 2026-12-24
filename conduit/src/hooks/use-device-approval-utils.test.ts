import { expect, test } from 'bun:test'

import { addApproval, removeApproval } from './use-device-approval-utils'

const phone = { approvalId: 'a', browser: 'Safari', device: 'iPhone' }
const tablet = { approvalId: 'b', browser: 'Chrome', device: 'Tablet' }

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
