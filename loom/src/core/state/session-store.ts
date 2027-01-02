import { isRecord } from '@/lib/type-guards'

import {
  createPersistedStore,
  readLegacyLocalStorageValue,
  readLegacySessionStorageValue,
  rereadPersistedStore,
} from './create-persisted-store'

const LEGACY_DEVICE_ID_KEY = 'deviceID'
const LEGACY_CONNECTION_CODE_KEY = 'conduitID'
const LEGACY_SESSION_CODE_KEY = 'mimicSessionCode'
const LEGACY_RETURN_URL_KEY = 'mimicReturnUrl'

export interface SessionStoreState {
  deviceId: string
  connectionCode: string
  sessionCode: string
  returnUrl: string
}

export interface SessionStoreActions {
  setDeviceId: (deviceId: string) => void
  setConnectionCode: (connectionCode: string) => void
  setSessionCode: (sessionCode: string) => void
  setReturnUrl: (returnUrl: string) => void
  logout: () => void
}

export type SessionStore = SessionStoreState & SessionStoreActions

type ConnectionSessionStore = Pick<SessionStoreState, 'connectionCode' | 'deviceId'> &
  Pick<SessionStoreActions, 'setConnectionCode' | 'setDeviceId'>

type RuntimeSessionStore = Pick<SessionStoreState, 'returnUrl' | 'sessionCode'> &
  Pick<SessionStoreActions, 'logout' | 'setReturnUrl' | 'setSessionCode'>

type SessionStoreListener = (state: SessionStore, previousState: SessionStore) => void

function createDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    const value = character === 'x' ? random : (random & 0x3) | 0x8

    return value.toString(16)
  })
}

function migrateConnectionSessionStore(persistedState: unknown): Pick<ConnectionSessionStore, 'connectionCode' | 'deviceId'> {
  const state = isRecord(persistedState) ? persistedState : undefined

  return {
    connectionCode:
      typeof state?.connectionCode === 'string'
        ? state.connectionCode
        : (readLegacyLocalStorageValue(LEGACY_CONNECTION_CODE_KEY) ?? ''),
    deviceId:
      typeof state?.deviceId === 'string'
        ? state.deviceId
        : (readLegacyLocalStorageValue(LEGACY_DEVICE_ID_KEY) ?? createDeviceId()),
  }
}

function migrateRuntimeSessionStore(persistedState: unknown): Pick<RuntimeSessionStore, 'returnUrl' | 'sessionCode'> {
  const state = isRecord(persistedState) ? persistedState : undefined

  return {
    returnUrl:
      typeof state?.returnUrl === 'string' ? state.returnUrl : (readLegacySessionStorageValue(LEGACY_RETURN_URL_KEY) ?? ''),
    sessionCode:
      typeof state?.sessionCode === 'string'
        ? state.sessionCode
        : (readLegacySessionStorageValue(LEGACY_SESSION_CODE_KEY) ?? ''),
  }
}

const useConnectionSessionStore = createPersistedStore<ConnectionSessionStore>(
  (set, get) => {
    return {
      connectionCode: '',
      deviceId: createDeviceId(),
      setConnectionCode(connectionCode) {
        // Another tab may have paired a different desktop since this one loaded.
        if (connectionCode === get().connectionCode) {
          useConnectionSessionStore.persist.save()

          return
        }

        set({ connectionCode })
      },
      setDeviceId(deviceId) {
        set({ deviceId })
      },
    }
  },
  {
    migrate: migrateConnectionSessionStore,
    name: 'shoma:connection',
    partialize: ({ connectionCode, deviceId }) => {
      return { connectionCode, deviceId }
    },
    storage: 'localStorage',
    version: 1,
  },
)

// Persist initial deviceId / migrated legacy values immediately on load.
useConnectionSessionStore.persist.save()

const useRuntimeSessionStore = createPersistedStore<RuntimeSessionStore>(
  (set) => {
    return {
      logout() {
        set({ returnUrl: '', sessionCode: '' })
        useConnectionSessionStore.setState({ connectionCode: '' })
      },
      returnUrl: '',
      sessionCode: '',
      setReturnUrl(returnUrl) {
        set({ returnUrl })
      },
      setSessionCode(sessionCode) {
        set({ sessionCode })
      },
    }
  },
  {
    migrate: migrateRuntimeSessionStore,
    name: 'shoma:session',
    partialize: ({ returnUrl, sessionCode }) => {
      return { returnUrl, sessionCode }
    },
    storage: 'sessionStorage',
    version: 1,
  },
)

useRuntimeSessionStore.persist.save()

function readSessionStoreState(): SessionStore {
  return {
    ...useConnectionSessionStore.getState(),
    ...useRuntimeSessionStore.getState(),
  }
}

// So the next start doesn't resume `code`; the session that another tab may have connected since stays
export function forgetConnectionCode(code: string): void {
  rereadPersistedStore(useConnectionSessionStore)

  if (useConnectionSessionStore.getState().connectionCode === code) {
    useConnectionSessionStore.setState({ connectionCode: '' })
  }
}

let currentSessionStoreState = readSessionStoreState()
const sessionStoreListeners = new Set<SessionStoreListener>()

function emitSessionStoreChange(): void {
  const previousState = currentSessionStoreState
  const nextState = readSessionStoreState()

  currentSessionStoreState = nextState

  for (const listener of sessionStoreListeners) {
    listener(nextState, previousState)
  }
}

useConnectionSessionStore.subscribe(emitSessionStoreChange)
useRuntimeSessionStore.subscribe(emitSessionStoreChange)

export const useSessionStore = {
  getState(): SessionStore {
    return currentSessionStoreState
  },
  subscribe(listener: SessionStoreListener): () => void {
    sessionStoreListeners.add(listener)

    return () => {
      sessionStoreListeners.delete(listener)
    }
  },
}
