import { createFileRoute } from '@tanstack/react-router'

import {
  currentSummonerDescriptor,
  gameflowPhaseDescriptor,
  gameMapsDescriptor,
  gameQueuesDescriptor,
  invitesDescriptor,
  lobbySessionDescriptor,
  platformConfigDescriptor,
  queueDescriptor,
  queueSearchDescriptor,
  sentInvitesDescriptor,
} from '@/core/lcu/queries'
import { ensureLcuRouteData } from '@/core/relay/route-loader'
import { isMatchInProgress } from '@/features/gameflow/lib/resolve-gameflow-navigation'

import { LobbyRouteComponent } from './-route-component'

export const Route = createFileRoute('/connected/lobby')({
  component: LobbyRouteComponent,
  loader: async ({ context }) => {
    // Waiting for the party here would keep the expired champion picker on screen.
    if (isMatchInProgress(context.queryClient.getQueryData(gameflowPhaseDescriptor.queryKey) ?? null)) {
      return
    }

    await ensureLcuRouteData(context.queryClient, [
      lobbySessionDescriptor,
      queueDescriptor,
      queueSearchDescriptor,
      invitesDescriptor,
      sentInvitesDescriptor,
      currentSummonerDescriptor,
      gameQueuesDescriptor,
      gameMapsDescriptor,
      platformConfigDescriptor('LcuSocial', 'EnabledGameQueues'),
      platformConfigDescriptor('LcuSocial', 'DefaultGameQueues'),
    ])
  },
})
