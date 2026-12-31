import { flush } from 'solid-js'

type Scope = 'hero' | 'walkthrough' | 'conduit' | 'section-crossfade'

let sequence = 0

export function viewTransition(scope: Scope, update: () => void) {
  let committed = false

  function commit() {
    if (!committed) {
      committed = true
      update()
      flush()
    }
  }

  if (
    typeof document === 'undefined' ||
    typeof document.startViewTransition !== 'function' ||
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    commit()

    return
  }

  const id = ++sequence
  const root = document.documentElement

  root.dataset.vt = scope

  function finish() {
    // A skipped transition can finish after its replacement starts, even in the same scope.
    if (sequence === id) {
      delete root.dataset.vt
    }
  }

  function recover(error: unknown) {
    finish()

    if (error instanceof DOMException && (error.name === 'AbortError' || error.name === 'InvalidStateError')) {
      commit()

      return
    }

    throw error
  }

  try {
    const transition = document.startViewTransition(commit)

    void transition.ready.catch(recover)
    void transition.finished.then(finish, recover)
  } catch (error) {
    recover(error)
  }
}
