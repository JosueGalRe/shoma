import { createRoot, createSignal, flush } from 'solid-js'

import { QueryClient } from '@tanstack/solid-query'
import { afterEach, expect, it } from 'vitest'

import { useQueries, useQuery } from './query'

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const cache = client.getQueryCache()

afterEach(() => {
  client.clear()
})

it('detaches the old pending query and ignores its late resolution after a key change', async () => {
  const [key, setKey] = createSignal('first')
  const first = Promise.withResolvers<string>()
  const second = Promise.withResolvers<string>()
  const { dispose, result } = createRoot((stop) => {
    const query = useQuery(
      () => {
        return {
          queryFn: ({ queryKey }) => {
            return queryKey[0] === 'first' ? first.promise : second.promise
          },
          queryKey: [key()],
        }
      },
      () => {
        return client
      },
    )

    return { dispose: stop, result: query }
  })

  flush()
  expect(result.isPending).toBe(true)
  expect(cache.find({ queryKey: ['first'] })?.getObserversCount()).toBe(1)
  setKey('second')
  flush()

  const oldQuery = cache.find({ queryKey: ['first'] })
  const newQuery = cache.find({ queryKey: ['second'] })

  expect(oldQuery?.getObserversCount()).toBe(0)
  expect(newQuery?.getObserversCount()).toBe(1)
  first.resolve('stale')
  await oldQuery?.promise
  flush()
  expect(result.data).toBeUndefined()
  second.resolve('current')
  await newQuery?.promise
  flush()
  expect(result.data).toBe('current')

  dispose()
  expect(newQuery?.getObserversCount()).toBe(0)
  client.removeQueries()
  expect(cache.getAll()).toHaveLength(0)
})

it('enumerates a changing query list and releases observers on shrink, removal and disposal', () => {
  const [keys, setKeys] = createSignal<string[]>([])
  const { dispose, results } = createRoot((stop) => {
    const queries = useQueries(
      () => {
        return {
          queries: keys().map((key) => {
            return { enabled: false, queryKey: [key] }
          }),
        }
      },
      () => {
        return client
      },
    )

    return { dispose: stop, results: queries }
  })

  function expectKeys(indices: string[]) {
    flush()
    expect(Object.keys(results)).toEqual(indices)
    expect(Object.getOwnPropertyDescriptor(results, 'length')).toEqual(Object.getOwnPropertyDescriptor(indices, 'length'))
    expect(results).toHaveLength(indices.length)
  }

  expectKeys([])
  client.setQueryData(['first'], 'A')
  client.setQueryData(['second'], 'B')
  setKeys(['first', 'second'])
  expectKeys(['0', '1'])
  expect(results[0]?.data).toBe('A')
  expect(results[1]?.data).toBe('B')

  const first = cache.find({ queryKey: ['first'] })
  const second = cache.find({ queryKey: ['second'] })

  expect(first?.getObserversCount()).toBe(1)
  expect(second?.getObserversCount()).toBe(1)
  setKeys(['second'])
  expectKeys(['0'])
  expect(results[0]?.data).toBe('B')
  expect(first?.getObserversCount()).toBe(0)
  expect(second?.getObserversCount()).toBe(1)

  client.removeQueries({ queryKey: ['second'] })
  flush()
  expect(results[0]?.data).toBeUndefined()
  expect(second?.getObserversCount()).toBe(0)

  const replacement = cache.find({ queryKey: ['second'] })

  expect(replacement?.getObserversCount()).toBe(1)
  dispose()
  expect(replacement?.getObserversCount()).toBe(0)
  client.removeQueries()
  expect(cache.getAll()).toHaveLength(0)
})
