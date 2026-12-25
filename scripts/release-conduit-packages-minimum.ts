/**
 * Whether the installer refuses an old Windows before it changes anything, and brings no WebView2, by what `makensis` said
 * as it compiled it (`/V4`): only the compiler knows what ended up in it. It doesn't run the installer. What
 * `minimum-windows.nsh` does on each Windows is in this script's test.
 */
import config from '../conduit/src-tauri/app.json'

import { check } from './release-conduit-packages-utils.ts'

/** All that's said between the start and the end of what refuses it. Labels aren't, but it doesn't compile without them. */
const refusal = [
  '!insertmacro: RefuseOlderThan',
  'GetWinVer: $WindowsBuild=Build',
  'IntCmpU $WindowsBuild:17763 equal=supported, < , > supported',
  'IntCmp $PassiveMode:1 equal=refuse, < , >',
  `MessageBox: 16: "${config.name} needs Windows 10 version 1809 or later. Nothing has changed on this computer."`,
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

/** Nothing names WebView2 or its updater, nor may anything download it, unpack it or run it with another name */
export function checkNoWebview(log: string): void {
  // `makensis` starts with a list of every plugin there is, as `+ NSISdl::download`. A call is said without its plugin.
  const catalog = /^Processing default plugins: ".+"\n(?:\+ \w+::\w+\n)*/m
  const brought = log
    .split('\n')
    .map((line) => {
      return line.trim()
    })
    .join('\n')
    .replace(catalog, '')
    .split('\n')
    .find((line) => {
      return /webview|EdgeUpdate|MicrosoftEdge\w*\.exe|go\.microsoft\.com|NSISdl::|^File: .*NSISdl|^Plugin command: download/i.test(
        line,
      )
    })

  check(brought === undefined, `the installer has something of WebView2: ${brought ?? ''}`)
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
