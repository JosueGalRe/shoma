/**
 * Whether the installer refuses an old Windows before it changes anything, by what `makensis` said as it compiled it
 * (`-V4`, which is `tauri bundle -vv`): the template is Tauri's, and only the compiler knows where its hooks ended up. It
 * doesn't run the installer. What `minimum-windows.nsh` does on each Windows is in this script's test.
 *
 * `bun scripts/release-conduit-packages-minimum.ts <log>`
 */
import { readFileSync } from 'node:fs'

import config from '../conduit/src-tauri/tauri.conf.json'

/** All that's said between the start and the end of what refuses it. Labels aren't, but it doesn't compile without them. */
const refusal = [
  '!insertmacro: RefuseOlderThan',
  'GetWinVer: $WindowsBuild=Build',
  'IntCmpU $WindowsBuild:17763 equal=supported, < , > supported',
  'IntCmp $PassiveMode:1 equal=refuse, < , >',
  `MessageBox: 16: "${config.productName} needs Windows 10 version 1809 or later. Nothing has changed on this computer."`,
  'SetErrorLevel: 1150',
  'Quit',
  '!insertmacro: end of RefuseOlderThan',
]

/** Says which compiler it was */
export function checkMinimumWindows(log: string): string {
  const lines = log.split('\n').map((line) => {
    return line.trim()
  })

  const compiler = /MakeNSIS v\d\S*(?= - Copyright)/.exec(log)?.[0]

  check(compiler !== undefined, "it doesn't say which makensis it was")

  // With a window. What Modern UI compiles isn't said, but a function that nothing calls has a warning.
  checkRefusal(readBlock(lines, 'Function: "RefuseOldWindows"', 'FunctionEnd'), 'the function')

  const warning = /^.*\b\d{4}: .*"(?:PassiveMode|RefuseOldWindows|WindowsBuild)".*$/m.exec(log)

  check(warning === null, `the installer may not refuse it with a window: ${warning?.[0] ?? ''}`)

  // Silent
  const first = lines.find((line) => {
    return line.startsWith('Section:')
  })

  check(first === 'Section: ""', `the first section is another one: ${first ?? 'none'}`)
  checkRefusal(readBlock(lines, first, 'SectionEnd'), 'the first section')

  // Before both
  const change = readBlock(lines, 'Function: ".onInit"', 'FunctionEnd').find((line) => {
    return /^(?:CopyFiles|Create|Delete|Exec|File|RMDir|Rename|SetOutPath|Write)/i.test(line)
  })

  check(change === undefined, `the installer changes something before it knows the Windows: ${change ?? ''}`)

  return compiler
}

function readBlock(lines: string[], start: string, end: string): string[] {
  const from = lines.indexOf(start)

  check(from !== -1 && !lines.includes(start, from + 1), `there isn't one ${start}`)

  const rest = lines.slice(from + 1)
  // There's none inside another
  const to = rest.findIndex((line) => {
    return /^(?:Function|Section)(?:: "|End$)/.test(line)
  })

  check(rest[to] === end, `${start} has no ${end} of its own: ${rest[to] ?? 'the log ends'}`)

  return rest.slice(0, to)
}

function checkRefusal(found: string[], what: string): void {
  check(Bun.deepEquals(found, refusal), `${what} doesn't refuse it: ${JSON.stringify(found)}`)
}

function check(condition: boolean, error: string): asserts condition {
  if (!condition) {
    throw new Error(error)
  }
}

if (import.meta.main) {
  const [path, ...rest] = Bun.argv.slice(2)

  if (path === undefined || rest.length > 0) {
    console.error('usage: release-conduit-packages-minimum.ts <log>')
    process.exit(2)
  }

  console.log(`${checkMinimumWindows(readFileSync(path, 'utf8'))}: the installer refuses a Windows older than 10 1809 first`)
}
