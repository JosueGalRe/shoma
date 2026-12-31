import { Show } from '@solidjs/web'
import { createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Loader } from '@shoma/ui/loader'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'

import { screenFoot } from '@/components/layout/toast-feet'
import { TopBar } from '@/components/layout/top-bar'
import { useChampions } from '@/core/http/ddragon'
import { useHonorPlayer, useRefreshHonorBallot, useSkipPreEndOfGame, useSubmitHonorBallot } from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import {
  createLcuQueryOptions,
  gameflowSessionDescriptor,
  honorBallotDescriptor,
  honorConfigDescriptor,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { HonorTeamSection } from '@/features/honor/components/honor-team-section'
import { HonorVotePips } from '@/features/honor/components/honor-vote-pips'
import { isHonorEnabledForMode, prefersReducedMotion } from '@/features/honor/honor-utils'
import { useLobbyQueueArt } from '@/features/lobby/hooks/use-lobby-queue-art'
import { closeNotification } from '@/features/notifications/notification-manager'
import { useTranslation } from '@/i18n'

import type { HonorCandidate } from '@/core/lcu/parsers/honor'

const BALLOT_RETRY_DELAY_MS = 1500
const MAX_BALLOT_RETRIES = 2
const POST_VOTING_DELAY_MS = 1200

type SubmitState = 'failed' | 'idle' | 'submitted' | 'submitting'

export function HonorScreen() {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const championsQuery = useChampions()

  const sessionQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowSessionDescriptor, transport())
  })
  const configQuery = useQuery(() => {
    return createLcuQueryOptions(honorConfigDescriptor, transport())
  })

  const isHonorAllowed = createMemo(() => {
    const config = readQueryData(configQuery)
    const gameMode = readQueryData(sessionQuery)?.queue?.gameMode

    return isHonorEnabledForMode(config?.enabled !== false, gameMode)
  })

  const ballotQuery = useQuery(() => {
    return {
      ...createLcuQueryOptions(honorBallotDescriptor, transport()),
      enabled: transport() !== null && isHonorAllowed(),
    }
  })

  useLcuObserverSync(gameflowSessionDescriptor, transport)

  useLcuObserverSync(() => {
    return { ...honorBallotDescriptor, isUpdatesOnly: ballotQuery.isSuccess }
  }, transport)

  const queueArt = useLobbyQueueArt(() => {
    return readQueryData(sessionQuery)?.queue?.id ?? null
  })

  const honorPlayer = useHonorPlayer()
  const submitBallot = useSubmitHonorBallot()
  const refreshBallot = useRefreshHonorBallot()
  const skipPreEndOfGame = useSkipPreEndOfGame()

  const [optimisticPuuids, setOptimisticPuuids] = createSignal<string[]>([])
  const [pendingPuuids, setPendingPuuids] = createSignal<string[]>([])
  const [isInfoOpen, setIsInfoOpen] = createSignal(false)
  const [submitState, setSubmitState] = createSignal<SubmitState>('idle')
  const [secondsLeft, setSecondsLeft] = createSignal<number | null>(null)
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null)

  const ballot = createMemo(() => {
    return isHonorAllowed() ? (readQueryData(ballotQuery) ?? null) : null
  })

  const secondsToVote = createMemo(() => {
    return readQueryData(configQuery)?.secondsToVote ?? 40
  })

  const honoredPuuids = createMemo(() => {
    const set = new Set<string>(optimisticPuuids())

    for (const entry of ballot()?.honoredPlayers ?? []) {
      set.add(entry.recipientPuuid)
    }

    return set
  })

  const totalVotes = createMemo(() => {
    return ballot()?.totalVotes ?? 0
  })

  const honoredCount = createMemo(() => {
    return honoredPuuids().size
  })

  const votesRemaining = createMemo(() => {
    return Math.max(0, totalVotes() - honoredCount())
  })

  const isSubmitBusyOrDone = () => {
    const state = submitState()

    return state === 'submitting' || state === 'submitted'
  }

  const isSubmitLocked = () => {
    return isSubmitBusyOrDone() || submitBallot.isPending || pendingPuuids().length > 0
  }

  let autoSubmitTimer: ReturnType<typeof setTimeout> | null = null
  let countdownInterval: ReturnType<typeof setInterval> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let retryCount = 0
  let startedBallotKey: string | null = null
  let countdownTicks = 0

  function clearAutoSubmitTimer(): void {
    if (autoSubmitTimer !== null) {
      clearTimeout(autoSubmitTimer)
      autoSubmitTimer = null
    }
  }

  function clearCountdownInterval(): void {
    if (countdownInterval !== null) {
      clearInterval(countdownInterval)
      countdownInterval = null
    }
  }

  function clearRetryTimer(): void {
    if (retryTimer !== null) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
  }

  function clearTimers(): void {
    clearAutoSubmitTimer()
    clearCountdownInterval()
    clearRetryTimer()
  }

  onCleanup(clearTimers)

  function triggerSubmitBallot(): void {
    if (untrack(isSubmitLocked)) {
      return
    }

    clearAutoSubmitTimer()
    clearCountdownInterval()
    clearRetryTimer()
    setErrorMessage(null)
    setSubmitState('submitting')
    closeNotification('honor-ready')

    void submitBallot
      .mutate()
      .then(() => {
        setSubmitState('submitted')
      })
      .catch(() => {
        setSubmitState('failed')
        setErrorMessage(t('honor.errors.submitFailed'))
      })
  }

  // Ask the client to populate the honor ballot if it hasn't arrived yet when PreEndOfGame begins.
  createEffect(
    () => {
      return {
        allowed: isHonorAllowed(),
        hasBallot: ballot() !== null,
        isFetching: ballotQuery.isFetching,
        state: submitState(),
      }
    },
    ({ allowed, hasBallot, isFetching, state }) => {
      if (!allowed || hasBallot || state !== 'idle') {
        clearRetryTimer()

        return
      }

      if (isFetching || retryCount >= MAX_BALLOT_RETRIES || retryTimer !== null) {
        return
      }

      retryTimer = setTimeout(() => {
        retryTimer = null
        retryCount += 1
        void refreshBallot.mutate()
      }, BALLOT_RETRY_DELAY_MS)
    },
  )

  // Reset local vote state and run the ceremony countdown for the active ballot.
  createEffect(
    () => {
      const current = ballot()

      if (!current) {
        return { key: null, seconds: secondsToVote() }
      }

      const key =
        current.gameId > 0
          ? String(current.gameId)
          : [...current.eligibleAllies, ...current.eligibleOpponents]
              .map((candidate) => {
                return candidate.puuid
              })
              .join(',')

      return { key, seconds: secondsToVote() }
    },
    ({ key, seconds }) => {
      if (!key) {
        startedBallotKey = null
        countdownTicks = 0
        clearCountdownInterval()
        clearAutoSubmitTimer()
        setSecondsLeft(null)

        return
      }

      if (key === startedBallotKey) {
        // If honor config resolved right after the ballot arrived, sync the initial timer before the first tick.
        if (countdownTicks === 0 && untrack(submitState) === 'idle') {
          setSecondsLeft(seconds)
        }

        return
      }

      startedBallotKey = key
      retryCount = 0
      countdownTicks = 0
      setOptimisticPuuids([])
      setPendingPuuids([])
      setSubmitState('idle')
      setErrorMessage(null)
      setSecondsLeft(seconds)
      clearCountdownInterval()

      countdownInterval = setInterval(() => {
        countdownTicks += 1

        setSecondsLeft((previous) => {
          if (previous === null || previous <= 1) {
            clearCountdownInterval()

            return 0
          }

          return previous - 1
        })
      }, 1000)
    },
  )

  // Submit the ballot automatically when the countdown expires or all honor votes are spent.
  createEffect(
    () => {
      return {
        hasBallot: ballot() !== null,
        pendingCount: pendingPuuids().length,
        remainingVotes: votesRemaining(),
        seconds: secondsLeft(),
        state: submitState(),
        total: totalVotes(),
      }
    },
    ({ hasBallot, pendingCount, remainingVotes, seconds, state, total }) => {
      if (!hasBallot || state !== 'idle' || pendingCount > 0) {
        clearAutoSubmitTimer()

        return
      }

      if (seconds === 0) {
        triggerSubmitBallot()

        return
      }

      if (total <= 0 || remainingVotes > 0) {
        clearAutoSubmitTimer()

        return
      }

      if (autoSubmitTimer !== null) {
        return
      }

      const delay = prefersReducedMotion() ? 0 : POST_VOTING_DELAY_MS

      autoSubmitTimer = setTimeout(() => {
        autoSubmitTimer = null
        triggerSubmitBallot()
      }, delay)
    },
  )

  function handleHonorCandidate(candidate: HonorCandidate, displayName: string): void {
    if (isSubmitBusyOrDone() || votesRemaining() <= 0 || honoredPuuids().has(candidate.puuid)) {
      return
    }

    setErrorMessage(null)

    setOptimisticPuuids((previous) => {
      return [...previous, candidate.puuid]
    })

    setPendingPuuids((previous) => {
      return [...previous, candidate.puuid]
    })

    void honorPlayer
      .mutate(candidate.puuid)
      .catch(() => {
        setOptimisticPuuids((previous) => {
          return previous.filter((puuid) => {
            return puuid !== candidate.puuid
          })
        })

        toast.add({
          title: t('honor.errors.honorFailed', { player: displayName }),
          type: 'error',
        })
      })
      .finally(() => {
        setPendingPuuids((previous) => {
          return previous.filter((puuid) => {
            return puuid !== candidate.puuid
          })
        })
      })
  }

  function handleSkipPreEndOfGame(): void {
    if (skipPreEndOfGame.isPending) {
      return
    }

    clearTimers()
    setErrorMessage(null)
    closeNotification('honor-ready')

    void skipPreEndOfGame.mutate().catch(() => {
      setErrorMessage(t('honor.errors.skipFailed'))
    })
  }

  const primaryActionLabel = () => {
    if (submitState() === 'submitting' || submitBallot.isPending) {
      return t('honor.submitting')
    }

    if (honoredCount() > 0) {
      return t('honor.continue', { count: honoredCount() })
    }

    return t('honor.skip')
  }

  const timerPill = () => {
    const remaining = secondsLeft()

    if (remaining === null || submitState() === 'submitted' || !isHonorAllowed()) {
      return undefined
    }

    return <span {...attrs(text.marcellus11, styles.timerPill)}>{t('honor.secondsLeft', { seconds: remaining })}</span>
  }

  const fallbackMessage = () => {
    if (submitState() === 'submitted') {
      return t('honor.submitted')
    }

    if (!isHonorAllowed()) {
      return t('honor.disabled')
    }

    return t('honor.loading')
  }

  const activeBallot = createMemo(() => {
    return submitState() === 'submitted' ? null : ballot()
  })

  return (
    <div {...attrs(styles.screen)}>
      <ScreenBackground image={queueArt.backgroundUrl} />

      <TopBar title={timerPill()} />

      <Show
        when={activeBallot()}
        fallback={
          <main {...attrs(styles.loadingBody)}>
            <Show when={isHonorAllowed()}>
              <Loader aria-label={fallbackMessage()} />
            </Show>

            <p {...attrs(text.body3, styles.loadingText)}>{fallbackMessage()}</p>

            <Show when={errorMessage()}>
              {(message) => {
                return (
                  <p role="alert" {...attrs(text.body4, styles.errorText)}>
                    {message()}
                  </p>
                )
              }}
            </Show>

            <Button disabled={skipPreEndOfGame.isPending} size="medium" variant="tertiary" onClick={handleSkipPreEndOfGame}>
              {t('honor.skip')}
            </Button>
          </main>
        }
      >
        {(currentBallot) => {
          return (
            <>
              <div {...attrs(styles.header)}>
                <div {...attrs(styles.titleRow)}>
                  <h1 {...attrs(text.heading2, styles.title)}>{t('honor.title')}</h1>

                  <IconButton
                    aria-expanded={isInfoOpen()}
                    aria-label={t('honor.infoLabel')}
                    size="small"
                    onClick={() => {
                      setIsInfoOpen((open) => {
                        return !open
                      })
                    }}
                  >
                    <Icon name="info" size={16} />
                  </IconButton>
                </div>

                <HonorVotePips honoredCount={honoredCount()} totalVotes={totalVotes()} />

                <p {...attrs(text.body4, styles.subtitle)}>
                  {votesRemaining() > 0 ? t('honor.votesAvailable', { count: votesRemaining() }) : t('honor.allVotesUsed')}
                </p>

                <Show when={isInfoOpen()}>
                  <div role="note" {...attrs(styles.infoCard)}>
                    <p {...attrs(text.body4Medium, styles.infoTitle)}>{t('honor.infoTitle')}</p>

                    <p {...attrs(text.body4, styles.infoBody)}>{t('honor.infoBody')}</p>
                  </div>
                </Show>
              </div>

              <ScrollArea style={styles.scroll}>
                <main {...attrs(styles.teams)}>
                  <Show when={currentBallot().eligibleAllies.length > 0}>
                    <HonorTeamSection
                      candidates={currentBallot().eligibleAllies}
                      champions={championsQuery.data}
                      disabled={votesRemaining() === 0 || isSubmitBusyOrDone()}
                      honoredPuuids={honoredPuuids()}
                      label={t('honor.allies')}
                      team="ally"
                      onHonor={handleHonorCandidate}
                    />
                  </Show>

                  <Show when={currentBallot().eligibleOpponents.length > 0}>
                    <HonorTeamSection
                      candidates={currentBallot().eligibleOpponents}
                      champions={championsQuery.data}
                      disabled={votesRemaining() === 0 || isSubmitBusyOrDone()}
                      honoredPuuids={honoredPuuids()}
                      label={t('honor.opponents')}
                      team="opponent"
                      onHonor={handleHonorCandidate}
                    />
                  </Show>
                </main>
              </ScrollArea>

              <footer ref={screenFoot()} {...attrs(styles.footer)}>
                <Show when={errorMessage()}>
                  {(message) => {
                    return (
                      <p role="alert" {...attrs(text.body4, styles.errorText)}>
                        {message()}
                      </p>
                    )
                  }}
                </Show>

                <Button
                  disabled={isSubmitLocked()}
                  style={styles.submitButton}
                  variant={honoredCount() > 0 ? 'primary' : 'secondary'}
                  onClick={triggerSubmitBallot}
                >
                  {primaryActionLabel()}
                </Button>
              </footer>
            </>
          )
        }}
      </Show>
    </div>
  )
}

const styles = create({
  errorText: {
    color: color.danger,
    margin: 0,
    textAlign: 'center',
  },
  footer: {
    backgroundColor: color.background,
    borderTopColor: color.border,
    borderTopStyle: 'solid',
    borderTopWidth: 1,
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: 10,
    paddingBlock: 16,
    paddingInline: 24,
  },
  header: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: 6,
    paddingBlockEnd: 12,
    paddingInline: 24,
    textAlign: 'center',
  },
  infoBody: {
    color: color.textSecondary,
    margin: 0,
  },
  infoCard: {
    backgroundColor: color.panel,
    borderColor: color.border,
    borderRadius: 8,
    borderStyle: 'solid',
    borderWidth: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    marginTop: 6,
    maxWidth: 360,
    paddingBlock: 10,
    paddingInline: 14,
    textAlign: 'left',
  },
  infoTitle: {
    color: color.brand,
    margin: 0,
  },
  loadingBody: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 16,
    justifyContent: 'center',
    paddingBlockEnd: 72,
    paddingInline: 24,
    textAlign: 'center',
  },
  loadingText: {
    color: color.textSecondary,
    margin: 0,
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    position: 'relative',
  },
  scroll: {
    flexGrow: 1,
    minHeight: 0,
  },
  submitButton: {
    width: '100%',
  },
  subtitle: {
    color: color.textSecondary,
    margin: 0,
  },
  teams: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
    paddingBlock: 8,
    paddingInline: 24,
  },
  timerPill: {
    backgroundColor: color.timerBackground,
    borderColor: color.border,
    borderRadius: 999,
    borderStyle: 'solid',
    borderWidth: 1,
    color: color.brand,
    fontVariantNumeric: 'tabular-nums',
    paddingBlock: 4,
    paddingInline: 10,
  },
  title: {
    color: color.text,
    margin: 0,
    textTransform: 'uppercase',
  },
  titleRow: {
    alignItems: 'center',
    display: 'flex',
    gap: 6,
    justifyContent: 'center',
  },
})
