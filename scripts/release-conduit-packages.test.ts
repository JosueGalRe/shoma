import {
  chmodSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'bun:test'

import config from '../conduit/src-tauri/app.json'

import { readVersion, version } from './release-conduit-packages-utils.ts'
import {
  checkApp,
  checkArchive,
  checkExecutable,
  checkMachO,
  checkNeeds,
  checkPackages,
  checkPayload,
  checkPe,
  checkVersions,
  handOver,
  packageNames,
  receive,
} from './release-conduit-packages.ts'
import { findUpdaterPackages } from './release-conduit-utils.ts'

const executable = Buffer.from('compiled and the rest')
const directories: string[] = []
/** 0100000c, in decimal: the formatter and the linter want other letters */
const arm64 = 16_777_228

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true })
  }
})

function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), 'conduit-packages-test-'))

  directories.push(directory)

  return directory
}

function digest(text: string): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex')
}

/** The same thing said by a job, but for these values */
function edit(said: string, values: object): string {
  return JSON.stringify({ ...JSON.parse(said), ...values })
}

/** It isn't received, with nothing left to sign */
function refuse(
  error: string,
  said: { macos: string | undefined; windows: string | undefined },
  { commit, downloads, tag }: { commit: string; downloads: string; tag: string },
): void {
  const directory = join(temporary(), 'signing')

  expect(() => {
    receive(said, downloads, { commit, directory, tag })
  }).toThrow(error)

  expect(existsSync(directory)).toBe(false)
}

test('the executable is the one that was compiled, to the last byte', () => {
  checkExecutable(Buffer.from(executable), executable)

  const other = Buffer.from(executable)

  other[0] = 0

  for (const wrong of [other, executable.subarray(1), Buffer.concat([executable, Buffer.alloc(1)]), Buffer.alloc(0)]) {
    expect(() => {
      checkExecutable(wrong, executable)
    }).toThrow('the package has the executable')
  }
})

function readConduit(path: string): string {
  return readFileSync(join(import.meta.dir, '../conduit/src-tauri', path), 'utf8')
}

test('Conduit has no webview, and is compiled for the macOS it says', () => {
  expect(readConduit('Cargo.lock')).not.toMatch(
    /^name = "(?:tauri|tauri-(?:build|codegen|macros|plugin.*|runtime.*|utils)|webview2.*|wry)"$/m,
  )

  expect(readConduit('Cargo.lock')).toContain('name = "tao"')

  expect(readConduit('.cargo/config.toml')).toContain(`MACOSX_DEPLOYMENT_TARGET = "${config.minimumMacos}"`)
  expect(config.minimumMacos).toBe('14.0')
})

test('the packages have the version that Cargo compiles, of three numbers', () => {
  expect(readVersion('[package]\nversion = "12.34.56"\n[dependencies]\nversion = "9"')).toBe('12.34.56')

  for (const wrong of [
    '',
    '[package]',
    '[package]\n[dependencies]\nversion = "1.2.3"',
    '[package]\nversion = "1.2"',
    '[package]\nversion = "1.2.3-beta.1"',
    '[package]\nversion.workspace = true',
  ]) {
    expect(() => {
      readVersion(wrong)
    }).toThrow('Cargo.toml has no version of three numbers')
  }
})

/** One more library in a program of `machO` */
function withLibrary(file: Buffer, path: string, load = 12): Buffer {
  const command = Buffer.alloc(24 + Math.ceil((path.length + 1) / 8) * 8)

  command.writeUInt32LE(load, 0)
  command.writeUInt32LE(command.length, 4)
  command.writeUInt32LE(24, 8)
  command.write(path, 24, 'latin1')

  const result = Buffer.concat([file, command])

  result.writeUInt32LE(file.readUInt32LE(16) + 1, 16)

  return result
}

// A header, a load command that isn't it, the one with the minimum macOS, and a library
function machO(processor: number, [major, minor, patch] = [14, 0, 0], platform = 1): Buffer {
  const file = Buffer.alloc(72)

  file.writeUInt32LE(4_277_009_103, 0)
  file.writeUInt32LE(processor, 4)
  file.writeUInt32LE(2, 16)
  file.writeUInt32LE(27, 32)
  file.writeUInt32LE(16, 36)
  file.writeUInt32LE(0x32, 48)
  file.writeUInt32LE(24, 52)
  file.writeUInt32LE(platform, 56)
  file.writeUInt32LE(major * 0x1_00_00 + minor * 0x1_00 + patch, 60)

  return withLibrary(file, '/usr/lib/libSystem.B.dylib')
}

describe('the macOS executable', () => {
  test('is for arm64 and the macOS in Info.plist', () => {
    checkMachO(machO(arm64))

    for (const [found, major, minor, patch, platform] of [
      ['macOS 14.1', 14, 1, 0, 1],
      ['macOS 14.0.1', 14, 0, 1, 1],
      ['macOS 11.0', 11, 0, 0, 1],
      ['another system 14.0', 14, 0, 0, 2],
    ] as const) {
      expect(() => {
        checkMachO(machO(arm64, [major, minor, patch], platform))
      }).toThrow(`what the executable is for: ["${found}"]. Expected: ["macOS 14.0"]`)
    }

    const none = machO(arm64)
    const two = Buffer.concat([none, none.subarray(48, 72)])

    none.writeUInt32LE(27, 48)
    two.writeUInt32LE(4, 16)

    for (const wrong of [none, two]) {
      expect(() => {
        checkMachO(wrong)
      }).toThrow('what the executable is for')
    }

    expect(() => {
      checkMachO(machO(0x01_00_00_07))
    }).toThrow("isn't for arm64")
  })

  test('opens with no webview, however it asks for it', () => {
    const webkit = '/System/Library/Frameworks/WebKit.framework/Versions/A/WebKit'

    // As NSH has it, for a component Conduit doesn't use
    checkMachO(Buffer.concat([machO(arm64), Buffer.from(webkit)]))

    for (const load of [12, 32, 2_147_483_672, 2_147_483_679, 2_147_483_683]) {
      expect(() => {
        checkMachO(withLibrary(machO(arm64), webkit, load))
      }).toThrow(`the webview the executable opens with: ["${webkit}"]`)
    }

    const alone = machO(arm64)

    alone.writeUInt32LE(2, 16)

    expect(() => {
      checkMachO(alone)
    }).toThrow('read wrong')
  })
})

function pe(machine: number): Buffer {
  const header = Buffer.alloc(0x48)

  header.writeUInt32LE(0x40, 60)
  header.write('PE\0\0', 0x40, 'latin1')
  header.writeUInt16LE(machine, 0x44)

  return header
}

/** A program of one section, which has the names of its libraries, and a list of resources with these types and ids */
function program({
  imports = ['kernel32.dll', 'api-ms-win-crt-heap-l1-1-0.dll'],
  later = [],
  manifest = 'Microsoft.Windows.Common-Controls',
  resources = [
    [14, 32_512],
    [16, 1],
    [24, 1],
  ],
}: {
  imports?: string[]
  later?: string[]
  manifest?: string
  resources?: [number, number][]
}): Buffer {
  const file = Buffer.alloc(5120)
  // Where it is in the file, and once it's loaded
  const [raw, address] = [1024, 12_288]
  let text = 2560

  pe(0x86_64).copy(file)
  file.writeUInt16LE(1, 0x46)
  file.writeUInt16LE(240, 0x54)
  file.writeUInt32LE(address, 0x58 + 240 + 12)
  file.writeUInt32LE(4096, 0x58 + 240 + 16)
  file.writeUInt32LE(raw, 0x58 + 240 + 20)

  for (const [index, start, names, size, name] of [
    [1, 0, imports, 20, 12],
    [13, 1024, later, 32, 4],
  ] as const) {
    if (names.length > 0) {
      file.writeUInt32LE(address + start, 0x58 + 112 + index * 8)
    }

    for (const [at, library] of names.entries()) {
      file.writeUInt32LE(address + text, raw + start + at * size + name)
      file.write(`${library}\0`, raw + text, 'latin1')
      text += library.length + 1
    }
  }

  file.write(manifest, raw + text, 'latin1')

  if (resources.length > 0) {
    const root = raw + 2048

    file.writeUInt32LE(address + 2048, 0x58 + 112 + 16)
    file.writeUInt16LE(resources.length, root + 14)

    for (const [index, [type, id]] of resources.entries()) {
      const under = 256 + index * 0x20

      file.writeUInt32LE(type, root + 16 + index * 8)
      file.writeUInt32LE(0x80_00_00_00 + under, root + 20 + index * 8)
      file.writeUInt16LE(1, root + under + 14)
      file.writeUInt32LE(id, root + under + 16)
      file.writeUInt32LE(0x80_00_00_00 + 512, root + under + 20)
    }
  }

  return file
}

function list(...paths: string[]): string {
  return paths.join('\r\nSize = 1\r\n\r\n')
}

function pack(root: string, ...names: string[]): string {
  const file = join(temporary(), 'package.tar.gz')
  const { exitCode, stderr } = Bun.spawnSync(['tar', '--no-mac-metadata', '--no-xattrs', '-czf', file, '-C', root, ...names])

  expect([exitCode, stderr.toString()]).toEqual([0, ''])

  return file
}

describe('the Windows programs', () => {
  test('have their architecture', () => {
    checkPe(pe(0x86_64), 'x64', 'it')
    checkPe(pe(332), 'x86', 'it')

    for (const [file, error] of [
      // ARM64, which is aa64
      [pe(43_620), "isn't x64"],
      [pe(332), "isn't x64"],
      [Buffer.alloc(0x48), "isn't a Windows program"],
    ] as const) {
      expect(() => {
        checkPe(file, 'x64', 'it')
      }).toThrow(error)
    }
  })

  test('need nothing that a Windows may not have, and have their icon and manifest', () => {
    checkNeeds(program({}))
    checkNeeds(program({ later: ['dwmapi.dll'] }))

    for (const library of ['VCRUNTIME140.dll', 'vcruntime140_1.dll', 'MSVCP140.dll', 'CONCRT140.dll', 'WebView2Loader.dll']) {
      for (const wrong of [
        { imports: ['kernel32.dll', library] },
        { imports: [library, 'kernel32.dll'] },
        { later: [library] },
      ]) {
        expect(() => {
          checkNeeds(program(wrong))
        }).toThrow(`may not have: ["${library}"]`)
      }
    }

    for (const [error, wrong] of [
      ['imports nothing', { imports: [] }],
      ['no resources', { resources: [] }],
      ['no icon 32512', { resources: [[24, 1]] }],
      [
        'no icon 32512',
        {
          resources: [
            [14, 1],
            [24, 1],
          ],
        },
      ],
      ['no manifest', { resources: [[14, 32_512]] }],
      ['Common Controls', { manifest: 'another' }],
    ] satisfies [string, Parameters<typeof program>[0]][]) {
      expect(() => {
        checkNeeds(program(wrong))
      }).toThrow(error)
    }
  })

  test('have the version, as Windows reads it', () => {
    const versions = { FileVersion: version, ProductVersion: version }

    checkVersions(JSON.stringify(versions), 'it')

    for (const key of ['FileVersion', 'ProductVersion']) {
      // Without the resource, Windows answers null
      for (const wrong of ['0.0.1', `${version}.1`, `${version} `, '', null]) {
        expect(() => {
          checkVersions(JSON.stringify({ ...versions, [key]: wrong }), 'it')
        }).toThrow(`the versions of it: ${key} is ${wrong}, not ${version}`)
      }
    }

    for (const wrong of ['', 'null', '[]']) {
      expect(() => {
        checkVersions(wrong, 'it')
      }).toThrow()
    }
  })

  test('are the only thing the installer leaves', () => {
    const own = String.raw`Path = $PLUGINSDIR\System.dll`

    checkPayload(list(own, 'Path = conduit.exe', 'Path = uninstall.exe'))

    for (const wrong of [
      [own, 'Path = uninstall.exe'],
      // One file with both names isn't both files
      [own, 'Path = conduit.exe, uninstall.exe'],
      [own, 'Path = conduit.exe', 'Path = conduit.exe', 'Path = uninstall.exe'],
      ['Path = conduit.exe', 'Path = uninstall.exe', 'Path = other.dll'],
      ['Path = Conduit.exe', 'Path = uninstall.exe'],
      ['Path = conduit.exe', 'Path = uninstall.exe', 'Path = $PLUGINSDIRother.dll'],
      [],
    ]) {
      expect(() => {
        checkPayload(list(...wrong))
      }).toThrow('what the installer has')
    }

    // What the installer would bring, download with, or leave for the app
    for (const wrong of [
      String.raw`$PLUGINSDIR\NSISdl.dll`,
      String.raw`$TEMP\MicrosoftEdgeWebview2Setup.exe`,
      String.raw`$PLUGINSDIR\MicrosoftEdgeWebView2RuntimeInstaller.exe`,
      'WebView2Loader.dll',
    ]) {
      expect(() => {
        checkPayload(list(own, `Path = ${wrong}`, 'Path = conduit.exe', 'Path = uninstall.exe'))
      }).toThrow('what the installer has for WebView2')
    }
  })
})

test('there is no other package', () => {
  for (const names of Object.values(packageNames)) {
    const bundle = temporary()
    const put = (name: string): void => {
      mkdirSync(join(bundle, name, '..'), { recursive: true })
      writeFileSync(join(bundle, name), '')
    }

    for (const name of [...names, 'dmg/bundle_dmg.sh']) {
      put(name)
    }

    checkPackages(bundle, names)

    for (const name of [`${names[0]}.sig`, 'nsis/Shoma Conduit_0.0.1_x64-setup.exe', 'msi/Conduit.msi']) {
      put(name)

      expect(() => {
        checkPackages(bundle, names)
      }).toThrow('the packages')

      rmSync(join(bundle, name))
    }

    rmSync(join(bundle, names[0] ?? ''))

    expect(() => {
      checkPackages(bundle, names)
    }).toThrow('the packages')
  }
})

describe('the packages, from the jobs that make them to the one that signs them', () => {
  const tag = `conduit-v${version}`
  const commit = 'a'.repeat(40)
  const dmg = `Shoma.Conduit_${version}_aarch64.dmg`
  const macos = 'Shoma.Conduit_aarch64.app.tar.gz'
  const windows = `Shoma.Conduit_${version}_x64-setup.exe`
  const targets = { macos: 'aarch64-apple-darwin', windows: 'x86_64-pc-windows-msvc' }
  const places = [
    ['macos', dmg],
    ['macos', macos],
    ['windows', windows],
  ] as const

  /** What a job says of what it leaves in `directory`. Each package has its own name in it. */
  const make = (
    system: 'macos' | 'windows',
    { directory = join(temporary(), 'made'), from = commit, target }: { directory?: string; from?: string; target?: string },
  ): string => {
    const bundle = temporary()
    const names = packageNames[system]

    for (const name of names) {
      mkdirSync(join(bundle, name, '..'), { recursive: true })
      writeFileSync(join(bundle, name), name)
    }

    return handOver(system, { bundle, commit: from, digests: names.map(digest), directory, target })
  }

  /** What each job left, in its own directory, as it's downloaded */
  const download = (): { downloads: string; said: { macos: string; windows: string } } => {
    const downloads = temporary()
    const [first, second] = (['macos', 'windows'] as const).map((system) => {
      return make(system, { directory: join(downloads, system), target: targets[system] })
    })

    return { downloads, said: { macos: first ?? '', windows: second ?? '' } }
  }

  test('arrive with the names they are published with', () => {
    const { downloads, said } = download()
    const directory = join(temporary(), 'signing')

    receive(said, downloads, { commit, directory, tag })

    const names = readdirSync(directory)

    expect(names.toSorted()).toEqual([dmg, macos, windows].toSorted())
    expect(findUpdaterPackages([...names, `${macos}.sig`, `${windows}.sig`, 'latest.json'], version).errors).toEqual([])

    // Which one each is
    expect(readFileSync(join(directory, dmg)).toString()).toEndWith('.dmg')
    expect(readFileSync(join(directory, macos)).toString()).toEndWith('.app.tar.gz')
    expect(readFileSync(join(directory, windows)).toString()).toEndWith('-setup.exe')

    // Only new, so there's nothing else in it
    expect(() => {
      receive(said, downloads, { commit, directory, tag })
    }).toThrow('EEXIST')
  })

  test("aren't handed over if they changed since they were checked", () => {
    const bundle = temporary()
    const [name = ''] = packageNames.windows

    mkdirSync(join(bundle, 'nsis'))
    writeFileSync(join(bundle, name), 'another')

    expect(() => {
      handOver('windows', {
        bundle,
        commit,
        digests: [digest(name)],
        directory: join(temporary(), 'made'),
        target: targets.windows,
      })
    }).toThrow('changed as it was checked')
  })

  test("aren't handed over, nor anything said of them, if they were compiled for something else", () => {
    for (const [system, target] of [
      ['macos', undefined],
      ['macos', ''],
      ['macos', targets.windows],
      ['macos', 'x86_64-apple-darwin'],
      ['windows', undefined],
      ['windows', targets.macos],
      ['windows', 'x86_64-pc-windows-gnu'],
      ['windows', `${targets.windows} `],
    ] as const) {
      const directory = join(temporary(), 'made')

      expect(() => {
        make(system, { directory, target })
      }).toThrow(`compiled for ${target ?? 'an unknown target'}, not ${targets[system]}`)

      expect(existsSync(directory)).toBe(false)
    }
  })

  test('have nothing missing, added, changed or in the place of another', () => {
    const wrongs: [string, (downloads: string) => void][] = [
      ...places.flatMap(([system, name]): [string, (downloads: string) => void][] => {
        const elsewhere = system === 'macos' ? 'windows' : 'macos'

        return [
          [
            `the packages received from the ${system} job`,
            (downloads): void => {
              rmSync(join(downloads, system, name))
            },
          ],
          [
            'job made',
            (downloads): void => {
              writeFileSync(join(downloads, system, name), 'another')
            },
          ],
          [
            `${name} is a link`,
            (downloads): void => {
              const other = join(temporary(), 'other')

              renameSync(join(downloads, system, name), other)
              symlinkSync(other, join(downloads, system, name))
            },
          ],
          [
            `${name} is a link`,
            (downloads): void => {
              linkSync(join(downloads, system, name), join(temporary(), 'other'))
            },
          ],
          [
            `${name} is a link, or not a file`,
            (downloads): void => {
              rmSync(join(downloads, system, name))
              mkdirSync(join(downloads, system, name))
            },
          ],
          // The same name and bytes, which together would be one file
          [
            `the packages received from the ${elsewhere} job`,
            (downloads): void => {
              cpSync(join(downloads, system, name), join(downloads, elsewhere, name))
            },
          ],
          [
            'the packages received from the macos job',
            (downloads): void => {
              renameSync(join(downloads, system, name), join(downloads, elsewhere, name))
            },
          ],
        ]
      }),
      ...(['macos', 'windows'] as const).flatMap((system): [string, (downloads: string) => void][] => {
        return [
          ...['SHA256SUMS', `${macos}.sig`, 'latest.json', '.hidden'].map((name): [string, (downloads: string) => void] => {
            return [
              `the packages received from the ${system} job`,
              (downloads): void => {
                writeFileSync(join(downloads, system, name), '')
              },
            ]
          }),
          [
            `${system} is a link`,
            (downloads): void => {
              const other = join(temporary(), 'other')

              renameSync(join(downloads, system), other)
              symlinkSync(other, join(downloads, system))
            },
          ],
          [
            `${system} is a link, or not a directory`,
            (downloads): void => {
              rmSync(join(downloads, system), { recursive: true })
              writeFileSync(join(downloads, system), '')
            },
          ],
          [
            'the downloads',
            (downloads): void => {
              rmSync(join(downloads, system), { recursive: true })
            },
          ],
        ]
      }),
      [
        'the downloads',
        (downloads): void => {
          mkdirSync(join(downloads, 'linux'))
        },
      ],
      [
        'job made',
        (downloads): void => {
          renameSync(join(downloads, 'macos', dmg), join(downloads, 'swap'))
          renameSync(join(downloads, 'macos', macos), join(downloads, 'macos', dmg))
          renameSync(join(downloads, 'swap'), join(downloads, 'macos', macos))
        },
      ],
      [
        'the packages received from the macos job',
        (downloads): void => {
          renameSync(join(downloads, 'macos'), join(downloads, 'swap'))
          renameSync(join(downloads, 'windows'), join(downloads, 'macos'))
          renameSync(join(downloads, 'swap'), join(downloads, 'windows'))
        },
      ],
    ]

    for (const [error, spoil] of wrongs) {
      const { downloads, said } = download()

      spoil(downloads)
      refuse(error, said, { commit, downloads, tag })
    }
  })

  test('are of this version, this commit and their own system', () => {
    const { downloads, said } = download()
    const other = 'b'.repeat(40)

    for (const [error, wrong] of [
      ['the macos job said nothing', { ...said, macos: undefined }],
      ['the windows job said nothing', { ...said, windows: '' }],
      ['target is x86_64-pc-windows-msvc, not aarch64-apple-darwin', { macos: said.windows, windows: said.macos }],
      ['target is x86_64-pc-windows-msvc, not aarch64-apple-darwin', { ...said, macos: said.windows }],
      ['target is aarch64-apple-darwin, not x86_64-pc-windows-msvc', { ...said, windows: said.macos }],
      ['target is x86_64-apple-darwin', { ...said, macos: edit(said.macos, { target: 'x86_64-apple-darwin' }) }],
      ['target is x86_64-pc-windows-gnu', { ...said, windows: edit(said.windows, { target: 'x86_64-pc-windows-gnu' }) }],
      ['version is 0.0.1', { ...said, windows: edit(said.windows, { version: '0.0.1' }) }],
      [`the macos job made: commit is ${other}`, { ...said, macos: make('macos', { from: other, target: targets.macos }) }],
      [
        `the windows job made: commit is ${other}`,
        { ...said, windows: make('windows', { from: other, target: targets.windows }) },
      ],
      ['job made undefined', { ...said, windows: edit(said.windows, { digests: undefined }) }],
      ['job made []', { ...said, macos: edit(said.macos, { digests: [] }) }],
    ] as const) {
      refuse(error, wrong, { commit, downloads, tag })
    }

    refuse(`commit is ${commit}, not ${other}`, said, { commit: other, downloads, tag })

    for (const wrong of ['conduit-v0.0.1', version, `v${version}`, `${tag}-rc.1`, 'main', '']) {
      refuse("isn't the tag of Conduit", said, { commit, downloads, tag: wrong })
    }
  })
})

// `plutil` and the modes are only there
describe.if(process.platform === 'darwin')('the app', () => {
  const info = {
    CFBundleDevelopmentRegion: 'English',
    CFBundleDisplayName: 'Shoma Conduit',
    CFBundleExecutable: 'conduit',
    CFBundleIconFile: 'icon.icns',
    CFBundleIdentifier: 'com.shoma.conduit',
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleName: 'Shoma Conduit',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    CSResourcesFileMapped: true,
    LSMinimumSystemVersion: '14.0',
    LSRequiresCarbon: true,
    NSHighResolutionCapable: true,
  }

  function makeApp(): string {
    const app = join(temporary(), 'Shoma Conduit.app')

    mkdirSync(join(app, 'Contents/MacOS'), { recursive: true })
    mkdirSync(join(app, 'Contents/Resources'))
    writeFileSync(join(app, 'Contents/Info.plist'), JSON.stringify(info))
    writeFileSync(join(app, 'Contents/MacOS/conduit'), executable, { mode: 0o755 })

    cpSync(join(import.meta.dir, '../conduit/src-tauri/icons/icon.icns'), join(app, 'Contents/Resources/icon.icns'))

    return app
  }

  test('passes as it is, and packed', () => {
    const app = makeApp()

    checkApp(app, executable)
    checkArchive(pack(join(app, '..'), 'Shoma Conduit.app'), executable)
  })

  test('has nothing missing, added or changed', () => {
    const changes: [string, (app: string) => void][] = [
      [
        'the package has the executable',
        (app) => {
          writeFileSync(join(app, 'Contents/MacOS/conduit'), 'another')
        },
      ],
      [
        "the app's icon",
        (app) => {
          writeFileSync(join(app, 'Contents/Resources/icon.icns'), 'another')
        },
      ],
      [
        'conduit file 644',
        (app) => {
          chmodSync(join(app, 'Contents/MacOS/conduit'), 0o644)
        },
      ],
      [
        '. directory 700',
        (app) => {
          chmodSync(app, 0o700)
        },
      ],
      [
        '. link',
        (app) => {
          renameSync(app, `${app}.other`)
          symlinkSync(`${app}.other`, app)
        },
      ],
      [
        'conduit file 1755',
        (app) => {
          chmodSync(join(app, 'Contents/MacOS/conduit'), 0o1755)
        },
      ],
      [
        'Contents/MacOS/helper file',
        (app) => {
          writeFileSync(join(app, 'Contents/MacOS/helper'), '')
        },
      ],
      [
        'conduit link',
        (app) => {
          renameSync(join(app, 'Contents/MacOS/conduit'), join(app, '../conduit'))
          symlinkSync('../../../conduit', join(app, 'Contents/MacOS/conduit'))
        },
      ],
      ...Object.keys(info).map((key): [string, (app: string) => void] => {
        return [
          `Info.plist: ${key} is other`,
          (app): void => {
            writeFileSync(join(app, 'Contents/Info.plist'), JSON.stringify({ ...info, [key]: 'other' }))
          },
        ]
      }),
    ]

    for (const [error, change] of changes) {
      const app = makeApp()

      change(app)

      expect(() => {
        checkApp(app, executable)
      }).toThrow(error)
    }
  })

  test('says the same 14 things in Info.plist, of the same types', () => {
    expect(Object.keys(info)).toHaveLength(14)

    for (const [error, values] of [
      ...Object.keys(info).map((key) => {
        return [`Info.plist: ${key} is undefined`, { ...info, [key]: undefined }] as const
      }),
      ...['CSResourcesFileMapped', 'LSRequiresCarbon', 'NSHighResolutionCapable'].flatMap((key) => {
        return ['true', 1, false].map((value) => {
          return [`Info.plist: ${key} is ${String(value)}`, { ...info, [key]: value }] as const
        })
      }),
      ['Info.plist: LSMinimumSystemVersion is 14', { ...info, LSMinimumSystemVersion: 14 }],
      ['what Info.plist has', { ...info, NSAppleEventsUsageDescription: '' }],
    ] as const) {
      const app = makeApp()

      writeFileSync(join(app, 'Contents/Info.plist'), JSON.stringify(values))

      expect(() => {
        checkApp(app, executable)
      }).toThrow(error)
    }
  })

  // In another process, which ends even if something waits to read from the pipe
  test('has only files where there should be one, and none is read before it is known', () => {
    for (const [name, mode] of [
      ['Contents/Info.plist', '644'],
      ['Contents/MacOS/conduit', '755'],
      ['Contents/Resources/icon.icns', '644'],
    ] as const) {
      const app = makeApp()

      rmSync(join(app, name))
      expect(Bun.spawnSync(['mkfifo', '-m', mode, join(app, name)]).exitCode).toBe(0)

      const { exitCode, stderr } = Bun.spawnSync(
        [
          process.execPath,
          '-e',
          `const { checkApp } = await import(process.env.CHECK); checkApp(process.env.APP, Buffer.from(process.env.EXECUTABLE))`,
        ],
        {
          env: {
            ...process.env,
            APP: app,
            CHECK: join(import.meta.dir, 'release-conduit-packages.ts'),
            EXECUTABLE: executable.toString(),
          },
          timeout: 3000,
        },
      )

      expect(stderr.toString()).toContain(`${name} other ${mode}`)
      expect(exitCode).toBe(1)
    }
  }, 20_000)

  test('has no links or special permissions in its package, even the ones lost as it is extracted', () => {
    const hard = makeApp()

    rmSync(join(hard, 'Contents/Resources/icon.icns'))
    linkSync(join(hard, 'Contents/MacOS/conduit'), join(hard, 'Contents/Resources/icon.icns'))

    const special = makeApp()

    chmodSync(join(special, 'Contents/MacOS/conduit'), 0o1755)

    const linked = makeApp()

    renameSync(linked, `${linked}.other`)
    symlinkSync(`${linked}.other`, linked)

    const pipe = makeApp()

    rmSync(join(pipe, 'Contents/MacOS/conduit'))
    expect(Bun.spawnSync(['mkfifo', '-m', '755', join(pipe, 'Contents/MacOS/conduit')]).exitCode).toBe(0)

    for (const app of [hard, special, linked, pipe]) {
      expect(() => {
        checkArchive(pack(join(app, '..'), 'Shoma Conduit.app'), executable)
      }).toThrow('links or other permissions')
    }
  })

  test('is alone in its package', () => {
    const root = join(makeApp(), '..')

    writeFileSync(join(root, 'other'), '')

    expect(() => {
      checkArchive(pack(root, 'Shoma Conduit.app', 'other'), executable)
    }).toThrow("isn't the only thing")

    renameSync(join(root, 'Shoma Conduit.app'), join(root, 'Conduit.app'))

    expect(() => {
      checkArchive(pack(root, 'Conduit.app'), executable)
    }).toThrow("isn't the only thing")

    const cut = join(root, 'cut.tar.gz')

    writeFileSync(cut, readFileSync(pack(root, 'Conduit.app')).subarray(0, 100))

    expect(() => {
      checkArchive(cut, executable)
    }).toThrow('tar ended with')
  })
})

// `build.rs` on its own, with nothing in what it calls for Windows
describe.if(Bun.which('rustc') !== null)('what may be compiled', () => {
  const fixtures = { CARGO_FEATURE_NSH_FIXTURES: '1' }
  const packages = { CONDUIT_NATIVE_PACKAGE: '1' }
  const signs = { TAURI_SIGNING_PRIVATE_KEY: 'synthetic' }
  const onlyForQa = 'only for QA'

  test('is only the app without fixtures for a package or a signed build', () => {
    const directory = temporary()
    const script = join(directory, 'script.exe')
    const root = join(import.meta.dir, '../conduit/src-tauri')
    const cargo = {
      CARGO_PKG_VERSION: '12.34.56',
      CARGO_PKG_VERSION_MAJOR: '12',
      CARGO_PKG_VERSION_MINOR: '34',
      CARGO_PKG_VERSION_PATCH: '56',
      OUT_DIR: directory,
    }

    writeFileSync(join(directory, 'static_vcruntime.rs'), 'pub fn metabuild() { println!("the runtime is in it") }')

    writeFileSync(
      join(directory, 'embed_resource.rs'),
      `pub const NONE: () = ();
       pub struct Compiled;
       impl Compiled { pub fn manifest_required(self) -> Result<(), String> { println!("required"); Ok(()) } }
       pub fn compile_for_everything(path: std::path::PathBuf, _: ()) -> Compiled {
         println!("{}for everything", std::fs::read_to_string(path).unwrap());
         Compiled
       }`,
    )

    for (const args of [
      ...['static_vcruntime', 'embed_resource'].map((name) => {
        return ['--crate-type', 'rlib', '--out-dir', directory, join(directory, `${name}.rs`)]
      }),
      [
        '--edition',
        '2021',
        '-L',
        directory,
        '--extern',
        'static_vcruntime',
        '--extern',
        'embed_resource',
        '-o',
        script,
        join(root, 'build.rs'),
      ],
    ]) {
      const { exitCode, stderr } = Bun.spawnSync(['rustc', ...args], { cwd: directory })

      // It may only warn
      expect(exitCode === 0 ? '' : stderr.toString()).toBe('')
    }

    for (const [system, env, error] of [
      ['macos', packages, null],
      ['windows', packages, null],
      ['linux', packages, 'only for macOS or Windows'],
      ['macos', { ...packages, ...fixtures }, onlyForQa],
      ['windows', { ...packages, ...fixtures }, onlyForQa],
      ['macos', { ...packages, ...signs, ...fixtures }, onlyForQa],
      ['macos', { ...packages, ...signs }, null],
      // Without the signal
      ['macos', fixtures, null],
      ['macos', { ...fixtures, CONDUIT_NATIVE_PACKAGE: '', TAURI_SIGNING_PRIVATE_KEY: '' }, null],
      ['macos', { ...signs, ...fixtures }, onlyForQa],
      ['macos', signs, null],
      ['linux', {}, null],
    ] as const) {
      const { exitCode, stderr, stdout } = Bun.spawnSync([script], {
        cwd: root,
        env: { ...cargo, CARGO_CFG_TARGET_OS: system, ...env },
      })
      const said = stdout.toString()

      expect(stderr.toString()).toContain(error ?? '')
      expect(exitCode === 0).toBe(error === null)
      expect(said).toContain('cargo:rerun-if-env-changed=CONDUIT_NATIVE_PACKAGE\n')
      expect(said.includes('cargo:rustc-cfg=native_window\n')).toBe(system !== 'linux')

      for (const line of [
        '1 VERSIONINFO',
        'FILEVERSION 12, 34, 56, 0',
        'PRODUCTVERSION 12, 34, 56, 0',
        'VALUE "CompanyName", "shoma"',
        'VALUE "FileDescription", "Shoma Conduit"',
        'VALUE "FileVersion", "12.34.56"',
        'VALUE "ProductName", "Shoma Conduit"',
        'VALUE "ProductVersion", "12.34.56"',
        // No language, in Unicode
        'BLOCK "000004b0"',
        'VALUE "Translation", 0x0, 0x04b0',
        `32512 ICON "${join(root, 'icons/icon.ico').replaceAll('\\', String.raw`\\`)}"`,
        '1 24',
        '" name=""Microsoft.Windows.Common-Controls"" "',
        'for everything',
        'required',
        'the runtime is in it',
      ]) {
        expect(said.includes(`${line}\n`)).toBe(system === 'windows' && error === null)
      }
    }
  }, 60_000)
})
