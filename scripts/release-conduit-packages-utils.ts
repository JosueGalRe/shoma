/** What the scripts of the packages have in common. They only run what they're told, and give an error for anything else. */
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The only place with it, which is also what the executable says */
export const version = readVersion(readFileSync(join(import.meta.dir, '../conduit/src-tauri/Cargo.toml'), 'utf8'))

/** Three numbers, as the packages, the tags and `VIProductVersion` need it */
export function readVersion(toml: string): string {
  const own: unknown = Reflect.get(Object(Reflect.get(Bun.TOML.parse(toml), 'package')), 'version')

  check(typeof own === 'string' && /^\d+\.\d+\.\d+$/.test(own), `Cargo.toml has no version of three numbers: ${String(own)}`)

  return own
}

export function check(condition: boolean, error: string): asserts condition {
  if (!condition) {
    throw new Error(error)
  }
}

export function checkSame(found: string[], expected: string[], what: string): void {
  const [left, right] = [found.toSorted(), expected.toSorted()]

  check(Bun.deepEquals(left, right), `${what}: ${JSON.stringify(left)}. Expected: ${JSON.stringify(right)}`)
}

export function checkValues(json: string, expected: Record<string, boolean | string>, what: string): void {
  const values: unknown = JSON.parse(json)

  for (const [key, value] of Object.entries(expected)) {
    const found: unknown = typeof values === 'object' && values !== null ? Reflect.get(values, key) : undefined

    check(found === value, `${what}: ${key} is ${String(found)}, not ${String(value)}`)
  }
}

export function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function run(command: string, args: string[], env: Record<string, string> = {}): Buffer {
  const { exitCode, stderr, stdout } = Bun.spawnSync([command, ...args], { env: { ...process.env, ...env } })

  check(exitCode === 0, `${command} ended with ${exitCode}: ${stderr.toString()}`)

  return stdout
}

export function withDirectory(work: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'conduit-package-'))

  try {
    work(directory)
  } finally {
    rmSync(directory, { recursive: true })
  }
}
