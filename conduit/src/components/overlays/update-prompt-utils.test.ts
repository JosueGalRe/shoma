import { describe, expect, spyOn, test } from 'bun:test'

import { formatUpdateDate, installUpdate } from './update-prompt-utils'

describe('formatUpdateDate', () => {
  test('returns null for missing or invalid dates', () => {
    expect(formatUpdateDate(undefined)).toBeNull()
    expect(formatUpdateDate('not-a-date')).toBeNull()
  })

  test('formats a valid ISO date', () => {
    const result = formatUpdateDate('2026-07-31T12:00:00Z')

    expect(result).not.toBeNull()
    expect(result).toContain('2026')
  })
})

/** Each step is noted, and fails with the error it has in `fails`. `allowed` answers each time it's asked. */
const run = async (allowed: (boolean | Error)[], fails: Record<string, Error> = {}, isPublished = true) => {
  const steps: string[] = []

  const step = (name: string) => {
    return () => {
      steps.push(name)

      return fails[name] ? Promise.reject(fails[name]) : Promise.resolve()
    }
  }

  const update = {
    close: step('close'),
    download: (onEvent: (event: string) => void) => {
      onEvent('progress')

      return step('download')()
    },
    install: step('install'),
  }

  const ended = await installUpdate<string>({
    canInstall: () => {
      const answer = allowed.shift()

      steps.push('ask')

      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer ?? false)
    },
    check: async () => {
      await step('check')()

      return isPublished ? update : null
    },
    onEvent: (event) => {
      steps.push(event)
    },
    relaunch: step('relaunch'),
  }).catch((error: unknown) => {
    return error
  })

  return { ended, steps }
}

describe('installUpdate', () => {
  const downloaded = ['ask', 'check', 'progress', 'download']
  const failure = new Error('synthetic')

  test('asks again after the download, and restarts once installed', async () => {
    expect(await run([true, true])).toEqual({ ended: null, steps: [...downloaded, 'ask', 'install', 'close', 'relaunch'] })
  })

  test('downloads nothing out of the app or without an update', async () => {
    expect(await run([false])).toEqual({ ended: 'update.notInstalled', steps: ['ask'] })
    expect(await run([failure])).toEqual({ ended: failure, steps: ['ask'] })
    expect(await run([true], {}, false)).toEqual({ ended: 'update.notFound', steps: ['ask', 'check'] })
  })

  test('installs nothing if the app was moved while it downloaded, or nobody can tell', async () => {
    const steps = [...downloaded, 'ask', 'close']

    expect(await run([true, false])).toEqual({ ended: 'update.notInstalled', steps })
    expect(await run([true, failure])).toEqual({ ended: failure, steps })
  })

  test('releases the update after a failure', async () => {
    expect(await run([true, true], { download: failure })).toEqual({ ended: failure, steps: [...downloaded, 'close'] })

    expect(await run([true, true], { install: failure })).toEqual({
      ended: failure,
      steps: [...downloaded, 'ask', 'install', 'close'],
    })
  })

  test('failing to release it hides no error and stops no restart', async () => {
    const logged = spyOn(console, 'error').mockImplementation(() => {})
    const close = new Error('synthetic: close')

    try {
      const moved = await run([true, false], { close })
      const failed = await run([true, true], { close, install: failure })
      const installed = await run([true, true], { close })

      expect(moved.ended).toBe('update.notInstalled')
      expect(failed.ended).toBe(failure)
      expect(installed.ended).toBeNull()
      expect(installed.steps.at(-1)).toBe('relaunch')
      expect(logged).toHaveBeenCalledTimes(3)
    } finally {
      logged.mockRestore()
    }
  })
})
