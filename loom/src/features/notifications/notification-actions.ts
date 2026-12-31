export const NOTIFICATION_ACTION = 'SHOMA_NOTIFICATION_ACTION'

export function isReadyCheckAction(value: unknown): value is 'ready-check-accept' | 'ready-check-decline' {
  return value === 'ready-check-accept' || value === 'ready-check-decline'
}
