import { describe, expect, test } from 'vitest'

import { parseReadyCheck } from '../../../src/core/lcu/parsers/ready-check'

describe('lcu ready-check parser', () => {
  test('parses whole ready checks', () => {
    expect(parseReadyCheck({ playerResponse: 'None', state: 'InProgress', timer: 8 })).toEqual({
      playerResponse: 'None',
      state: 'InProgress',
      timer: 8,
    })
  })

  test('returns null for part of one, or an answer it does not know', () => {
    expect(parseReadyCheck({ timer: 0 })).toBeNull()
    expect(parseReadyCheck({ state: 'InProgress', timer: 0 })).toBeNull()
    expect(parseReadyCheck({ playerResponse: '', state: 'InProgress', timer: 0 })).toBeNull()
    expect(parseReadyCheck({ playerResponse: 'None', timer: 0 })).toBeNull()
  })

  test('returns null when timer is missing, invalid, or content is not an object', () => {
    expect(parseReadyCheck({ playerResponse: 'Accepted', state: 'EveryoneReady' })).toBeNull()
    expect(parseReadyCheck({ playerResponse: 'None', state: 'InProgress', timer: '8' })).toBeNull()
    expect(parseReadyCheck({ playerResponse: 'None', state: 'InProgress', timer: Number.NaN })).toBeNull()
    expect(parseReadyCheck(null)).toBeNull()
    expect(parseReadyCheck(undefined)).toBeNull()
    expect(parseReadyCheck('bad')).toBeNull()
  })
})
