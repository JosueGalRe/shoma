import { type Accessor, createEffect } from 'solid-js'

import { useIsMutating, useQueryClient } from '@tanstack/solid-query'

import {
  champSelectSessionDescriptor,
  currentSummonerDescriptor,
  gameflowPhaseDescriptor,
  gameflowSessionDescriptor,
} from '@/core/lcu/queries'
import { useMutation } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'

import { useFollowedLcu } from './use-followed-lcu'

import type { SaveOutcome, SaveTools } from '../account-save'

type Save = (tools: SaveTools) => Promise<SaveOutcome>

// Whichever screen sent them: the account takes one at a time
const accountSavesKey = ['account-saves'] as const

export function useAccountSave(isOffered: Accessor<boolean> | boolean, placeId: Accessor<number> | number) {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()

  const readPlaceId = () => {
    return typeof placeId === 'function' ? placeId() : placeId
  }

  const mutatingCount = useIsMutating(() => {
    return { mutationKey: accountSavesKey }
  })
  const game = useFollowedLcu(gameflowSessionDescriptor, isOffered, placeId)
  const phase = useFollowedLcu(gameflowPhaseDescriptor, isOffered, placeId)
  const session = useFollowedLcu(champSelectSessionDescriptor, isOffered, placeId)
  const summoner = useFollowedLcu(currentSummonerDescriptor, isOffered, placeId)
  let screen: { placeId: number; signal: AbortSignal } | null = null

  // What wasn't sent yet never is once the player leaves, even if they come back
  createEffect(readPlaceId, (currentPlaceId) => {
    const controller = new AbortController()
    let account = useAccountStore.getState().puuid
    const stop = useAccountStore.subscribe(({ puuid }) => {
      account ??= puuid

      if (puuid && account && puuid !== account) {
        controller.abort()
      }
    })

    screen = { placeId: currentPlaceId, signal: controller.signal }

    return () => {
      stop()
      controller.abort()
    }
  })

  const mutation = useMutation(() => {
    return {
      mutationFn: async (save: Save): Promise<SaveOutcome> => {
        const currentPlaceId = readPlaceId()
        const currentTransport = transport()
        const currentGame = game()
        const currentPhase = phase()
        const currentSession = session()
        const currentSummoner = summoner()
        const signal = screen?.placeId === currentPlaceId ? screen.signal : null

        return currentTransport && currentGame && currentPhase && currentSession && currentSummoner && signal
          ? save({
              onRead: ({ queryKey }, content) => {
                // What was asked for before it is older
                void queryClient.cancelQueries({ exact: true, queryKey })
                queryClient.setQueryData(queryKey, content)
              },
              place: {
                game: currentGame,
                phase: currentPhase,
                session: currentSession,
                summoner: currentSummoner,
              },
              signal,
              transport: currentTransport,
            })
          : 'failed'
      },
      mutationKey: accountSavesKey,
      // With the phone offline it fails, instead of leaving later
      networkMode: 'always',
    }
  })

  return {
    forgetProblem: mutation.reset,
    get isSaving() {
      return mutatingCount() > 0
    },
    get problem() {
      return mutation.data === undefined || mutation.data === 'saved' ? null : mutation.data
    },
    // Two taps may come before the button is disabled. Null when it isn't sent for that
    save: async (save: Save): Promise<SaveOutcome | null> => {
      return queryClient.isMutating({ mutationKey: accountSavesKey }) > 0 ? null : mutation.mutate(save)
    },
  }
}
