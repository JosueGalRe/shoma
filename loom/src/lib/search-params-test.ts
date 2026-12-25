import { describe, expect, test } from 'vitest'

import { parseSearch, stringifySearch } from './search-params'

describe('search params', () => {
  test.each(['123456', '000123', '012345', '1e5', '123456.0', ' 123456', '+123456', '"123456"', '[123456]', ''])(
    'keeps the code %j as the text of the URL, and writes it back the same',
    (code) => {
      const search = `?code=${encodeURIComponent(code)}`

      expect(parseSearch(search)).toEqual({ code })
      expect(stringifySearch(parseSearch(search))).toBe(search)
    },
  )

  test('drops a repeated code', () => {
    expect(parseSearch('?code=123456&code=654321')).toEqual({})
  })

  test("leaves the other screens' params as the router reads them", () => {
    const search = { option: 'spells', slot: 1 }

    expect(parseSearch('?option=spells&slot=1')).toEqual(search)
    expect(stringifySearch(search)).toBe('?option=spells&slot=1')
    expect(stringifySearch({ code: '123456', view: 'scan' })).toBe('?view=scan&code=123456')
    expect(stringifySearch({ code: undefined })).toBe('')
  })
})
