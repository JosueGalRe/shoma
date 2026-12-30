import { createRoot } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { afterEach, describe, expect, test, vi } from 'vitest'

interface SendChatMessageVariables {
  account: string
  body: string
  conversationId: string
  isNew?: boolean
}

interface SendChatMessageResult {
  status: number
}

interface MutationOptions {
  mutationFn: (variables: SendChatMessageVariables) => Promise<SendChatMessageResult>
  onError?: (error: unknown, variables: SendChatMessageVariables, context: undefined) => void
  onSuccess?: (data: SendChatMessageResult, variables: SendChatMessageVariables, context: undefined) => Promise<void> | void
}

interface LcuTransport {
  request: (path: string, method: string, body: unknown) => Promise<SendChatMessageResult>
}

let invalidateQueriesMock = vi.fn(async (_options: { queryKey: readonly unknown[] }) => {
  return undefined
})
let requestMock = vi.fn(async (): Promise<SendChatMessageResult> => {
  return { status: 200 }
})
let transport: LcuTransport | null = { request: requestMock }
let disposeRoot: (() => void) | null = null

const useMutationMock = vi.fn((getOptions: () => MutationOptions) => {
  return {
    mutate: async (variables: SendChatMessageVariables) => {
      const options = getOptions()

      try {
        const result = await options.mutationFn(variables)

        await options.onSuccess?.(result, variables, undefined)

        return result
      } catch (error) {
        options.onError?.(error, variables, undefined)
        throw error
      }
    },
  }
})

const queryOptionsMock = vi.fn((options: unknown) => {
  return options
})
const useQueryMock = vi.fn(() => {
  return {
    data: undefined,
  }
})

const useQueryClientMock = vi.fn(() => {
  return {
    invalidateQueries: invalidateQueriesMock,
  }
})

const useSharedLCUTransportMock = vi.fn(() => {
  return () => {
    return transport
  }
})

function renderHookResult() {
  let result: ReturnType<typeof useSendChatMessage> | undefined

  disposeRoot = createRoot((dispose) => {
    result = useSendChatMessage()

    return dispose
  })

  if (!result) {
    throw new Error('Hook did not render')
  }

  return result
}

function cleanupHarness() {
  disposeRoot?.()
  disposeRoot = null
}

vi.mock('@tanstack/solid-query', () => {
  return {
    queryOptions: queryOptionsMock,
    useQueryClient: useQueryClientMock,
  }
})

vi.mock('@/core/query', () => {
  return {
    useMutation: useMutationMock,
    useQuery: useQueryMock,
  }
})

vi.mock('../../../src/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: useSharedLCUTransportMock,
  }
})

const { useAccountStore } = await import('../../../src/core/state/account-store')
const { useSendChatMessage } = await import('../../../src/features/social/hooks/use-send-chat-message')

function resetHarness() {
  useAccountStore.setState({ puuid: 'me' })

  invalidateQueriesMock = vi.fn(async (_options: { queryKey: readonly unknown[] }) => {
    return undefined
  })

  requestMock = vi.fn(async (): Promise<SendChatMessageResult> => {
    return { status: 200 }
  })

  transport = { request: requestMock }
}

describe('useSendChatMessage', () => {
  afterEach(() => {
    cleanupHarness()
  })

  test('sends the message and refreshes the conversation on success', async () => {
    resetHarness()

    const mutation = renderHookResult()
    const variables = { account: 'me', body: 'hello world', conversationId: 'conv-1' }

    await expect(mutation.mutate(variables)).resolves.toEqual({ status: 200 })

    expect(requestMock).toHaveBeenCalledWith(LcuPaths.social.conversationMessages('conv-1'), LcuHttpMethod.POST, {
      body: 'hello world',
      type: 'chat',
    })

    expect(invalidateQueriesMock).toHaveBeenCalledWith({
      queryKey: ['lcu', 'chat', 'conversations', 'conv-1', 'messages'],
    })
  })

  test('surfaces a non-2xx transport response as an error', async () => {
    resetHarness()

    requestMock = vi.fn(async (): Promise<SendChatMessageResult> => {
      return { status: 500 }
    })

    transport = { request: requestMock }

    const mutation = renderHookResult()

    await expect(mutation.mutate({ account: 'me', body: 'oops', conversationId: 'conv-2' })).rejects.toThrow(
      'LCU send failed (500)',
    )
  })

  test("opens a friend's conversation before their first message", async () => {
    resetHarness()

    const mutation = renderHookResult()

    await mutation.mutate({ account: 'me', body: 'una?', conversationId: 'friend@la1', isNew: true })

    expect(requestMock.mock.calls).toEqual([
      [LcuPaths.social.conversations, LcuHttpMethod.POST, { id: 'friend@la1', type: 'chat' }],
      [LcuPaths.social.conversationMessages('friend@la1'), LcuHttpMethod.POST, { body: 'una?', type: 'chat' }],
    ])
  })

  test('fails fast when no transport is available', async () => {
    resetHarness()
    transport = null

    const mutation = renderHookResult()

    await expect(mutation.mutate({ account: 'me', body: 'missing transport', conversationId: 'conv-3' })).rejects.toThrow(
      'No transport',
    )
  })
})
