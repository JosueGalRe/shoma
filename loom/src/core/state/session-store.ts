import { isRecord } from '@/lib/type-guards'

import {
  createPersistedStore,
  hasLocalStorage,
  hasSessionStorage,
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

interface SessionStoreHook {
  (): Readonly<SessionStore>
  readonly state: Readonly<SessionStore>
  getState: () => SessionStore
  subscribe: (listener: (state: SessionStore, previousState: SessionStore) => void) => () => void
}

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
  (set) => {
    return {
      connectionCode: '',
      deviceId: createDeviceId(),
      setConnectionCode(connectionCode) {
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

if (hasLocalStorage()) {
  const { connectionCode, deviceId } = useConnectionSessionStore.getState()

  // Persist initial deviceId / migrated legacy values immediately on load.
  try {
    globalThis.localStorage.setItem('shoma:connection', JSON.stringify({ state: { connectionCode, deviceId }, version: 1 }))
  } catch {
    // Ignore storage errors
  }
}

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

if (hasSessionStorage()) {
  const { returnUrl, sessionCode } = useRuntimeSessionStore.getState()

  try {
    globalThis.sessionStorage.setItem('shoma:session', JSON.stringify({ state: { returnUrl, sessionCode }, version: 1 }))
  } catch {
    // Ignore storage errors
  }
}

function createSessionStoreState(): SessionStore {
  return {
    ...useConnectionSessionStore.getState(),
    ...useRuntimeSessionStore.getState(),
  }
}

function areSessionStoreStatesEqual(left: SessionStore, right: SessionStore): boolean {
  return (
    left.connectionCode === right.connectionCode &&
    left.deviceId === right.deviceId &&
    left.returnUrl === right.returnUrl &&
    left.sessionCode === right.sessionCode &&
    left.logout === right.logout &&
    left.setConnectionCode === right.setConnectionCode &&
    left.setDeviceId === right.setDeviceId &&
    left.setReturnUrl === right.setReturnUrl &&
    left.setSessionCode === right.setSessionCode
  )
}

// So the next start doesn't resume `code`; the session that another tab may have connected since stays
export function forgetConnectionCode(code: string): void {
  rereadPersistedStore(useConnectionSessionStore)

  if (useConnectionSessionStore.getState().connectionCode === code) {
    useConnectionSessionStore.setState({ connectionCode: '' })
  }
}

let cachedSessionStoreState = createSessionStoreState()
const sessionStoreListeners = new Set<SessionStoreListener>()

function refreshSessionStoreState(): { nextState: SessionStore; previousState: SessionStore } | null {
  const previousState = cachedSessionStoreState
  const nextState = createSessionStoreState()

  if (areSessionStoreStatesEqual(previousState, nextState)) {
    return null
  }

  cachedSessionStoreState = nextState

  return { nextState, previousState }
}

function getSessionStoreState(): SessionStore {
  return cachedSessionStoreState
}

function emitSessionStoreChange() {
  const change = refreshSessionStoreState()

  if (!change) {
    return
  }

  for (const listener of sessionStoreListeners) {
    listener(change.nextState, change.previousState)
  }
}

useConnectionSessionStore.subscribe(emitSessionStoreChange)
useRuntimeSessionStore.subscribe(emitSessionStoreChange)

function subscribeSessionStore(listener: SessionStoreListener): () => void {
  sessionStoreListeners.add(listener)

  return () => {
    sessionStoreListeners.delete(listener)
  }
}

const reactiveSessionState: Readonly<SessionStore> = {
  get connectionCode() {
    return useConnectionSessionStore.state.connectionCode
  },
  get deviceId() {
    return useConnectionSessionStore.state.deviceId
  },
  logout() {
    useRuntimeSessionStore.getState().logout()
  },
  get returnUrl() {
    return useRuntimeSessionStore.state.returnUrl
  },
  get sessionCode() {
    return useRuntimeSessionStore.state.sessionCode
  },
  setConnectionCode(connectionCode) {
    useConnectionSessionStore.getState().setConnectionCode(connectionCode)
  },
  setDeviceId(deviceId) {
    useConnectionSessionStore.getState().setDeviceId(deviceId)
  },
  setReturnUrl(returnUrl) {
    useRuntimeSessionStore.getState().setReturnUrl(returnUrl)
  },
  setSessionCode(sessionCode) {
    useRuntimeSessionStore.getState().setSessionCode(sessionCode)
  },
}

export const useSessionStore: SessionStoreHook = Object.assign(
  () => {
    return reactiveSessionState
  },
  {
    getState: getSessionStoreState,
    state: reactiveSessionState,
    subscribe: subscribeSessionStore,
  },
)
