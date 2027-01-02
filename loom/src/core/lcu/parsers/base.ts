import { array, custom, type GenericSchema, type InferOutput, safeParse, unknown } from 'valibot'

import { createLogger } from '@/core/logger'

import { issuePaths, issues, type parserNames } from './diagnostics'

type ParserName = (typeof parserNames)[number]

const log = createLogger('parser')

export const finiteNumber = custom<number>((value) => {
  return typeof value === 'number' && Number.isFinite(value)
})
export const unknownArray = array(unknown())
export const unknownRecord = custom<Record<string, unknown>>((value) => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
})

export function parseOrNull<const TSchema extends GenericSchema>(
  schema: TSchema,
  content: unknown,
  parser?: ParserName,
): InferOutput<TSchema> | null {
  const parsed = safeParse(schema, content)

  if (parsed.success) {
    return parsed.output
  }

  if (content != null && log.enabled()) {
    log.warn('Validation failed', () => {
      const [issue] = parsed.issues
      const part = issue.path?.[0]
      const description = `invalid ${issue.type}`
      let issuePath = '$'

      // Record keys and Valibot messages may contain input. Only name declared schema fields.
      if (part?.type === 'array') {
        issuePath = '$[]'
      } else if (
        part?.type === 'object' &&
        'entries' in schema &&
        schema.entries &&
        typeof schema.entries === 'object' &&
        Object.hasOwn(schema.entries, part.key)
      ) {
        issuePath = `$.${part.key}`
      } else if (part) {
        issuePath = '$.*'
      }

      return {
        issue: issues.includes(description) ? description : 'invalid unknown',
        issuePath: issuePaths.includes(issuePath) ? issuePath : '$.*',
        parser: parser ?? schema.type,
      }
    })
  }

  return null
}

export function parseObjectOrNull<const TSchema extends GenericSchema>(
  schema: TSchema,
  content: unknown,
  parser?: ParserName,
): InferOutput<TSchema> | null {
  return parseOrNull(unknownRecord, content, parser) ? parseOrNull(schema, content, parser) : null
}
