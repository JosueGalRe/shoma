import { useEffect, useRef } from 'react'

import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'

import {
  champSelectSessionDescriptor,
  currentSummonerDescriptor,
  gameflowPhaseDescriptor,
  gameflowSessionDescriptor,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'

import { useFollowedLcu } from './use-followed-lcu'

import type { SaveOutcome, SaveTools } from '../account-save'

type Save = (tools: SaveTools) => Promise<SaveOutcome>

// Whichever screen sent them: the account takes one at a time
const accountSavesKey = ['account-saves'] as const

export function useAccountSave(isOffered: boolean, placeId: number) {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const isSaving = useIsMutating({ mutationKey: accountSavesKey }) > 0
  const game = useFollowedLcu(gameflowSessionDescriptor, isOffered, placeId)
  const phase = useFollowedLcu(gameflowPhaseDescriptor, isOffered, placeId)
  const session = useFollowedLcu(champSelectSessionDescriptor, isOffered, placeId)
  const summoner = useFollowedLcu(currentSummonerDescriptor, isOffered, placeId)
  const screen = useRef<{ placeId: number; signal: AbortSignal } | null>(null)

  // What wasn't sent yet never is once the player leaves, even if they come back
  useEffect(() => {
    const controller = new AbortController()
    let account = useAccountStore.getState().puuid
    const stop = useAccountStore.subscribe(({ puuid }) => {
      account ??= puuid

      if (puuid && account && puuid !== account) {
        controller.abort()
      }
    })

    screen.current = { placeId, signal: controller.signal }

    return () => {
      stop()
      controller.abort()
    }
  }, [placeId])

  const { data, mutateAsync, reset } = useMutation({
    mutationFn: async (save: Save): Promise<SaveOutcome> => {
      const signal = screen.current?.placeId === placeId ? screen.current.signal : null

      return transport && game && phase && session && summoner && signal
        ? save({
            onRead: ({ queryKey }, content) => {
              // What was asked for before it is older
              void queryClient.cancelQueries({ exact: true, queryKey })
              queryClient.setQueryData(queryKey, content)
            },
            place: { game, phase, session, summoner },
            signal,
            transport,
          })
        : 'failed'
    },
    mutationKey: accountSavesKey,
    // With the phone offline it fails, instead of leaving later
    networkMode: 'always',
  })

  return {
    forgetProblem: reset,
    isSaving,
    problem: data === undefined || data === 'saved' ? null : data,
    // Two taps may come before the button is disabled. Null when it isn't sent for that
    save: async (save: Save): Promise<SaveOutcome | null> => {
      return queryClient.isMutating({ mutationKey: accountSavesKey }) > 0 ? null : mutateAsync(save)
    },
  }
}
