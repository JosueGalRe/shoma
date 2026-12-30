import type { Accessor } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { useQueryClient } from '@tanstack/solid-query'

import { conversationMessagesDescriptor, conversationsDescriptor } from '@/core/lcu/queries'
import { useMutation } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'

interface SendChatMessageVariables {
  // The puuid of who wrote it
  account: string
  body: string
  conversationId: string
  // A friend's first message: the client opens the 1:1 conversation (its id is the friend's pid) before writing to it
  isNew?: boolean
}

export function useSendChatMessage(mutationKey?: Accessor<readonly unknown[] | undefined> | readonly unknown[]) {
  const queryClient = useQueryClient()
  const transport = useSharedLCUTransport()

  return useMutation(() => {
    return {
      mutationFn: async ({ account, body, conversationId, isNew = false }: SendChatMessageVariables) => {
        const activeTransport = transport()

        if (!activeTransport) {
          throw new Error('No transport')
        }

        if (isNew) {
          const opened = await activeTransport.request(LcuPaths.social.conversations, LcuHttpMethod.POST, {
            id: conversationId,
            type: 'chat',
          })

          if (opened.status < 200 || opened.status >= 300) {
            throw new Error(`LCU open conversation failed (${opened.status})`)
          }
        }

        // Opening the conversation took a while, and another account may be there now
        if (useAccountStore.getState().puuid !== account) {
          throw new Error('The account changed')
        }

        const path = LcuPaths.social.conversationMessages(conversationId)
        const result = await activeTransport.request(path, LcuHttpMethod.POST, { body, type: 'chat' })

        if (result.status < 200 || result.status >= 300) {
          throw new Error(`LCU send failed (${result.status})`)
        }

        return result
      },
      mutationKey: typeof mutationKey === 'function' ? mutationKey() : mutationKey,
      // Offline it fails now, instead of leaving later from whichever account is back
      networkMode: 'always',
      onSuccess: async (_, variables) => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: [...conversationMessagesDescriptor(variables.conversationId).queryKey] }),
          queryClient.invalidateQueries({ queryKey: conversationsDescriptor.queryKey }),
        ])
      },
    }
  })
}
