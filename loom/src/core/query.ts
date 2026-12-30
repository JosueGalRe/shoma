import { type Accessor, createEffect, createMemo, createSignal, onCleanup, repeat, runWithOwner, untrack } from 'solid-js'

import {
  type DefaultError,
  MutationObserver,
  type MutationObserverOptions,
  type MutationObserverResult,
  notifyManager,
  type QueryClient,
  type QueryKey,
  QueryObserver,
  type QueryObserverOptions,
  type QueryObserverResult,
  useQueryClient,
} from '@tanstack/solid-query'

// Flush QueryObserver notifications synchronously once a batch completes so query state never lags a frame
// Behind synchronous QueryCache listeners or Solid stores (while tests can still wrap notifyManager to batch).
notifyManager.setScheduler((callback) => {
  callback()
})

interface SignalEntry {
  read: () => unknown
  write: (next: () => unknown) => void
}

function createReactiveResultProxy<T extends object>(
  initial: T,
  overrides?: Partial<Record<PropertyKey, unknown>>,
): { proxy: T; update: (next: T) => void } {
  let latest = initial
  const signals = new Map<PropertyKey, SignalEntry>()

  function update(next: T): void {
    const previous = latest

    latest = next

    for (const [key, entry] of signals) {
      const nextValue = Reflect.get(next, key)

      if (!Object.is(Reflect.get(previous, key), nextValue)) {
        entry.write(() => {
          return nextValue
        })
      }
    }
  }

  const proxy = new Proxy(initial, {
    get(_target, property, receiver) {
      if (overrides && Object.hasOwn(overrides, property)) {
        return Reflect.get(overrides, property)
      }

      const currentValue = Reflect.get(latest, property, receiver)

      // Never pass functions to createSignal: Solid 2 interprets function arguments as writable derived computations.
      if (typeof currentValue === 'function') {
        return currentValue
      }

      let entry = signals.get(property)

      if (!entry) {
        const [read, write] = runWithOwner(null, () => {
          return createSignal<unknown>(currentValue, { equals: Object.is, ownedWrite: true })
        })

        entry = {
          read,
          write(next) {
            write(next)
          },
        }

        signals.set(property, entry)
      }

      return entry.read()
    },
    getOwnPropertyDescriptor(_target, property) {
      if (overrides && Object.hasOwn(overrides, property)) {
        return Reflect.getOwnPropertyDescriptor(overrides, property)
      }

      return Reflect.getOwnPropertyDescriptor(latest, property)
    },
    has(_target, property) {
      return (overrides !== undefined && Object.hasOwn(overrides, property)) || property in latest
    },
    ownKeys() {
      return Reflect.ownKeys(latest)
    },
  })

  return { proxy, update }
}

export type NonSuspendingMutationResult<TData = unknown, TError = DefaultError, TVariables = void, TContext = unknown> = Omit<
  MutationObserverResult<TData, TError, TVariables, TContext>,
  'mutate'
> & {
  mutate: (variables: TVariables) => Promise<TData>
}

// Non-suspending Solid 2 adapter over TanStack Query's QueryObserver.
// Unlike @tanstack/solid-query v6's async-projection useQuery, background refetches and `enabled: false`
// Never throw NotReadyError or engage Solid 2's global Transition hold (which freezes unrelated UI updates
// During reconnect refetches), and `.data` preserves immutable cache snapshots from query-core.
export function useQuery<
  TQueryFnData = unknown,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  options: Accessor<QueryObserverOptions<TQueryFnData, TError, TData, TQueryFnData, TQueryKey>>,
  queryClient?: () => QueryClient,
): QueryObserverResult<TData, TError> {
  const client = queryClient ? queryClient() : useQueryClient()
  const defaultedOptions = createMemo(() => {
    const resolved = client.defaultQueryOptions(options())

    Reflect.set(resolved, '_optimisticResults', 'optimistic')

    return resolved
  })

  const initialOptions = untrack(() => {
    return defaultedOptions()
  })
  const observer = new QueryObserver<TQueryFnData, TError, TData, TQueryFnData, TQueryKey>(client, initialOptions)
  const initialResult = observer.getOptimisticResult(initialOptions)
  const { proxy, update } = createReactiveResultProxy<QueryObserverResult<TData, TError>>(initialResult)

  let appliedOptions = initialOptions

  // Subscribe outside the component's owned scope so synchronous fetch notifications on sibling
  // Observers during mount never trip Solid 2's owned-scope write guard.
  const unsubscribe = runWithOwner(null, () => {
    return observer.subscribe(
      notifyManager.batchCalls(() => {
        update(observer.getCurrentResult())
      }),
    )
  })

  // QueryClient.removeQueries() deletes the cache entry without notifying observers while offline/disabled.
  // Re-bind the observer immediately so removed LCU queries clear stale data synchronously.
  const unsubscribeCache = client.getQueryCache().subscribe((event) => {
    if (event.type === 'removed' && event.query.queryHash === appliedOptions.queryHash) {
      observer.setOptions(appliedOptions)
      update(observer.getOptimisticResult(appliedOptions))
    }
  })

  onCleanup(() => {
    unsubscribe()
    unsubscribeCache()
  })

  createEffect(defaultedOptions, (nextOptions) => {
    if (Object.is(nextOptions, appliedOptions)) {
      return
    }

    appliedOptions = nextOptions
    observer.setOptions(nextOptions)
    update(observer.getOptimisticResult(nextOptions))
  })

  return proxy
}

export function useQueries<
  TQueryFnData = unknown,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  options: Accessor<{
    queries: readonly QueryObserverOptions<TQueryFnData, TError, TData, TQueryFnData, TQueryKey>[]
  }>,
  queryClient?: () => QueryClient,
): readonly QueryObserverResult<TData, TError>[] {
  const count = createMemo(() => {
    return options().queries.length
  })
  const list = repeat(count, (index) => {
    let last: QueryObserverOptions<TQueryFnData, TError, TData, TQueryFnData, TQueryKey> | undefined

    return useQuery(() => {
      const next = options().queries[index]

      if (next !== undefined) {
        last = next
      }

      if (!last) {
        throw new Error('Missing query options at index.')
      }

      return last
    }, queryClient)
  })
  const target: QueryObserverResult<TData, TError>[] = []

  return new Proxy(target, {
    get(_target, property, receiver) {
      return Reflect.get(list(), property, receiver)
    },
    getOwnPropertyDescriptor(_target, property) {
      const descriptor = Reflect.getOwnPropertyDescriptor(list(), property)

      return descriptor ? { ...descriptor, configurable: true } : undefined
    },
    has(_target, property) {
      return property in list()
    },
    ownKeys() {
      return Reflect.ownKeys(list())
    },
  })
}

// Non-suspending Solid 2 adapter over TanStack Query's MutationObserver.
// Unlike @tanstack/solid-query v6's action()-backed useMutation, in-flight mutations never hold
// Unrelated modal/tab/disconnect UI updates inside Solid 2's global transition.
export function useMutation<TData = unknown, TError = DefaultError, TVariables = void, TContext = unknown>(
  options: Accessor<MutationObserverOptions<TData, TError, TVariables, TContext>>,
  queryClient?: () => QueryClient,
): NonSuspendingMutationResult<TData, TError, TVariables, TContext> {
  const client = queryClient ? queryClient() : useQueryClient()
  const currentOptions = createMemo(() => {
    return options()
  })
  const initialOptions = untrack(() => {
    return currentOptions()
  })
  const observer = new MutationObserver<TData, TError, TVariables, TContext>(client, initialOptions)
  const initialResult = observer.getCurrentResult()

  function mutate(variables: TVariables): Promise<TData> {
    const promise = observer.mutate(variables)

    // Keep ignored callers from surfacing unhandled rejections while preserving caller await/catch behavior
    promise.catch(() => {})

    return promise
  }

  const proxyTarget: NonSuspendingMutationResult<TData, TError, TVariables, TContext> = {
    ...initialResult,
    mutate,
  }
  const { proxy, update } = createReactiveResultProxy<NonSuspendingMutationResult<TData, TError, TVariables, TContext>>(
    proxyTarget,
    { mutate },
  )

  const unsubscribe = runWithOwner(null, () => {
    return observer.subscribe(
      notifyManager.batchCalls(() => {
        update({ ...observer.getCurrentResult(), mutate })
      }),
    )
  })

  onCleanup(() => {
    unsubscribe()
  })

  let appliedOptions = initialOptions

  createEffect(currentOptions, (nextOptions) => {
    if (Object.is(nextOptions, appliedOptions)) {
      return
    }

    appliedOptions = nextOptions
    observer.setOptions(nextOptions)
  })

  return proxy
}
