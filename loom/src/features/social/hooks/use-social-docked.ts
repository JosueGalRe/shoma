import { type Accessor, createSignal, onSettled } from 'solid-js'

// Room for the screens' 412px column and a 320px Social beside it, as the client keeps its friend list at the right
const DOCKED_QUERY = '(min-width: 740px)'

function readIsDocked(): boolean {
  return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia(DOCKED_QUERY).matches
}

// A wide window (tablet, desktop) keeps Social open in a panel beside the screens instead of over them
export function useSocialDocked(): Accessor<boolean> {
  const [docked, setDocked] = createSignal(readIsDocked())

  onSettled(() => {
    if (typeof globalThis.matchMedia !== 'function') {
      return undefined
    }

    const query = globalThis.matchMedia(DOCKED_QUERY)
    const onChange = () => {
      setDocked(query.matches)
    }

    setDocked(query.matches)
    query.addEventListener('change', onChange)

    return () => {
      query.removeEventListener('change', onChange)
    }
  })

  return docked
}
