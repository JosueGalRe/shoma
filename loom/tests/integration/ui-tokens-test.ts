import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'
import { describe, expect, it } from 'vitest'

const styles = create({
  label: { color: color.text },
})

describe('@shoma/ui through the StyleX compiler', () => {
  it('resolves the design tokens from the other package', () => {
    expect(color.text).toMatch(/^var\(--[\w-]+\)$/)
  })

  it('merges a shared text style with an app style', () => {
    const { class: className } = attrs(text.body2, styles.label)

    // Five properties from body2 (fontFamily, fontSize, fontWeight, letterSpacing, lineHeight) plus color from the app
    expect(className?.split(' ')).toHaveLength(6)
  })
})
