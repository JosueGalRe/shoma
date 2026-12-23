import { expect, spyOn, test } from 'bun:test'

import { followDevices } from './settings-panel-utils'

import type { DeviceEntry } from '../../app-types'

const entries = (identities: string[]): DeviceEntry[] => {
  return identities.map((identity) => {
    return { browser: 'Safari', device: 'iPhone', identity, last_connected: 1 }
  })
}

const settle = () => {
  return Bun.sleep(0)
}

const follow = (canListen = true) => {
  const reads: PromiseWithResolvers<DeviceEntry[]>[] = []
  const handlers = new Set<() => void>()
  const seen: string[] = []

  const following = followDevices(
    {
      list: () => {
        const read = Promise.withResolvers<DeviceEntry[]>()

        reads.push(read)

        return read.promise
      },
      listen: (_event, handler) => {
        if (!canListen) {
          return Promise.reject(new Error('no events'))
        }

        handlers.add(handler)

        return Promise.resolve(() => {
          handlers.delete(handler)
        })
      },
    },
    (devices) => {
      seen.push(
        devices
          .map(({ identity }) => {
            return identity
          })
          .join(''),
      )
    },
  )

  const approve = () => {
    for (const handler of handlers) {
      handler()
    }
  }

  const answer = async (read: number, identities: string[]) => {
    reads[read]?.resolve(entries(identities))
    await settle()
  }

  return { answer, approve, following, handlers, reads, seen }
}

test('an open list takes in the devices approved meanwhile', async () => {
  const { answer, approve, following, handlers, reads, seen } = follow()

  await settle()
  await answer(1, ['a'])
  approve()
  await answer(2, ['a', 'b'])
  expect(seen).toEqual(['a', 'ab'])

  approve()
  following.stop()
  await answer(3, [])
  expect(handlers.size).toBe(0)
  expect(seen).toHaveLength(2)
  expect(reads).toHaveLength(4)
})

test('an answer from before the approval does not undo it', async () => {
  const { answer, approve, seen } = follow()

  await settle()
  approve()
  await answer(2, ['a'])
  await answer(0, [])
  await answer(1, [])
  expect(seen).toEqual(['a'])
})

test('an answer from before a revocation does not bring the device back, nor is the new one lost', async () => {
  const { answer, approve, following, seen } = follow()

  await settle()
  await answer(1, ['a'])
  approve()
  following.revoked('a')
  await answer(2, ['a', 'b'])
  expect(seen).toEqual(['a', ''])

  await answer(3, ['b'])
  expect(seen.at(-1)).toBe('b')
})

test('a revoked device stays out when the list cannot be read again', async () => {
  const logged = spyOn(console, 'error').mockImplementation(() => {})
  const { answer, following, reads, seen } = follow()

  await settle()
  await answer(1, ['a', 'b'])
  following.revoked('a')
  reads[2]?.reject(new Error('no list'))
  await settle()
  expect(seen).toEqual(['ab', 'b'])
  expect(logged).toHaveBeenCalledTimes(1)
  logged.mockRestore()
})

test('the list loads even when nothing can be followed', async () => {
  const logged = spyOn(console, 'error').mockImplementation(() => {})
  const { answer, following, seen } = follow(false)

  await settle()
  await answer(0, ['a'])
  expect(seen).toEqual(['a'])

  following.stop()
  await settle()
  expect(logged).toHaveBeenCalledTimes(1)
  logged.mockRestore()
})
