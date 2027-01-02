import { boolean, record, string } from 'valibot'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { isDebugEnabled } from '@/core/debug'
import { finiteNumber, parseOrNull, unknownArray, unknownRecord } from '@/core/lcu/parsers/base'
import { parseLcuConversationMessages } from '@/core/lcu/parsers/chat'
import { readRole } from '@/core/lcu/parsers/lobby'
import { parsePlayerRegalia, parseSummonerRegalia } from '@/core/lcu/parsers/regalia'
import { clearLogs, formatLogs } from '@/core/logger'

vi.mock('@/core/debug', () => {
  return { isDebugEnabled: vi.fn() }
})

describe('parser diagnostics', () => {
  beforeEach(() => {
    vi.mocked(isDebugEnabled).mockReturnValue(true)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.mocked(isDebugEnabled).mockReset()
    vi.restoreAllMocks()
    clearLogs()
  })

  test('ignores absent payloads and successful parses', () => {
    expect(parseOrNull(string(), null)).toBeNull()
    expect(parseOrNull(string(), undefined)).toBeNull()
    expect(parseOrNull(string(), 'private')).toBe('private')
    expect(formatLogs()).toBe('')
  })

  test.each(['', 'NONE', null, undefined])('normalizes unset role %j without a warning', (role) => {
    expect(readRole(role)).toBe('UNSELECTED')
    expect(console.warn).not.toHaveBeenCalled()
    expect(formatLogs()).toBe('')
  })

  test('reports an unexpected role without recording its value', () => {
    expect(readRole('INVALID_ROLE')).toBe('UNSELECTED')
    expect(formatLogs()).toMatch(/\[parser\] warn Validation failed .*parser=LobbyRole/)
    expect(formatLogs()).not.toContain('INVALID_ROLE')
  })

  test.each([
    ['SummonerRegalia', parseSummonerRegalia],
    ['PlayerRegalia', parsePlayerRegalia],
  ] as const)('identifies invalid %s payloads', (name, parse) => {
    expect(parse('private')).toBeNull()
    expect(formatLogs()).toContain(`parser=${name}`)
  })

  test('identifies the invalid chat field without exposing the message or its values', () => {
    const messages = parseLcuConversationMessages([{ body: 'private chat', id: false, timestamp: 'secret', token: 'private token' }])

    const logs = formatLogs()
    expect(messages).toEqual([])
    expect(logs).toContain('ChatMessage')
    expect(logs).toContain('$.id')
    expect(logs).toContain('invalid string')
    expect(logs).not.toMatch(/private|secret|false/)
  })

  test('omits dynamic record keys and rejected values', () => {
    expect(parseOrNull(record(string(), boolean()), { secretKey: 'private token' })).toBeNull()
    expect(formatLogs()).toContain('$.*')
    expect(formatLogs()).not.toMatch(/secretKey|private token/)
  })
})

describe('lcu base Valibot helpers', () => {
  describe('unknownRecord', () => {
    test('parses objects and rejects arrays', () => {
      const object = { id: 1 }

      expect(parseOrNull(unknownRecord, object)).toEqual(object)
      expect(parseOrNull(unknownRecord, ['entry'])).toBeNull()
    })

    test('returns null for null, undefined, and primitives', () => {
      expect(parseOrNull(unknownRecord, null)).toBeNull()
      expect(parseOrNull(unknownRecord, undefined)).toBeNull()
      expect(parseOrNull(unknownRecord, 'value')).toBeNull()
      expect(parseOrNull(unknownRecord, 12)).toBeNull()
      expect(parseOrNull(unknownRecord, false)).toBeNull()
    })
  })

  describe('primitive schemas', () => {
    test('parses strings including empty strings', () => {
      expect(parseOrNull(string(), 'Summoner')).toBe('Summoner')
      expect(parseOrNull(string(), '')).toBe('')
    })

    test('parses only finite numbers', () => {
      expect(parseOrNull(finiteNumber, 0)).toBe(0)
      expect(parseOrNull(finiteNumber, 42.5)).toBe(42.5)
      expect(parseOrNull(finiteNumber, -7)).toBe(-7)
      expect(parseOrNull(finiteNumber, '12')).toBeNull()
      expect(parseOrNull(finiteNumber, Number.NaN)).toBeNull()
      expect(parseOrNull(finiteNumber, Number.POSITIVE_INFINITY)).toBeNull()
    })

    test('parses booleans without coercion', () => {
      expect(parseOrNull(boolean(), true)).toBe(true)
      expect(parseOrNull(boolean(), false)).toBe(false)
      expect(parseOrNull(boolean(), 'true')).toBeNull()
      expect(parseOrNull(boolean(), 1)).toBeNull()
    })
  })

  describe('unknownArray', () => {
    test('parses arrays including empty arrays', () => {
      const values = [1, 'two']
      const empty: unknown[] = []

      expect(parseOrNull(unknownArray, values)).toEqual(values)
      expect(parseOrNull(unknownArray, empty)).toEqual(empty)
    })

    test('returns null for non-arrays', () => {
      expect(parseOrNull(unknownArray, null)).toBeNull()
      expect(parseOrNull(unknownArray, undefined)).toBeNull()
      expect(parseOrNull(unknownArray, { length: 0 })).toBeNull()
      expect(parseOrNull(unknownArray, '[]')).toBeNull()
    })
  })
})
