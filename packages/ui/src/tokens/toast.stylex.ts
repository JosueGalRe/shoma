import { defineConsts } from '@stylexjs/stylex'

export const toast = defineConsts({
  // What a scroll needs past its end for it to clear the toast that shows, 16px over the footer; nothing without any
  room: 'calc(var(--toast-height, 0px) + min(16px, var(--toast-height, 0px)))',
})
