import { For, Show } from '@solidjs/web'
import { createMemo, createUniqueId } from 'solid-js'

import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { Select } from '@shoma/ui/select'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { getGameTypeKey } from '@/features/lobby/create-lobby-utils'
import { useTranslation } from '@/i18n'

import type { CustomStepProps } from './create-lobby-steps-types'
import type { SpectatorPolicy } from '@/features/lobby/create-lobby-types'

const TEAM_SIZES = ['1', '2', '3', '4', '5'].map((size) => {
  return { label: size, value: size }
})

const SPECTATOR_POLICIES = [
  ['LobbyAllowed', 'createLobby.custom.spectators.lobby'],
  ['FriendsAllowed', 'createLobby.custom.spectators.friends'],
  ['AllAllowed', 'createLobby.custom.spectators.all'],
  ['NotAllowed', 'createLobby.custom.spectators.none'],
] as const satisfies readonly (readonly [SpectatorPolicy, string])[]

// Figma "Create Custom": the game's name, its queue as the game type, ARAM's map skin, and who may watch
export function CustomStep(props: CustomStepProps) {
  const { t } = useTranslation()
  const spectatorsId = createUniqueId()
  const delayId = createUniqueId()
  const queue = createMemo(() => {
    return props.queues.find(({ id }) => {
      return id === props.queueId
    })
  })
  const gameTypes = createMemo(() => {
    return props.queues.map((option) => {
      const key = getGameTypeKey(option)

      return { label: key ? t(key) : option.description, value: String(option.id) }
    })
  })

  return (
    <div {...attrs(styles.form)}>
      <TextField
        autocomplete="off"
        clearLabel={t('createLobby.custom.clearName')}
        label={t('createLobby.custom.name')}
        maxlength={50}
        value={props.lobbyName}
        onValueChange={(name) => {
          props.onFormChange({ name })
        }}
      />

      <Select
        label={t('createLobby.custom.gameType')}
        options={gameTypes()}
        value={props.queueId === undefined ? null : String(props.queueId)}
        onValueChange={(value) => {
          props.onQueueChange(Number(value))
        }}
      />

      <Show when={queue()?.gameMode === 'ARAM' && props.aramMaps.length > 1}>
        <Select
          label={t('createLobby.custom.mapType')}
          options={props.aramMaps}
          value={props.form.aramMapMutator}
          onValueChange={(aramMapMutator) => {
            props.onFormChange({ aramMapMutator })
          }}
        />
      </Show>

      <Select
        label={t('createLobby.custom.teamSize')}
        options={TEAM_SIZES}
        value={String(props.form.teamSize)}
        onValueChange={(value) => {
          props.onFormChange({ teamSize: Number(value) })
        }}
      />

      <TextField
        autocomplete="off"
        label={t('createLobby.custom.password')}
        placeholder={t('createLobby.custom.passwordPlaceholder')}
        value={props.form.password}
        onValueChange={(password) => {
          props.onFormChange({ password })
        }}
      />

      <div {...attrs(styles.group)}>
        <span id={spectatorsId} {...attrs(text.marcellus13, styles.label)}>
          {t('createLobby.custom.allowSpectators')}
        </span>

        <RadioGroup
          aria-labelledby={spectatorsId}
          value={props.form.spectatorPolicy}
          onValueChange={(value) => {
            const matched = SPECTATOR_POLICIES.find(([policy]) => {
              return policy === value
            })

            if (matched) {
              props.onFormChange({ spectatorPolicy: matched[0] })
            }
          }}
        >
          <For each={SPECTATOR_POLICIES}>
            {([policy, key]) => {
              return <Radio label={t(key)} style={styles.option} value={policy} />
            }}
          </For>
        </RadioGroup>
      </div>

      <div {...attrs(styles.group)}>
        <span id={delayId} {...attrs(text.marcellus13, styles.label)}>
          {t('createLobby.custom.spectatorDelay')}
        </span>

        <RadioGroup
          aria-labelledby={delayId}
          value={props.form.spectatorDelayEnabled ? 'true' : 'false'}
          onValueChange={(value) => {
            props.onFormChange({ spectatorDelayEnabled: value === 'true' })
          }}
        >
          <Radio label={t('createLobby.custom.addDelay')} style={styles.option} value="true" />

          <Radio label={t('createLobby.custom.noDelay')} style={styles.option} value="false" />
        </RadioGroup>
      </div>
    </div>
  )
}

const styles = create({
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: 32,
  },
  group: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  label: {
    color: color.textLabel,
    textTransform: 'uppercase',
  },
  option: {
    textTransform: 'uppercase',
  },
})
