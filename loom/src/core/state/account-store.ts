import { create } from 'zustand'

interface AccountStore {
  // Whose League client it is, only while it's sure: none while the connection is lost or nobody is signed in
  puuid: string | undefined
}

// Kept by useLcuCacheClear, which also drops what was the last account's
export const useAccountStore = create<AccountStore>()(() => {
  return { puuid: undefined }
})
