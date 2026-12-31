import { createEffect, createMemo, createSignal, For, Show, untrack } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import { useRelayStore } from '@/core/state/relay-store'

import { ARAM_QUEUE_ID } from './sim-world'

import type { SimRelay } from './sim-relay'

interface SimPanelProps {
  relay: SimRelay
}

const LATENCIES = [0, 80, 400, 1500]
const CHAMP_SELECT_JUMPS = [
  ['planning', 'Planning'],
  ['ban', 'Mi ban'],
  ['pick', 'Mi pick'],
  ['finalization', 'Finalización'],
] as const
const ARAM_JUMPS = [
  ['pick', 'Cartas'],
  ['finalization', 'Banca'],
] as const

// Dev only: drives the simulated client from the page. Window.__shomaSim is the same relay, for the console
export function SimPanel(props: SimPanelProps) {
  const [snapshot, setSnapshot] = createSignal(
    untrack(() => {
      return props.relay.getSnapshot()
    }),
  )
  const [isOpen, setIsOpen] = createSignal(false)

  createEffect(
    () => {
      return props.relay
    },
    (relay) => {
      setSnapshot(relay.getSnapshot())

      return relay.subscribe(() => {
        setSnapshot(relay.getSnapshot())
      })
    },
  )

  const label = createMemo(() => {
    const current = snapshot()
    const queue = current.queueSeconds === null ? '' : ` · ${current.queueSeconds}s`

    return `SIM · ${current.phase}${queue}`
  })

  return (
    <Show
      when={isOpen()}
      fallback={
        <button
          data-kb-top-layer=""
          type="button"
          onClick={() => {
            setIsOpen(true)
          }}
          {...attrs(styles.pill, snapshot().pendingApprovals.length > 0 && styles.pillAlert)}
        >
          {label()}
        </button>
      }
    >
      <section aria-label="Simulador" data-kb-top-layer="" {...attrs(styles.panel)}>
        <div {...attrs(styles.header)}>
          <strong>{label()}</strong>

          <button
            type="button"
            onClick={() => {
              setIsOpen(false)
            }}
            {...attrs(styles.button)}
          >
            Cerrar
          </button>
        </div>

        <For each={snapshot().pendingApprovals}>
          {(approval) => {
            return (
              <div {...attrs(styles.row, styles.approval)}>
                <span {...attrs(styles.label)}>{approval.device}</span>

                <button
                  type="button"
                  onClick={() => {
                    props.relay.resolveApproval(approval, true)
                  }}
                  {...attrs(styles.button)}
                >
                  Aprobar
                </button>

                <button
                  type="button"
                  onClick={() => {
                    props.relay.resolveApproval(approval, false)
                  }}
                  {...attrs(styles.button)}
                >
                  Rechazar
                </button>
              </div>
            )
          }}
        </For>

        <h3 {...attrs(styles.title)}>Emparejamiento (000000 no existe)</h3>

        <div {...attrs(styles.row)}>
          <button
            type="button"
            aria-pressed={snapshot().approvalMode === 'auto' ? 'true' : 'false'}
            onClick={() => {
              props.relay.setApprovalMode(snapshot().approvalMode === 'auto' ? 'manual' : 'auto')
            }}
            {...attrs(styles.button)}
          >
            Aprobar: {snapshot().approvalMode === 'auto' ? 'solo' : 'a mano'}
          </button>

          <button
            type="button"
            onClick={() => {
              useRelayStore.getState().disconnect()
            }}
            {...attrs(styles.button)}
          >
            Desconectar
          </button>
        </div>

        <h3 {...attrs(styles.title)}>Conduit{snapshot().isConduitAway ? ' · fuera del relay' : ''}</h3>

        <div {...attrs(styles.row)}>
          <button
            type="button"
            onClick={() => {
              props.relay.dropConduit(false)
            }}
            {...attrs(styles.button)}
          >
            Cae la PC
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.dropConduit(true)
            }}
            {...attrs(styles.button)}
          >
            Cierra el cliente
          </button>

          <button
            type="button"
            disabled={!snapshot().isConduitAway}
            onClick={() => {
              props.relay.restoreConduit()
            }}
            {...attrs(styles.button)}
          >
            Vuelve
          </button>
        </div>

        <h3 {...attrs(styles.title)}>Latencia (ida)</h3>

        <div {...attrs(styles.row)}>
          <For each={LATENCIES}>
            {(latencyMs) => {
              return (
                <button
                  type="button"
                  aria-pressed={snapshot().latencyMs === latencyMs ? 'true' : 'false'}
                  onClick={() => {
                    props.relay.setLatency(latencyMs)
                  }}
                  {...attrs(styles.button, snapshot().latencyMs === latencyMs && styles.selected)}
                >
                  {latencyMs} ms
                </button>
              )
            }}
          </For>
        </div>

        <h3 {...attrs(styles.title)}>Lobby · {snapshot().memberCount} miembros</h3>

        <div {...attrs(styles.row)}>
          <button
            type="button"
            onClick={() => {
              props.relay.world.addMember()
            }}
            {...attrs(styles.button)}
          >
            + Miembro
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.removeMember()
            }}
            {...attrs(styles.button)}
          >
            − Miembro
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.kickLocalPlayer()
            }}
            {...attrs(styles.button)}
          >
            Me expulsan
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.setOthersReady(true)
            }}
            {...attrs(styles.button)}
          >
            Otros listos
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.setOthersReady(false)
            }}
            {...attrs(styles.button)}
          >
            Otros no listos
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.receiveInvitation()
            }}
            {...attrs(styles.button)}
          >
            Me invitan
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.receiveMessage()
            }}
            {...attrs(styles.button)}
          >
            Me escriben
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.joinClash()
            }}
            {...attrs(styles.button)}
          >
            Equipo de Clash
          </button>
        </div>

        <h3 {...attrs(styles.title)}>Cola</h3>

        <div {...attrs(styles.row)}>
          <button
            type="button"
            onClick={() => {
              props.relay.world.popMatch()
            }}
            {...attrs(styles.button)}
          >
            Saltar partida
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.strangerDeclines()
            }}
            {...attrs(styles.button)}
          >
            Otro rechaza
          </button>

          <button
            type="button"
            aria-pressed={snapshot().autoPopMs !== null ? 'true' : 'false'}
            onClick={() => {
              props.relay.world.setAutoPop(snapshot().autoPopMs === null ? 6000 : null)
            }}
            {...attrs(styles.button)}
          >
            Salta sola: {snapshot().autoPopMs === null ? 'no' : `${(snapshot().autoPopMs ?? 0) / 1000}s`}
          </button>
        </div>

        <h3 {...attrs(styles.title)}>Champ select (Reclutamiento)</h3>

        <div {...attrs(styles.row)}>
          <For each={CHAMP_SELECT_JUMPS}>
            {(entry) => {
              return (
                <button
                  type="button"
                  onClick={() => {
                    props.relay.world.jumpToChampSelect(entry[0])
                  }}
                  {...attrs(styles.button)}
                >
                  {entry[1]}
                </button>
              )
            }}
          </For>
        </div>

        <h3 {...attrs(styles.title)}>Champ select (ARAM)</h3>

        <div {...attrs(styles.row)}>
          <For each={ARAM_JUMPS}>
            {(entry) => {
              return (
                <button
                  type="button"
                  onClick={() => {
                    props.relay.world.jumpToChampSelect(entry[0], ARAM_QUEUE_ID)
                  }}
                  {...attrs(styles.button)}
                >
                  {entry[1]}
                </button>
              )
            }}
          </For>
        </div>

        <h3 {...attrs(styles.title)}>Champ select (Arena)</h3>

        <div {...attrs(styles.row)}>
          <For each={props.relay.world.arenaQueues}>
            {(queue) => {
              return (
                <button
                  type="button"
                  onClick={() => {
                    props.relay.world.jumpToChampSelect('pick', queue.id)
                  }}
                  {...attrs(styles.button)}
                >
                  {queue.name || queue.id}
                </button>
              )
            }}
          </For>
        </div>

        <h3 {...attrs(styles.title)}>Partida</h3>

        <div {...attrs(styles.row)}>
          <button
            type="button"
            onClick={() => {
              props.relay.world.dodgeChampSelect()
            }}
            {...attrs(styles.button)}
          >
            Otro esquiva
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.requestSwapFromAlly()
            }}
            {...attrs(styles.button)}
          >
            Te piden cambio
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.endGame()
            }}
            {...attrs(styles.button)}
          >
            Terminar partida
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.jumpToHonor()
            }}
            {...attrs(styles.button)}
          >
            Honrar jugadores
          </button>

          <button
            type="button"
            onClick={() => {
              props.relay.world.playAgain()
            }}
            {...attrs(styles.button)}
          >
            Jugar de nuevo
          </button>
        </div>

        <div {...attrs(styles.row)}>
          <button
            type="button"
            onClick={() => {
              props.relay.world.reset()
            }}
            {...attrs(styles.button, styles.danger)}
          >
            Reiniciar el mundo
          </button>
        </div>
      </section>
    </Show>
  )
}

const styles = create({
  approval: {
    backgroundColor: '#3b1d4a',
    borderRadius: 6,
    padding: 6,
  },
  button: {
    backgroundColor: {
      ':active': '#4a4f63',
      default: '#2b2f3d',
    },
    borderColor: '#4a4f63',
    borderRadius: 6,
    borderStyle: 'solid',
    borderWidth: 1,
    color: '#e8e9ef',
    cursor: 'pointer',
    fontSize: 12,
    paddingBlock: 5,
    paddingInline: 8,
  },
  danger: {
    borderColor: '#8a3a3a',
    color: '#ffb4b4',
  },
  header: {
    alignItems: 'center',
    display: 'flex',
    justifyContent: 'space-between',
  },
  label: {
    flexGrow: 1,
    fontSize: 12,
  },
  panel: {
    backgroundColor: 'rgb(18 20 28 / 96%)',
    borderColor: '#c03cf0',
    borderRadius: 10,
    borderStyle: 'solid',
    borderWidth: 1,
    boxShadow: '0 8px 30px rgb(0 0 0 / 50%)',
    color: '#e8e9ef',
    display: 'flex',
    flexDirection: 'column',
    fontFamily: 'system-ui, sans-serif',
    fontSize: 13,
    gap: 6,
    insetBlockStart: 8,
    insetInlineEnd: 8,
    maxHeight: 'calc(100dvh - 16px)',
    maxWidth: 340,
    overflowY: 'auto',
    padding: 10,
    pointerEvents: 'auto',
    position: 'fixed',
    zIndex: 2_147_483_647,
  },
  pill: {
    backgroundColor: 'rgb(18 20 28 / 90%)',
    borderColor: '#c03cf0',
    borderRadius: 999,
    borderStyle: 'solid',
    borderWidth: 1,
    color: '#f0c8ff',
    cursor: 'pointer',
    fontFamily: 'system-ui, sans-serif',
    fontSize: 11,
    insetBlockStart: '50%',
    insetInlineEnd: 4,
    paddingBlock: 4,
    paddingInline: 8,
    pointerEvents: 'auto',
    position: 'fixed',
    zIndex: 2_147_483_647,
  },
  pillAlert: {
    backgroundColor: '#7a1fa0',
    color: '#fff',
  },
  row: {
    alignItems: 'center',
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
  },
  selected: {
    backgroundColor: '#5b2a73',
    borderColor: '#c03cf0',
  },
  title: {
    color: '#a9adbf',
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.04em',
    margin: 0,
    marginBlockStart: 4,
    textTransform: 'uppercase',
  },
})
