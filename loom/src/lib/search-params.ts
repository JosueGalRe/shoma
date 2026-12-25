import { defaultParseSearch, defaultStringifySearch } from '@tanstack/react-router'

// The router reads each value as JSON, which would turn `1e5`, ` 123456` or `"123456"` into a pairing code, and it would
// Write one back in quotes. `code` stays the text of the URL, for the route to check
export function parseSearch(searchText: string): Record<string, unknown> {
  const search: Record<string, unknown> = { ...defaultParseSearch(searchText) }
  const codes = new URLSearchParams(searchText).getAll('code')

  delete search.code

  return codes.length === 1 ? { ...search, code: codes[0] } : search
}

export function stringifySearch({ code, ...search }: Record<string, unknown>): string {
  const rest = defaultStringifySearch(search)

  if (typeof code !== 'string') {
    return rest
  }

  return `${rest ? `${rest}&` : '?'}code=${encodeURIComponent(code)}`
}
