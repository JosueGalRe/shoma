import { Match, Show, Switch } from '@solidjs/web'
import { createMemo, createSignal, onCleanup } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { Stepper } from '@shoma/ui/stepper'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/solid-query'

import { screenFoot } from '@/components/layout/toast-feet'
import { TopBar } from '@/components/layout/top-bar'
import { useCreateLobby } from '@/core/lcu/lcu-mutations'
import {
  createLcuQueryOptions,
  currentSummonerDescriptor,
  gameflowPhaseDescriptor,
  lobbySessionDescriptor,
  watchLcu,
} from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useMutation, useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import {
  DEFAULT_CUSTOM_GAME_FORM,
  findQueueSelection,
  getCategoryQueues,
  getCreateLobbyBody,
  getCustomLobbyBody,
  getDefaultOption,
  getPvpModes,
} from '@/features/lobby/create-lobby-utils'
import { useCreateLobbyModes } from '@/features/lobby/hooks/use-create-lobby-modes'
import { parseCurrentSummonerPayload, readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { useTranslation } from '@/i18n'

import { CategoryStep } from './-components/category-step'
import { CustomStep } from './-components/custom-step'
import { ModeStep } from './-components/mode-step'
import { OptionStep } from './-components/option-step'

import type { CreateLobbyCategory, CreateLobbyOption, CustomGameForm } from '@/features/lobby/create-lobby-types'

const STEP_TITLES = {
  1: 'createLobby.steps.category',
  2: 'createLobby.steps.mode',
  3: 'createLobby.steps.option',
} as const

// Figma "Create Lobby": category, then mode (PvP and custom only, the others are one mode each), then the queue.
// A custom game picks its queue as the game type of the Create Custom form
export function CreateLobbyRouteComponent() {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const footRef = screenFoot()
  const transport = useSharedLCUTransport()
  const lobbyModes = useCreateLobbyModes()
  const summonerQuery = useQuery(() => {
    return createLcuQueryOptions(currentSummonerDescriptor, transport())
  })
  const lobbyQuery = useQuery(() => {
    return createLcuQueryOptions(lobbySessionDescriptor, transport())
  })
  const queryClient = useQueryClient()
  const postLobby = useCreateLobby()
  const lifetime = new AbortController()

  onCleanup(() => {
    lifetime.abort()
  })

  const createLobby = useMutation<void, Error, Parameters<typeof postLobby.mutate>[0]>(() => {
    return {
      mutationFn: async (body) => {
        const phase = watchLcu(gameflowPhaseDescriptor, transport())

        try {
          await phase.refresh()
          lifetime.signal.throwIfAborted()

          // Another lobby would take the player out of it, even one that has just begun or that only one answer tells of
          if (phase.said.includes('ChampSelect') || phase.said.includes(null)) {
            void queryClient.invalidateQueries({ queryKey: gameflowPhaseDescriptor.queryKey })

            throw new Error('The player may be in champ select')
          }

          await postLobby.mutate(body)
        } finally {
          phase.stop()
        }
      },
    }
  })

  const [step, setStep] = createSignal<keyof typeof STEP_TITLES>(1)
  const [pickedCategory, setPickedCategory] = createSignal<CreateLobbyCategory>()
  const [pickedModeId, setPickedModeId] = createSignal<string>()
  const [pickedOption, setPickedOption] = createSignal<CreateLobbyOption>()
  const [customForm, setCustomForm] = createSignal<CustomGameForm>(DEFAULT_CUSTOM_GAME_FORM)

  const lobbyQueueId = createMemo(() => {
    return readQueryData(lobbyQuery)?.queueId ?? null
  })
  // Until a step is picked, each one starts on the lobby's current mode, as the client does when changing mode
  const lobbySelection = createMemo(() => {
    return findQueueSelection(lobbyModes.modes, lobbyModes.customModes, lobbyQueueId())
  })
  const category = createMemo(() => {
    return pickedCategory() ?? lobbySelection()?.category ?? 'pvp'
  })
  const startSelection = createMemo(() => {
    const selection = lobbySelection()

    return selection?.category === category() ? selection : undefined
  })
  const isCustom = createMemo(() => {
    return category() === 'custom'
  })
  const stepModes = createMemo(() => {
    return isCustom() ? lobbyModes.customModes : getPvpModes(lobbyModes.modes)
  })
  // No mode until the client's queues arrive (`.at`, since an index reads as always there)
  const modeId = createMemo(() => {
    return pickedModeId() ?? startSelection()?.modeId ?? stepModes().at(0)?.id
  })
  const queues = createMemo(() => {
    return getCategoryQueues(isCustom() ? lobbyModes.customModes : lobbyModes.modes, category(), modeId())
  })
  const startOption = createMemo(() => {
    const selection = startSelection()

    return selection && selection.modeId === modeId() ? selection.option : undefined
  })
  const option = createMemo(() => {
    return pickedOption() ?? startOption() ?? getDefaultOption(category(), queues())
  })
  const hasModeStep = createMemo(() => {
    return category() === 'pvp' || isCustom()
  })
  const gameName = createMemo(() => {
    return parseCurrentSummonerPayload(readQueryData(summonerQuery))?.gameName
  })
  const lobbyName = createMemo(() => {
    const { name } = customForm()

    if (name !== null) {
      return name
    }

    const currentGameName = gameName()

    return currentGameName ? t('createLobby.custom.defaultName', { name: currentGameName }) : ''
  })
  // The categories are fixed; only the next steps wait for the client's queues, and the first one too while it looks for the
  // Lobby's mode, so its pick doesn't jump once they arrive
  const isWaiting = createMemo(() => {
    return lobbyModes.isLoading && (step() !== 1 || lobbyQueueId() !== null)
  })
  const isEmpty = createMemo(() => {
    return (step() === 2 && stepModes().length === 0) || (step() === 3 && option() === undefined)
  })
  const isCustomFormIncomplete = createMemo(() => {
    return isCustom() && step() === 3 && lobbyName().trim() === ''
  })

  function goToLobbyAfterCreate() {
    if (!lifetime.signal.aborted) {
      navigation.pushScreen({ screen: 'lobby' })
    }
  }

  function handleBack() {
    const currentStep = step()

    if (currentStep === 1) {
      lifetime.abort()
      navigation.goBack({ screen: 'lobby' })

      return
    }

    setStep(currentStep === 3 && hasModeStep() ? 2 : 1)
  }

  function handleNext() {
    const currentStep = step()

    if (currentStep !== 3) {
      setStep(currentStep === 1 && hasModeStep() ? 2 : 3)

      return
    }

    const currentOption = option()

    if (isCustom()) {
      const queue = queues().find(({ id }) => {
        return id === currentOption
      })
      const body = queue ? getCustomLobbyBody(queue, customForm(), lobbyName()) : null

      if (body) {
        void createLobby.mutate(body).then(goToLobbyAfterCreate, () => {
          return undefined
        })
      }

      return
    }

    if (currentOption !== undefined) {
      void createLobby.mutate(getCreateLobbyBody(currentOption)).then(goToLobbyAfterCreate, () => {
        return undefined
      })
    }
  }

  return (
    <div {...attrs(styles.screen)}>
      <ScreenBackground />

      <TopBar onBack={handleBack} />

      <Show when={step()} keyed>
        {(currentStep) => {
          return (
            <ScrollArea contentStyle={styles.content} style={styles.scroll}>
              <h1 {...attrs(text.heading1, styles.title)}>
                {t(isCustom() && currentStep === 3 ? 'createLobby.steps.custom' : STEP_TITLES[currentStep])}
              </h1>

              <Switch
                fallback={
                  <OptionStep
                    option={option()}
                    queues={queues()}
                    withPracticeTool={category() === 'training'}
                    onOptionChange={setPickedOption}
                  />
                }
              >
                <Match when={isWaiting()}>
                  <Loader aria-label={t('createLobby.loading')} style={styles.status} />
                </Match>

                <Match when={isEmpty()}>
                  <p {...attrs(text.body2, styles.empty)}>{t('createLobby.noQueues')}</p>
                </Match>

                <Match when={currentStep === 1}>
                  <CategoryStep
                    category={category()}
                    onCategoryChange={(next) => {
                      setPickedCategory(next)
                      setPickedModeId(undefined)
                      setPickedOption(undefined)
                    }}
                  />
                </Match>

                <Match when={currentStep === 2}>
                  <ModeStep
                    modeId={modeId()}
                    modes={stepModes()}
                    onModeChange={(next) => {
                      setPickedModeId(next)
                      setPickedOption(undefined)
                    }}
                  />
                </Match>

                <Match when={isCustom()}>
                  <CustomStep
                    aramMaps={lobbyModes.aramMaps}
                    form={customForm()}
                    lobbyName={lobbyName()}
                    queueId={typeof option() === 'number' ? Number(option()) : undefined}
                    queues={queues()}
                    onQueueChange={setPickedOption}
                    onFormChange={(patch) => {
                      setCustomForm((current) => {
                        return { ...current, ...patch }
                      })
                    }}
                  />
                </Match>
              </Switch>
            </ScrollArea>
          )
        }}
      </Show>

      <footer ref={footRef} {...attrs(styles.footer)}>
        <Stepper
          aria-label={t('createLobby.title')}
          aria-valuetext={t('createLobby.stepOf', { step: step(), steps: 3 })}
          step={step()}
        />

        <Show when={createLobby.isError}>
          <p role="alert" {...attrs(text.body4, styles.error)}>
            {t('createLobby.createError')}
          </p>
        </Show>

        <Button
          disabled={isWaiting() || isEmpty() || isCustomFormIncomplete() || createLobby.isPending}
          style={styles.action}
          onClick={handleNext}
        >
          {step() === 3 ? t('createLobby.confirm') : t('createLobby.next')}
        </Button>
      </footer>
    </div>
  )
}

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

const styles = create({
  action: {
    marginInline: 24,
  },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 32,
    paddingBlock: 32,
    paddingInline: 24,
  },
  empty: {
    color: color.textSecondary,
    margin: 0,
  },
  error: {
    color: color.danger,
    margin: 0,
    marginInline: 24,
  },
  // Figma "Bottom Action": the stepper along its top edge, the button 18px under it and 16px from the bottom, as in the lobby
  footer: {
    backgroundColor: color.background,
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: 18,
    paddingBlockEnd: 16,
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
  // Remounted per step, so each step fades in from its top
  scroll: {
    animationDuration: '200ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
    flexGrow: 1,
  },
  status: {
    alignSelf: 'center',
    marginBlockStart: 40,
  },
  title: {
    color: color.text,
    margin: 0,
  },
})
