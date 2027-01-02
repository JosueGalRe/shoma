import { untrack } from 'solid-js'

import { RelayErrorCode } from '@shoma/protocol-contract'

import { isDebugEnabled } from './debug'
import { issuePaths, issues, parserNames } from './lcu/parsers/diagnostics'
import { logPath } from './relay/lcu-log-utils'

type Scope = 'lcu' | 'parser' | 'pwa' | 'relay' | 'ui'
type Level = 'debug' | 'error' | 'info' | 'warn'
type Context = () => Record<string, unknown>

const events: Record<Scope, readonly string[]> = {
  lcu: [
    'request',
    'Request while disconnected',
    'timeout',
    'Request send failed',
    'response',
    'Response for unknown request',
    'Malformed response',
    'mutation',
    'Mutation without transport',
    'Mutation cancelled',
    'update',
    'Simulator has no handler for LCU request',
  ],
  parser: ['Validation failed'],
  pwa: [
    'Could not activate the waiting service worker',
    'Could not preload an app screen',
    'Service worker update check failed',
  ],
  relay: [
    'connected',
    'Heartbeat failed',
    'Connection closed',
    'Connection timeout',
    'Reconnect',
    'Socket open',
    'Socket error',
    'Frame processing failed',
    'Relay error',
    'Pairing denied',
    'CLIENT_CLOSED',
    'Simulator relay frame failed',
  ],
  ui: [
    'Failed to share lobby invite link',
    'Simulator captures missing: run pnpm run sim:capture. Game data answers 404 until then',
  ],
}

const labels = new Map<string, readonly string[]>([
  ['code', Object.values(RelayErrorCode)],
  ['issue', issues],
  ['issuePath', issuePaths],
  ['method', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']],
  ['parser', parserNames],
  ['phase', ['None', 'Lobby', 'Matchmaking', 'ReadyCheck', 'ChampSelect', 'GameStart', 'InProgress', 'EndOfGame']],
])
const counters = new Set(['attempt', 'count', 'delayMs', 'issueCount', 'keyCount', 'timeoutMs'])

// Both sinks get the same immutable line. Never stringify the caller's object, including nested values or toJSON.
function metadata(context: Context): string {
  const fields: string[] = []

  for (const [key, value] of Object.entries(context())) {
    if (key === 'path' && typeof value === 'string') {
      fields.push(`path=${logPath(value)}`)
    } else if (typeof value === 'string' && labels.get(key)?.includes(value)) {
      fields.push(`${key}=${value}`)
    } else if (typeof value === 'boolean' && (key === 'ok' || key === 'wasClean')) {
      fields.push(`${key}=${value}`)
    } else if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
      if (
        (key === 'status' && value < 600) ||
        (key === 'closeCode' && value < 5000) ||
        (counters.has(key) && value < 100_000)
      ) {
        fields.push(`${key}=${value}`)
      }
    }
  }

  return fields.join(' ')
}

const capacity = 200
const lines: string[] = []
let next = 0

export function clearLogs(): void {
  lines.length = 0
  next = 0
}

export function formatLogs(): string {
  return [...lines.slice(next), ...lines.slice(0, next)].join('\n')
}

export function createLogger(scope: Scope) {
  function writer(level: Level) {
    return (event: string, context?: Context): void => {
      if (!isDebugEnabled() || !Object.hasOwn(events, scope) || !events[scope].includes(event)) {
        return
      }

      let details = ''

      if (context) {
        try {
          details = untrack(() => {
            return metadata(context)
          })
        } catch {
          // A failed diagnostic must neither interrupt the operation nor expose the thrown value.
          details = 'metadata unavailable'
        }
      }

      const line = `${new Date().toISOString()} [Shoma] [${scope}] ${level} ${event}${details ? ` ${details}` : ''}`

      lines[next] = line
      next = (next + 1) % capacity
      console[level](line)
    }
  }

  return { debug: writer('debug'), enabled: isDebugEnabled, error: writer('error'), info: writer('info'), warn: writer('warn') }
}
