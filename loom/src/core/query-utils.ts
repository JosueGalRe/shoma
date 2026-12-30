export interface ReadableQuery<TData> {
  readonly data: TData | undefined
  readonly isRefetchError: boolean
  readonly isSuccess: boolean
}

// In @tanstack/solid-query v6, reading `.data` while a query is pending (including `enabled: false`) suspends via
// Solid 2's NotReadyError, and reading it on an initial error throws. Guarding with `isSuccess || isRefetchError`
// Returns `undefined` safely while loading or errored while keeping stale data visible on refetch errors.
export function readQueryData<TData>(query: ReadableQuery<TData>): TData | undefined {
  return query.isSuccess || query.isRefetchError ? query.data : undefined
}
