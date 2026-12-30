import { object, optional, parse, string } from 'valibot'

const EnvSchema = object({
  VITE_LEYLINE_HTTP_BASE_URL: optional(string(), ''),
  VITE_LEYLINE_WS_BASE_URL: optional(string(), ''),
})

export const env = parse(EnvSchema, {
  VITE_LEYLINE_HTTP_BASE_URL: import.meta.env.VITE_LEYLINE_HTTP_BASE_URL,
  VITE_LEYLINE_WS_BASE_URL: import.meta.env.VITE_LEYLINE_WS_BASE_URL,
})
