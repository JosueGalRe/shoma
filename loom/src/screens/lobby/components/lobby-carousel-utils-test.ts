import { expect, it } from 'vitest'

import { slotOffset } from './lobby-carousel-utils'

it('opens both gaps around the selected member and keeps outer slots evenly spaced', () => {
  const offsets = [0, 1, 2, 3, 4].map((index) => {
    return slotOffset(index, 2)
  })

  expect(offsets).toEqual([-236, -132, 0, 132, 236])
})

it('recenters an end slot without leaving a wide gap around the previous selection', () => {
  const offsets = [0, 1, 2, 3, 4].map((index) => {
    return slotOffset(index, 4)
  })

  expect(offsets).toEqual([-444, -340, -236, -132, 0])
})
