import { readFileSync } from 'node:fs'

import { toast } from '@shoma/ui/tokens/toast.stylex'
import { describe, expect, test } from 'vitest'

interface Place {
  // Whether the screens are in a column of their own, which ends over the safe area
  isDocked: boolean
  // 0 under a full-height sheet
  screen: 0 | 1
  screenFoot: number
  sheetFoot: number
  toastHeight: number
}

const SAFE_AREA = 34
const layout = readFileSync('src/screens/connected/connected-shell.tsx', 'utf8')
const bottoms = [...layout.matchAll(/(\w+): \{\s+bottom:\s+'(.+)',/g)]

function findBottom(isDocked: boolean): string {
  return (
    bottoms.find(([, name]) => {
      return name === (isDocked ? 'dockedToasts' : 'toasts')
    })?.[2] ?? ''
  )
}

// What a length comes to, in px
function resolve(length: string, { screen, screenFoot, sheetFoot, toastHeight }: Place): number {
  const values: [RegExp, string][] = [
    [/var\(--toast-screen, 1\)/g, String(screen)],
    [/var\(--toast-screen-foot, 0px\)/g, String(screenFoot)],
    [/var\(--toast-sheet-foot, 0px\)/g, String(sheetFoot)],
    [/var\(--toast-height, 0px\)/g, String(toastHeight)],
    [/env\(safe-area-inset-bottom\)/g, String(SAFE_AREA)],
    [/calc\(/g, '('],
    [/px/g, ''],
    [/(max|min)\(/g, 'Math.$1('],
  ]
  const formula = values.reduce((text, [pattern, value]) => {
    return text.replace(pattern, value)
  }, length)

  return Number(new Function(`return ${formula}`)())
}

// An iPhone's champ select: its teams, its two buttons and its tabs
const screenFoot = 153

describe.each([
  ['on a phone', false],
  ["in a tablet's column", true],
])('a toast %s', (_name, isDocked) => {
  test.each([54, 90])('stays over the foot of a full-height sheet, whose last row scrolls clear of its %ipx', (toastHeight) => {
    const sheetFoot = 81 + SAFE_AREA
    const place: Place = { isDocked, screen: 0, screenFoot, sheetFoot, toastHeight }
    const bottom = resolve(findBottom(isDocked), place)

    expect(bottom).toBe(sheetFoot + 16)
    expect(sheetFoot + resolve(toast.room, place)).toBe(bottom + toastHeight)
  })

  test("stays at the end of one without a footer, whose own is 24px over the edge's", () => {
    const place: Place = { isDocked, screen: 0, screenFoot, sheetFoot: 0, toastHeight: 54 }
    const bottom = resolve(findBottom(isDocked), place)

    expect(bottom).toBeLessThanOrEqual(24 + SAFE_AREA)
    expect(24 + SAFE_AREA + resolve(toast.room, place)).toBeGreaterThanOrEqual(bottom + 54)
  })

  test("stays over the screen's without one", () => {
    const place: Place = { isDocked, screen: 1, screenFoot, sheetFoot: 0, toastHeight: 54 }

    expect(resolve(findBottom(isDocked), place)).toBe(screenFoot + 16 + (isDocked ? 0 : SAFE_AREA))
  })
})
