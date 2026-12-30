// Solid Query 6's `query.data` suspends while pending/disabled and throws on initial error;
// Guarding with `isSuccess || isRefetchError` keeps reads non-suspending while preserving stale data on refetch error.
export function readQueryData<T>(query: { data: T; isRefetchError: boolean; isSuccess: boolean }): T | undefined {
  return query.isSuccess || query.isRefetchError ? query.data : undefined
}
