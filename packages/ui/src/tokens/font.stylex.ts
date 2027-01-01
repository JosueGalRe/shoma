import { defineVars } from '@stylexjs/stylex'

// Faces come from @shoma/ui/fonts.css; Marcellus sets Latin titles/buttons, Playfair covers body + Cyrillic.
// Script-aware fallbacks handle CJK without bloating the bundle.
export const font = defineVars({
  body: "'Playfair', var(--shoma-font-body-fallback, serif)",
  display: "'Marcellus', 'Playfair', var(--shoma-font-display-fallback, serif)",
})
