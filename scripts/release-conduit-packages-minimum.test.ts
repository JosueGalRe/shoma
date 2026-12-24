import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import config from '../conduit/src-tauri/tauri.conf.json'

import { checkMinimumWindows, checkNoWebview } from './release-conduit-packages-minimum.ts'

// Git gives it CRLF on Windows
const hook = readFileSync(join(import.meta.dir, '../conduit/src-tauri/nsis/minimum-windows.nsh'), 'utf8').replaceAll('\r', '')

interface Block {
  readonly name: string
  readonly code: string[]
}

/** The functions and sections of the hook, in order, once its macros are in place */
function expand(source: string): Block[] {
  const macros = new Map<string, { code: string[]; parameters: string[] }>()

  for (const { groups } of source.matchAll(/^!macro (?<name>\w+)(?<parameters>.*)\n(?<body>[\s\S]*?)^!macroend$/gm)) {
    const { body = '', name = '', parameters = '' } = groups ?? {}
    const code = body
      .split('\n')
      .map((line) => {
        return line.trim()
      })
      .filter((line) => {
        return line !== '' && !line.startsWith(';')
      })

    macros.set(name, { code, parameters: parameters.split(' ').filter(Boolean) })
  }

  const insert = (name: string, values: string[]): string[] => {
    const { code, parameters } = macros.get(name) ?? { code: [], parameters: [] }

    return code.flatMap((line) => {
      const text = parameters.reduce(
        (result, parameter, index) => {
          return result.replaceAll(`\${${parameter}}`, values[index] ?? '')
        },
        line.replaceAll(`\${PRODUCTNAME}`, config.productName),
      )
      const [command, macro = '', ...rest] = text.split(' ')

      return command === '!insertmacro' ? insert(macro, rest) : [text]
    })
  }

  const blocks: Block[] = []

  for (const line of insert('NSIS_HOOK_PREFINISHPAGE', [])) {
    if (/^(?:Function|Section)\b/.test(line)) {
      blocks.push({ code: [], name: line })
    } else if (!/^(?:Function|Section)End$/.test(line)) {
      blocks.at(-1)?.code.push(line)
    }
  }

  return blocks
}

/** What `makensis` does with one of them in a computer: how it ends, if it does, and whether it waits for an answer */
function run(code: string[], { build, passive, silent }: { build: number; passive: boolean; silent: boolean }): object {
  const variables: Record<string, string> = { $PassiveMode: passive ? '1' : '' }
  let [asks, level, at] = [false, -1, 0]

  while (at < code.length) {
    const [command = '', first = '', second = '', ...jumps] = (code[at] ?? '').match(/"[^"]*"|\S+/g) ?? []

    at += 1

    if (command === 'GetWinVer') {
      variables[first] = String(build)
    } else if (command === 'IntCmp' || command === 'IntCmpU') {
      const difference = Number(variables[first] ?? '') - Number(second)
      const [equal = '', less = '', more = ''] = jumps
      const label = [less, equal, more][Math.sign(difference) + 1] ?? ''

      if (!['', '""', '0'].includes(label)) {
        at = code.indexOf(`${label}:`)
        expect(at).not.toBe(-1)
      }
    } else if (command === 'MessageBox') {
      asks ||= !(silent && jumps.join(' ') === '/SD IDOK')
    } else if (command === 'SetErrorLevel') {
      level = Number(first)
    } else if (command === 'Quit') {
      return { asks, exit: level }
    } else {
      expect(command).toEndWith(':')
    }
  }

  return { asks, exit: null }
}

/** Without a window NSIS only runs the sections, and with one it runs `.onGUIInit` before any page */
const routes = {
  manual: { block: 'Function RefuseOldWindows', passive: false, silent: false },
  silent: { block: 'Section', passive: false, silent: true },
  'silent, with /P': { block: 'Section', passive: true, silent: true },
  update: { block: 'Function RefuseOldWindows', passive: true, silent: false },
}

function outcomes(source: string): Record<string, object> {
  const blocks = expand(source)

  return Object.fromEntries(
    Object.entries(routes).flatMap(([route, { block, ...how }]) => {
      return [9600, 17_762, 17_763, 19_045, 22_631].map((build) => {
        const code =
          blocks.find(({ name }) => {
            return name === block
          })?.code ?? []

        return [`${route} ${build}`, run(code, { build, ...how })]
      })
    }),
  )
}

const goesOn = { asks: false, exit: null }
const expected = Object.fromEntries(
  Object.keys(routes).flatMap((route) => {
    const refused = { asks: route === 'manual', exit: 1150 }

    return [
      [`${route} 9600`, refused],
      [`${route} 17762`, refused],
      [`${route} 17763`, goesOn],
      [`${route} 19045`, goesOn],
      [`${route} 22631`, goesOn],
    ]
  }),
)

describe('an old Windows', () => {
  test('is refused by hand, in an update and silently, and only by hand does it ask for an answer', () => {
    expect(outcomes(hook)).toEqual(expected)
    expect(hook).toContain('\n!define MUI_CUSTOMFUNCTION_GUIINIT RefuseOldWindows\n')
  })

  test('would not be with another hook', () => {
    for (const [from, to] of [
      ['RefuseOlderThan 17763', 'RefuseOlderThan 17762'],
      ['RefuseOlderThan 17763', 'RefuseOlderThan 17764'],
      ['supported "" supported', 'supported supported supported'],
      ['supported "" supported', '"" "" supported'],
      ['  Quit\n', ''],
      ['  SetErrorLevel 1150\n', ''],
      ['  SetErrorLevel 1150\n  Quit\n', '  Quit\n  SetErrorLevel 1150\n'],
      ['  IntCmp $PassiveMode 1 refuse\n', ''],
      [' /SD IDOK', ''],
      ['  Quit\n  supported:\n', '  supported:\n  Quit\n'],
      ['  Section\n    !insertmacro RefuseOlderThan 17763\n  SectionEnd\n', ''],
    ] as const) {
      expect(hook).toContain(from)
      expect(outcomes(hook.replaceAll(from, to))).not.toEqual(expected)
    }
  })
})

/**
 * What `makensis` 3.13 says with `-V4` of each block, by its sources (`script.cpp` and `scriptpp.cpp`), written apart from
 * the check. It's synthetic until the workflow has compiled the first installer.
 */
const said = `!insertmacro: RefuseOlderThan
GetWinVer: $WindowsBuild=Build
IntCmpU $WindowsBuild:17763 equal=supported, < , > supported
IntCmp $PassiveMode:1 equal=refuse, < , >\x20
MessageBox: 16: "Shoma Conduit needs Windows 10 version 1809 or later. Nothing has changed on this computer."
SetErrorLevel: 1150
Quit
!insertmacro: end of RefuseOlderThan
`
const refusal = `Function: "RefuseOldWindows"\n${said}FunctionEnd\n`
const first = `Section: ""\n${said}SectionEnd\n`
const banner = 'MakeNSIS v3.13 - Copyright 1999-2026 Contributors\n'
const onInit = String.raw`Function: ".onInit"
StrCpy $PassiveMode "1" () ()
ReadRegStr $R0 SHCTX\a\b
FunctionEnd
`
const install = 'Section: "Install"\nSetOutPath: "$INSTDIR"\nSectionEnd\n'
const log = `${banner}!insertmacro: NSIS_HOOK_PREFINISHPAGE
${refusal}${first}!insertmacro: end of NSIS_HOOK_PREFINISHPAGE
${onInit}${install}
1 warning:
  6010: install function "Skip" not referenced - zeroing code (0-1) out
`

/** With either line end, which must make no difference */
function errorsOf(text: string): string[] {
  return [text, text.replaceAll('\n', '\r\n')].map((lines) => {
    try {
      return checkMinimumWindows(lines)
    } catch (error) {
      return String(error).replaceAll('\r', '')
    }
  })
}

describe('the installer', () => {
  test('refuses it first', () => {
    expect(errorsOf(log)).toEqual(['MakeNSIS v3.13', 'MakeNSIS v3.13'])
  })

  test("doesn't pass if something goes before, or the refusal isn't there, whole and called", () => {
    for (const [error, wrong] of [
      ["doesn't say which makensis", ''],
      ["doesn't say which makensis", log.replace(banner, '')],
      ["doesn't say which makensis", log.replace('v3.13 ', '')],
      ['there isn\'t one Function: "RefuseOldWindows"', log.replace(refusal, '')],
      ['there isn\'t one Function: "RefuseOldWindows"', log + refusal],
      ['there isn\'t one Function: ".onInit"', log.replace(onInit, '')],
      ['the first section is another one: Section: "Install"', log.replace(first, '')],
      ['the first section is another one: Section: "Install"', log.replace(install, '').replace(first, install + first)],
      ['the first section is another one: Section: "WebView2"', log.replace('Section: ""', 'Section: "WebView2"')],
      ["the first section doesn't refuse it", log.replace('Section: ""', 'Section: ""\nSetOutPath: "$INSTDIR"')],
      ["the first section doesn't refuse it", log.replace(first, first.replace('Quit\n', ''))],
      ["the first section doesn't refuse it", log.replace(first, first.replace('SectionEnd', 'Delete: "a"\nSectionEnd'))],
      ["the function doesn't refuse it", log.replace('17763', '17762')],
      ["the function doesn't refuse it", log.replace('1150', '0')],
      ["the function doesn't refuse it", log.replace('SetErrorLevel: 1150\nQuit', 'Quit\nSetErrorLevel: 1150')],
      ['may not refuse it with a window:   6010', log.replace('"Skip"', '"RefuseOldWindows"')],
      ['may not refuse it', `${log}warning 6000: unknown variable/constant "PassiveMode" detected, ignoring\n`],
      ...[
        String.raw`Delete: "$INSTDIR\a"`,
        'ExecWait: "a" (->)',
        String.raw`WriteRegStr: SHCTX\a\b=c`,
        'SetOutPath: "$INSTDIR"',
      ].map((line) => {
        return ['the installer changes something', log.replace('StrCpy $PassiveMode', `${line}\nStrCpy $PassiveMode`)] as const
      }),
    ] as const) {
      expect(wrong).not.toBe(log)

      for (const found of errorsOf(wrong)) {
        expect(found).toContain(error)
      }
    }
  })

  test("doesn't pass without any one of its lines, with one twice or with another among them", () => {
    const lines = said.trimEnd().split('\n')

    for (const [index, line] of lines.entries()) {
      for (const change of [
        [],
        [line, line],
        [line, 'Nop'],
        [line, '!insertmacro: Another'],
        [line.replace('RefuseOlderThan', 'Another').replace(/^[A-Z]/, 'X')],
      ]) {
        const wrong = lines.toSpliced(index, 1, ...change).join('\n')

        for (const [block, what] of [
          [refusal, 'the function'],
          [first, 'the first section'],
        ] as const) {
          for (const found of errorsOf(log.replace(block, block.replace(said, `${wrong}\n`)))) {
            expect(found).toContain(`${what} doesn't refuse it`)
          }
        }
      }
    }
  })

  test("doesn't take a block that doesn't end, nor the end of another one as its own", () => {
    for (const [block, start, end, next] of [
      [refusal, 'Function: "RefuseOldWindows"', 'FunctionEnd', 'Section: ""'],
      [first, 'Section: ""', 'SectionEnd', 'Function: ".onInit"'],
      [onInit, 'Function: ".onInit"', 'FunctionEnd', 'Section: "Install"'],
    ] as const) {
      const open = block.replace(`${end}\n`, '')
      const other = end === 'FunctionEnd' ? 'SectionEnd' : 'FunctionEnd'
      const error = `${start} has no ${end} of its own: `

      for (const [wrong, found] of [
        [log.replace(block, open), next],
        [log.replace(block, `${open}${other}\n`), other],
      ] as const) {
        expect(errorsOf(wrong)).toEqual([`Error: ${error}${found}`, `Error: ${error}${found}`])
      }

      // Cut anywhere in the last one, where the others are whole
      const before = log.replace(block, '').replace(install, '')

      if (block === onInit) {
        for (const length of [start.length + 1, open.length, open.length + end.length - 1]) {
          for (const found of errorsOf(before.replace(/\n1 warning:[^]*$/, '') + block.slice(0, length))) {
            expect(found).toContain(`${error}the log ends`)
          }
        }
      }
    }
  })
})

function webviewErrorsOf(text: string): string[] {
  return [text, text.replaceAll('\n', '\r\n')].map((lines) => {
    try {
      checkNoWebview(lines)

      return ''
    } catch (error) {
      return String(error)
    }
  })
}

describe('WebView2', () => {
  // What's left in the template without an install mode, by `webview2.nsh` of tauri-bundler 2.11.0. Also synthetic.
  const looks = String.raw`Section: "WebView2"
StrCpy $Webview2DownloadResult "" () ()
!insertmacro: _RunningX64
ReadRegStr $Webview2Version HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226}\pv
StrCmp "$Webview2Version" "" equal=, nonequal=_LogicLib_Else_1
IntCmp $UpdateMode:1 equal=_LogicLib_Else_2, < , >
SectionEnd
`
  // As the first installer's log has them, with fewer plugins and other paths
  const catalog = String.raw`Processing default plugins: "C:\NSIS\Plugins\x86-unicode\*.dll"
 + Math::Script
 + NSISdl::download
 + NSISdl::download_quiet
 + nsDialogs::Create
`
  const plugins = String.raw`${catalog}
!define: "MUI_INSERT_NSISCONF"=""

Processing script file: "C:\conduit\installer.nsi" (UTF8)
Processing default plugins: "C:\NSIS\Plugins\x86-unicode\*.dll"

!addplugindir: "C:\nsis_tauri_utils\x86-unicode"
 + nsis_tauri_utils::RunAsUser
`
  const template = log
    .replace(banner, () => {
      return `${banner}${plugins}`
    })
    .replace(install, looks + install)

  test('is only looked for in the registry', () => {
    expect(webviewErrorsOf(template)).toEqual(['', ''])
    expect(webviewErrorsOf(log)).toEqual(['', ''])
    expect(errorsOf(template)).toEqual(['MakeNSIS v3.13', 'MakeNSIS v3.13'])
  })

  test('is not downloaded, unpacked, run or updated, wherever that is', () => {
    const setup = String.raw`$TEMP\MicrosoftEdgeWebview2Setup.exe`

    for (const line of [
      `Delete: "${setup}"`,
      `File: "MicrosoftEdgeWebview2Setup.exe"->"${setup}"`,
      String.raw`File: "NSISdl.dll"->"$PLUGINSDIR\NSISdl.dll"`,
      String.raw`File: "NSISdl.dll"->"$PLUGINSDIR\NSISdl.dll" 15360 bytes`,
      // How a call is said, without its plugin
      'Plugin command: download https://example.com/setup.exe setup.exe',
      'Plugin command: download_quiet https://example.com/setup.exe setup.exe',
      `Plugin command: NSISdl::download https://go.microsoft.com/fwlink/p/?LinkId=2124703 ${setup}`,
      'ExecWait: "$Webview2InstallerPath /silent /install" (->$Webview2InstallExitCode)',
      'ExecWait: ""$EdgeUpdatePath" /install appguid={F3017226}&needsadmin=true" (->$Webview2InstallExitCode)',
      'File: "WebView2Loader.dll"',
    ]) {
      for (const wrong of [
        template.replace('SectionEnd\nSection: "Install"', `${line}\nSectionEnd\nSection: "Install"`),
        template.replace('SetOutPath: "$INSTDIR"', () => {
          return `SetOutPath: "$INSTDIR"\n${line}`
        }),
      ]) {
        expect(wrong).not.toBe(template)

        for (const error of webviewErrorsOf(wrong)) {
          expect(error).toContain('WebView2')
        }
      }
    }

    // Only the first list, whole and as it's written, says what there is instead of what's used
    for (const [from, to] of [
      [' + NSISdl::download\n', ' - NSISdl::download\n'],
      [' + NSISdl::download\n', ' + NSISdl::download https://example.com/setup.exe\n'],
      [' + NSISdl::download\n', '\n + NSISdl::download\n'],
      [catalog, catalog.replace(/^.*\n/, '')],
      [catalog, catalog + catalog],
      [' + nsis_tauri_utils::RunAsUser\n', ' + NSISdl::download\n'],
      ['SetOutPath: "$INSTDIR"\n', 'SetOutPath: "$INSTDIR"\n + NSISdl::download\n'],
    ] as const) {
      const wrong = template.replace(from, () => {
        return to
      })

      expect(wrong).not.toBe(template)

      for (const error of webviewErrorsOf(wrong)) {
        expect(error).toContain('the installer brings WebView2: ')
      }
    }

    // In its section, nothing else either
    for (const line of ['ExecWait: "a" (->)', 'Exec: "a"', 'Abort: "a"', String.raw`WriteRegStr: SHCTX\a\b=c`, 'File: "a"']) {
      for (const error of webviewErrorsOf(
        template.replace(
          looks,
          looks.replace('SectionEnd', () => {
            return `${line}\nSectionEnd`
          }),
        ),
      )) {
        expect(error).toContain(`more than look for it: ${line}`)
      }
    }

    for (const error of webviewErrorsOf(template + looks)) {
      expect(error).toContain('more than one section')
    }

    for (const error of webviewErrorsOf(template.replace(looks, looks.replace('SectionEnd\n', '')))) {
      expect(error).toContain('has no SectionEnd of its own')
    }
  })
})
