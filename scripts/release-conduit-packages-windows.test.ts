// oxlint-disable no-template-curly-in-string -- NSIS writes its defines like that
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { version } from './release-conduit-packages-utils.ts'
import { checkLog, checkTemporary, compilerArgs, makeInstaller, withNsis } from './release-conduit-packages-windows.ts'

/** Without its comments. Git gives it CRLF on Windows. */
const source = readFileSync(join(import.meta.dir, '../conduit/nsis/installer.nsi'), 'utf8')
  .replaceAll('\r', '')
  .replaceAll(/^\s*;.*\n/gm, '')

function block(start: string, end: string): string {
  const from = source.indexOf(`\n${start}\n`)

  expect(from).not.toBe(-1)

  return source.slice(from, source.indexOf(`\n${end}\n`, from))
}

/** As 7-Zip lists them on Windows */
function list(names: string[]): string {
  return names
    .map((name) => {
      return `Path = ${name}\r\nSize = 1\r\n`
    })
    .join('\r\n')
}

function inOrder(text: string, parts: string[]): void {
  const places = parts.map((part) => {
    return text.indexOf(part)
  })

  expect(places).not.toContain(-1)

  expect(places).toEqual(
    places.toSorted((left, right) => {
      return left - right
    }),
  )
}

/** What `makensis` says with `/V4`, by its sources: synthetic until a workflow compiles it */
const refusal = `!insertmacro: RefuseOlderThan
GetWinVer: $WindowsBuild=Build
IntCmpU $WindowsBuild:17763 equal=supported, < , > supported
IntCmp $PassiveMode:1 equal=refuse, < , >\x20
MessageBox: 16: "Shoma Conduit needs Windows 10 version 1809 or later. Nothing has changed on this computer."
SetErrorLevel: 1150
Quit
!insertmacro: end of RefuseOlderThan
`
const log = `MakeNSIS v3.13 - Copyright 1999-2026 Contributors
Function: ".onInit"
FunctionEnd
Function: "RefuseOldWindows"
${refusal}FunctionEnd
Section: ""
${refusal}SectionEnd
Section: "Install"
SectionEnd
`

describe('makensis', () => {
  test('gets whole paths, with their spaces, and the names that 0.3.0 has', () => {
    const [executable, installer] = [join('some directory', 'conduit.exe'), join('other directory', 'setup.exe')]
    const args = compilerArgs(executable, 1025, installer)

    expect(args.slice(0, -1).join('\n')).toBe(
      [
        '/NOCONFIG',
        '/INPUTCHARSET\nUTF8',
        '/OUTPUTCHARSET\nUTF8',
        '/V4',
        '/WX',
        '/DBUNDLEID=com.shoma.conduit',
        `/DEXECUTABLE=${resolve(executable)}`,
        `/DOUTFILE=${resolve(installer)}`,
        '/DPRODUCTNAME=Shoma Conduit',
        '/DPUBLISHER=shoma',
        '/DSIZE=2',
        `/DVERSION=${version}`,
      ].join('\n'),
    )

    expect(existsSync(args.at(-1) ?? '')).toBe(true)
  })

  test('has to be the one of 3.13, by its whole path, and nothing is made with another', () => {
    const directory = mkdtempSync(join(tmpdir(), 'conduit packages windows '))
    const executable = join(directory, 'conduit.exe')
    const bundle = join(directory, 'bundle')

    try {
      writeFileSync(executable, 'MZ')

      for (const [makensis, error] of [
        ['makensis', "isn't the whole path"],
        // Any other program
        [process.execPath, "isn't NSIS v3.13"],
        [join(directory, 'makensis.exe'), 'makensis.exe'],
      ] as const) {
        expect(() => {
          makeInstaller(executable, bundle, makensis)
        }).toThrow(error)
      }

      expect(existsSync(bundle)).toBe(false)
    } finally {
      rmSync(directory, { recursive: true })
    }
  })

  test('only comes from the official file, and nothing of another is unpacked', () => {
    const directory = mkdtempSync(join(tmpdir(), 'conduit packages windows '))
    const zip = join(directory, 'nsis-3.13.zip')
    let used = false

    try {
      for (const error of ['ENOENT', "isn't the official NSIS v3.13"]) {
        expect(() => {
          withNsis(zip, () => {
            used = true
          })
        }).toThrow(error)

        writeFileSync(zip, 'another')
      }

      expect(used).toBe(false)
    } finally {
      rmSync(directory, { recursive: true })
    }
  })

  test('says that the installer refuses an old Windows, and has nothing of WebView2 or Tauri', () => {
    checkLog(log)
    checkLog(log.replaceAll('\n', '\r\n'))

    for (const [wrong, error] of [
      [log.replace('v3.13', 'v3.12'), 'MakeNSIS v3.12 compiled it'],
      [log.replace('17763', '17762'), "doesn't refuse it"],
      [`${log}ReadRegStr $R0 HKLM\\EdgeUpdate\\pv\n`, 'something of WebView2'],
      [`${log}File: "nsis_tauri_utils.dll"\n`, "isn't its own"],
      [`${log}Plugin command: download https://example.com/a.exe a.exe\n`, 'something of WebView2'],
    ] as const) {
      expect(() => {
        checkLog(wrong)
      }).toThrow(error)
    }
  })

  test("puts in it exactly NSIS's own temporary files", () => {
    const paths = [
      '$PLUGINSDIR/System.dll',
      String.raw`$PLUGINSDIR\nsDialogs.dll`,
      '$PLUGINSDIR/modern-wizard.bmp',
      'conduit.exe',
    ]

    checkTemporary(list(paths))

    for (const wrong of [
      paths.slice(1),
      [...paths, '$PLUGINSDIR/nsis_tauri_utils.dll'],
      [...paths, '$PLUGINSDIR/NSISdl.dll'],
    ]) {
      expect(() => {
        checkTemporary(list(wrong))
      }).toThrow('unpacks for itself')
    }
  })
})

/** What must not be lost as it's edited. It says what's written, not what a Windows does with it. */
describe('installer.nsi', () => {
  const install = block('Section Install', 'SectionEnd')
  const uninstall = block('Section Uninstall', 'SectionEnd')

  test("looks at nobody else's permissions, and touches nothing of the whole computer", () => {
    expect(source).not.toMatch(/token|CreateProcess|OpenProcess|GetShellWindow|runas|privilege|HKLM|SHCTX|nsis_tauri_utils/i)
    expect(source.match(/\bExec\w*/g)).toEqual(['ExecShell', 'ExecWait'])
  })

  test('with permissions of an administrator, only installs for who has the session, and never opens Conduit', () => {
    const refuse = block('Function ${UN}RefuseOtherAccount', 'FunctionEnd')

    inOrder(refuse, [
      'IsUserAnAdmin',
      '${If} $0 == 0\n    Return',
      'StrCpy $IsAdministrator 1',
      // Without an answer it isn't the same one
      '${If} $2 != ""\n  ${AndIf} $3 != ""\n  ${AndIf} $1 == "$2\\$3"\n    Return',
      'SetErrorLevel 5\n  Quit',
    ])

    inOrder(install, ['Call RefuseOtherAccount', '!insertmacro WaitUntilClosed', 'SetOutPath'])
    // After an old Windows, and before the page that can uninstall
    inOrder(source, ['!insertmacro NSIS_HOOK_PREFINISHPAGE', 'Section Install'])
    inOrder(source, ['PRE BeforePages\n!insertmacro MUI_PAGE_WELCOME', 'Page custom ShowExisting'])
    inOrder(block('Function BeforePages', 'FunctionEnd'), ['Call RefuseOtherAccount', 'Call SkipIfPassive'])
    // Whoever asks for it: `/R` or the last page, which doesn't offer it either
    inOrder(block('Function OpenConduit', 'FunctionEnd'), ['${If} $IsAdministrator = 1', 'Return\n  ${EndIf}', 'ExecShell'])
    expect(source).toContain('SHOW HideRunIfAdministrator\n!insertmacro MUI_PAGE_FINISH')
    expect(block('Function HideRunIfAdministrator', 'FunctionEnd')).toContain('${BM_SETCHECK} ${BST_UNCHECKED}')
  })

  test('never uninstalls to install or to update, nor makes the shortcuts again', () => {
    inOrder(block('Function ShowExisting', 'FunctionEnd'), [
      '${If} $PassiveMode = 1\n  ${OrIf} $UpdateMode = 1\n  ${OrIf} $Installed == ""\n  ${OrIf} $Installed == "?"\n    Abort',
      'nsDialogs::Create',
    ])

    expect(source.match(/LeaveExisting/g)).toHaveLength(2)

    inOrder(install, ['${If} $HadUninstallString = 1', 'StrCpy $NoShortcutMode 1', 'Call CreateOwnShortcut'])
    expect(install).not.toContain(String.raw`CurrentVersion\Run`)
  })

  test('only uninstalls if it was chosen, without permissions of an administrator, and then ends', () => {
    const leave = block('Function LeaveExisting', 'FunctionEnd')

    inOrder(leave, [
      '${NSD_GetState} $SecondOption $SecondWasChosen\n  ${If} $SecondWasChosen <> 1\n    Return',
      '${If} $IsAdministrator = 1\n    MessageBox',
      'Abort\n  ${EndIf}',
      String.raw`ExecWait '"$Installed\uninstall.exe" _?=$Installed' $ExitCode`,
      '${If} $ExitCode <> 0\n  ${OrIf} ${FileExists} "$Installed\\${EXE}"',
      'MB_ICONEXCLAMATION "Unable to uninstall!"\n    ${EndIf}\n    Abort',
    ])

    // Nothing after it goes on to install
    expect(leave.match(/\bReturn\b/g)).toHaveLength(1)
    expect(leave).toEndWith('\n  Quit')
  })

  test('knows where Conduit is by two values, only if they agree, and not by the directory that is left', () => {
    const read = block('!macro ReadInstalled', '!macroend')

    inOrder(read, [
      'ReadRegStr $1 HKCU "${UNINSTKEY}" "InstallLocation"',
      'ReadRegStr $2 HKCU "${UNINSTKEY}" "UninstallString"',
      'StrCpy $Installed $1 -1 1',
      'StrCpy $Installed $2 -15 1',
      `\${AndIf} $1 != '"$Installed"'\n    StrCpy $Installed "?"`,
      `\${AndIf} $2 != '"$Installed\\uninstall.exe"'\n    StrCpy $Installed "?"`,
    ])

    // With only one, what's there may be anybody's
    expect(read).toEndWith(
      [
        '  ${ElseIf} $Installed != ""',
        '    ${If} $1 == ""',
        '    ${OrIf} $2 == ""',
        '      StrCpy $0 $Installed',
        '      StrCpy $Installed ""',
        '      ${If} ${FileExists} "$0\\${EXE}"',
        String.raw`      ${'${OrIf} ${FileExists}'} "$0\uninstall.exe"`,
        '        StrCpy $Installed "?"',
        '      ${EndIf}',
        '    ${EndIf}',
        '  ${EndIf}',
      ].join('\n'),
    )

    expect(String.raw`\uninstall.exe"`).toHaveLength(15)
    expect(read).not.toContain('PRODUCTKEY')

    inOrder(block('Function un.onInit', 'FunctionEnd'), [
      'UseUserRegistry',
      'Call un.RefuseOtherAccount',
      '!insertmacro ReadInstalled\n  !insertmacro IsInstalledIn $INSTDIR\n  ${If} $0 <> 1',
      'Quit',
    ])
  })

  test("neither offers to uninstall, runs, closes nor writes anything if it can't be told whose the files are", () => {
    // Before the page that runs the uninstaller there is
    inOrder(block('Function ShowExisting', 'FunctionEnd'), [
      '!insertmacro ReadInstalled',
      '${OrIf} $Installed == "?"\n    Abort',
      'nsDialogs::Create',
    ])

    // `?` is no directory, so an uninstaller refuses it too
    expect(block('Function un.onInit', 'FunctionEnd')).toContain(
      '!insertmacro ReadInstalled\n  !insertmacro IsInstalledIn $INSTDIR\n  ${If} $0 <> 1\n    MessageBox',
    )

    const before = install.slice(0, install.indexOf('  ${If} $Installed == "?"\n    !insertmacro Stop'))

    expect(before).toContain('!insertmacro ReadInstalled')
    expect(before).not.toMatch(/WaitUntilClosed|SetOutPath|Exec|Write|Delete|Rename/)
  })

  test('keeps the directory of the Conduit there is, and only lets choose it for a new one', () => {
    // `/D=` stays, for the section to refuse it. The one that was uninstalled is only an offer.
    inOrder(block('Function .onInit', 'FunctionEnd'), [
      '${If} $INSTDIR == "${NO_DIRECTORY}"',
      'ReadRegStr $0 HKCU "${PRODUCTKEY}" ""',
      'StrCpy $INSTDIR $0',
      '!insertmacro ReadInstalled\n    ${If} $Installed != ""\n      StrCpy $INSTDIR $Installed',
    ])

    expect(block('Function SkipDirectory', 'FunctionEnd')).toContain('${If} $Installed != ""\n    Abort')
  })

  test("stops before it changes anything if there's another Conduit, or files that may not be its own", () => {
    inOrder(install, [
      '!insertmacro EachValue SaveValue\n  !insertmacro ReadInstalled\n  ${If} $Installed == "?"\n    !insertmacro Stop',
      '!insertmacro IsInstalledIn $INSTDIR\n  ${If} $0 <> 1\n  ${AndIf} $Installed != ""\n    !insertmacro Stop',
      '!insertmacro StopIfUnknown $INSTDIR',
      '!insertmacro StopIfUnknown $OldDirectory',
      '!insertmacro WaitUntilClosed',
      'SetOutPath',
    ])

    inOrder(block('!macro StopIfUnknown DIRECTORY', '!macroend'), [
      '!insertmacro IsInstalledIn ${DIRECTORY}\n  ${If} $0 <> 1',
      '${If} ${FileExists} "${DIRECTORY}\\${EXE}"\n    ${OrIf} ${FileExists} "${DIRECTORY}\\uninstall.exe"\n      !insertmacro Stop',
    ])
  })

  test("tells a value that isn't there from one that it can't read or is of another type", () => {
    expect(block('!macro QueryValue KEY NAME', '!macroend')).toContain('RegGetValueW(p 0x80000001,')

    inOrder(block('!macro SaveValue ID KIND KEY NAME DATA', '!macroend'), [
      'StrCpy $Had${ID} 0',
      '${If} $0 != 2\n    StrCpy $Had${ID} 1',
      '${If} ${Errors}\n    ${OrIf} $0 != 0\n    ${OrIf} $1 != ${TYPE_${KIND}}\n      !insertmacro Stop',
    ])

    // What's left after it's deleted, not what `DeleteRegValue` says
    for (const macro of ['PutBackValue', 'DeleteValue']) {
      expect(block(`!macro ${macro} ID KIND KEY NAME DATA`, '!macroend')).toMatch(
        /DeleteRegValue .*\n(?: +;.*\n)*(?: +ClearErrors\n)? +!insertmacro QueryValue .*\n(?: +ClearErrors\n)? +\$\{If\} \$0 != 2\n/,
      )
    }
  })

  test('only moves the previous files to a directory of this run, and uses none of another', () => {
    const apart = block('Function SetApart', 'FunctionEnd')

    expect(source).not.toContain('.old')
    // It's made once, and nothing looks for others
    expect(source.match(/.*\$Backup "?\$INSTDIR.*/g)).toEqual(['  GetTempFileName $Backup "$INSTDIR"'])
    expect(source).not.toMatch(/FindFirst|StrCpy \$Backup|RMDir \/r "?\$(?:Backup|INSTDIR)/)

    inOrder(apart, [
      'Rename "$INSTDIR\\${EXE}"',
      String.raw`Rename "$INSTDIR\uninstall.exe"`,
      'StopIfErrors "Failed to replace',
      '$IsWriting 1',
    ])

    // What wasn't moved is only deleted if this run wrote it
    expect(block('!macro PutBackFile FILE', '!macroend')).toContain('${ElseIf} $IsWriting = 1\n    Delete "$INSTDIR\\${FILE}"')
  })

  test('puts back the files and all that it writes in the registry if a step fails, or says that it could not', () => {
    const back = block('Function PutBack', 'FunctionEnd')

    inOrder(install, [
      '!insertmacro EachValue SaveValue',
      'StrCpy $IsReplacing 1',
      // If it's cut, the next run knows whose the files are
      '!insertmacro EachValue WriteValue',
      'Call SetApart',
      'File "/oname=${EXE}"',
      'WriteUninstaller',
      '!insertmacro StopIfErrors "Failed to write the uninstaller',
      'StrCpy $IsReplacing 0',
      'Delete "$Backup\\${EXE}"',
    ])

    // Only the values of the list, which has them all, and first the two that `ReadInstalled` reads
    expect(source.match(/^ *WriteReg.*/gm)).toHaveLength(2)

    expect(
      [...block('!macro EachValue DO', '!macroend').matchAll(/\$\{DO\} (?<id>\w+)/g)].map(({ groups }) => {
        return groups?.id
      }),
    ).toEqual([
      'InstallLocation',
      'UninstallString',
      'Directory',
      'MainBinaryName',
      'DisplayName',
      'DisplayIcon',
      'Publisher',
      'NoModify',
      'NoRepair',
      'EstimatedSize',
      'DisplayVersion',
    ])

    expect(block('!macro WriteValue ID KIND KEY NAME DATA', '!macroend')).toContain('!insertmacro StopIfErrors')

    inOrder(back, [
      'PutBackFile "${EXE}"',
      'PutBackFile "uninstall.exe"',
      '${If} $PutBackFailed <> 1\n    !insertmacro EachValue PutBackValue',
      '$PutBackFailed = 1',
      'MessageBox',
    ])

    for (const macro of ['!macro PutBackFile FILE', '!macro PutBackValue ID KIND KEY NAME DATA']) {
      expect(block(macro, '!macroend')).toContain('${If} ${Errors}\n    StrCpy $PutBackFailed 1')
    }

    expect(source).toContain('\nAllowSkipFiles off\n')
    expect(block('Function .onInstFailed', 'FunctionEnd')).toContain('Call PutBack')
  })

  test('closes no program: it waits for Conduit to end, or asks, and goes on only once nobody uses it', () => {
    expect(source).not.toMatch(/RestartManager|Rm[A-Z]\w+|TerminateProcess|taskkill|WM_CLOSE/)

    inOrder(block('!macro WaitUntilClosed', '!macroend'), [
      'ClearErrors\n      FileOpen $0 "$INSTDIR\\${EXE}" a\n      ${IfNot} ${Errors}\n        FileClose $0\n        ${ExitDo}',
      '${If} $UpdateMode = 1\n      ${AndIf} $1 < 20\n',
      'MB_RETRYCANCEL',
      '/SD IDCANCEL IDRETRY`\n      ${Else}\n        !insertmacro Stop',
    ])
  })

  test('says how to quit Conduit with the words of its tray', () => {
    const readTrayQuit = (locale: 'en' | 'es') => {
      const catalog = readFileSync(join(import.meta.dir, `../conduit/locales/${locale}/main.ftl`), 'utf8')
      const match = /^tray-quit\s*=\s*(?<text>.+)$/m.exec(catalog)

      return match?.groups?.text?.trim()
    }
    const english = readTrayQuit('en')
    const spanish = readTrayQuit('es')

    expect(english).toBeTruthy()
    expect(spanish).toBeTruthy()
    expect(source).toContain(`right-click its icon next to the clock and choose ${english} (${spanish} in Spanish)"`)
    // For whoever can answer, and for `/S`
    expect(block('!macro WaitUntilClosed', '!macroend').match(/\$\{HOW_TO_QUIT\}/g)).toHaveLength(2)
  })

  test("doesn't take as open a Conduit that didn't open", () => {
    expect(block('Function OpenConduit', 'FunctionEnd')).toMatch(
      /ExecShell .*\n +\$\{If\} \$\{Errors\}\n +MessageBox.*\n +SetErrorLevel 2\n/,
    )
  })

  test('uninstalls nothing else if Conduit is still there, can be tried again until the end, and never deletes what it keeps', () => {
    inOrder(uninstall, [
      '!insertmacro WaitUntilClosed',
      'Delete "$INSTDIR\\${EXE}"',
      '!insertmacro StopIfErrors "Failed to delete ${PRODUCTNAME}',
      'DeleteRegValue',
      'RMDir /r',
      '!insertmacro Stop "Some of the data',
      String.raw`Delete "$INSTDIR\uninstall.exe"`,
      '!insertmacro StopIfErrors "Failed to delete $INSTDIR',
      // Files that nobody has registered would be taken as somebody else's
      '!insertmacro EachValue DeleteValue',
      'DeleteRegValue HKCU "${PRODUCTKEY}" ""',
    ])

    // What isn't Conduit's stays in the registry too
    expect(source.match(/DeleteRegKey (?!\/ifempty ).*/g)).toBeNull()

    expect(source.match(/RMDir \/r .*/g)).toEqual(['RMDir /r "$APPDATA\\${BUNDLEID}"', 'RMDir /r "$LOCALAPPDATA\\${BUNDLEID}"'])
  })

  test('gives Conduit its arguments as they came, and not as `GetOptions` would', () => {
    expect(source).toContain('ExecShell "open" "$INSTDIR\\${EXE}" "$R0"')
    expect(source).toContain('${GetOptions} $CMDLINE "/R" $0')
    expect(source).not.toMatch(/GetOptions\} .*ARGS/)
    // Both updaters give it last, and what it skips is that and a space
    inOrder(block('Function ReadArguments', 'FunctionEnd'), ['" /ARGS"', 'IntOp $0 $0 + 7', 'StrCpy $R0 $CMDLINE "" $0'])
  })
})
