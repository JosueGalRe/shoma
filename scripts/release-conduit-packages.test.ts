import {
  chmodSync,
  cpSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'bun:test'

import config from '../conduit/src-tauri/tauri.conf.json'

import {
  checkApp,
  checkArchive,
  checkExecutable,
  checkMachO,
  checkPackages,
  checkPayload,
  checkPe,
  checkVersions,
  packageNames,
  withBundleType,
} from './release-conduit-packages.ts'

const { version } = config
const mark = '__TAURI_BUNDLE_TYPE_VAR_UNK'
const executable = Buffer.from(`compiled ${mark} and the rest`)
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

describe('the executable', () => {
  test('only changes in the kind of package', () => {
    const installed = withBundleType(executable)

    expect(installed.toString()).toBe(executable.toString().replace('_UNK', '_NSS'))
    expect(executable.includes('_UNK')).toBe(true)
    checkExecutable(installed, installed)

    const other = Buffer.from(installed)

    other[0] = 0

    for (const wrong of [executable, other, installed.subarray(1), Buffer.alloc(0)]) {
      expect(() => {
        checkExecutable(wrong, installed)
      }).toThrow('the package has the executable')
    }
  })

  test('has one mark for the kind of package', () => {
    expect(() => {
      withBundleType(Buffer.from('none'))
    }).toThrow('no mark')

    expect(() => {
      withBundleType(Buffer.from(mark + mark))
    }).toThrow('more than one mark')
  })
})

// A header, a load command that isn't it, and the one with the minimum macOS
function machO(processor: number, [major, minor, patch] = [11, 0, 0], platform = 1): Buffer {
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

  return file
}

describe('the macOS executable', () => {
  test('is for arm64 and the macOS in Info.plist', () => {
    checkMachO(machO(arm64))

    for (const [found, major, minor, patch, platform] of [
      ['macOS 11.1', 11, 1, 0, 1],
      ['macOS 11.0.1', 11, 0, 1, 1],
      ['macOS 14.0', 14, 0, 0, 1],
      ['another system 11.0', 11, 0, 0, 2],
    ] as const) {
      expect(() => {
        checkMachO(machO(arm64, [major, minor, patch], platform))
      }).toThrow(`what the executable is for: ["${found}"]. Expected: ["macOS 11.0"]`)
    }

    const none = machO(arm64)
    const two = Buffer.concat([none, none.subarray(48)])

    none.writeUInt32LE(27, 48)
    two.writeUInt32LE(3, 16)

    for (const wrong of [none, two]) {
      expect(() => {
        checkMachO(wrong)
      }).toThrow('what the executable is for')
    }

    expect(() => {
      checkMachO(machO(0x01_00_00_07))
    }).toThrow("isn't for arm64")
  })
})

function pe(machine: number): Buffer {
  const header = Buffer.alloc(0x48)

  header.writeUInt32LE(0x40, 60)
  header.write('PE\0\0', 0x40, 'latin1')
  header.writeUInt16LE(machine, 0x44)

  return header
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

// `plutil` and the modes are only there
describe.if(process.platform === 'darwin')('the app', () => {
  const info = {
    CFBundleExecutable: 'conduit',
    CFBundleIconFile: 'icon.icns',
    CFBundleIdentifier: 'com.shoma.conduit',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSMinimumSystemVersion: '10.13',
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

// `build.rs` on its own, with an empty `tauri_build`
describe.if(Bun.which('rustc') !== null)('what may be compiled', () => {
  const nsh = { CARGO_FEATURE_NSH: '1' }
  const fixtures = { ...nsh, CARGO_FEATURE_NSH_FIXTURES: '1' }
  const packages = { CONDUIT_NATIVE_PACKAGE: '1' }
  const signs = { TAURI_SIGNING_PRIVATE_KEY: 'synthetic' }
  const needsNsh = 'needs the `nsh` feature'
  const onlyForQa = 'only for QA'

  test('is only the native window without fixtures for a package, and no fixtures for a signed build', () => {
    const directory = temporary()
    const script = join(directory, 'script.exe')
    const source = join(import.meta.dir, '../conduit/src-tauri/build.rs')

    writeFileSync(join(directory, 'tauri_build.rs'), 'pub fn build() {}')

    for (const args of [
      ['--crate-type', 'rlib', '--out-dir', directory, join(directory, 'tauri_build.rs')],
      ['--edition', '2021', '-L', directory, '--extern', 'tauri_build', '-o', script, source],
    ]) {
      const { exitCode, stderr } = Bun.spawnSync(['rustc', ...args], { cwd: directory })

      // It may only warn
      expect(exitCode === 0 ? '' : stderr.toString()).toBe('')
    }

    for (const [system, env, error] of [
      ['macos', { ...packages, ...nsh }, null],
      ['windows', { ...packages, ...nsh }, null],
      ['macos', packages, needsNsh],
      ['windows', packages, needsNsh],
      ['linux', { ...packages, ...nsh }, needsNsh],
      ['macos', { ...packages, ...fixtures }, onlyForQa],
      ['macos', { ...packages, ...signs, ...fixtures }, onlyForQa],
      ['macos', { ...packages, ...signs, ...nsh }, null],
      // Without the signal, as before
      ['macos', fixtures, null],
      ['macos', { ...fixtures, CONDUIT_NATIVE_PACKAGE: '', TAURI_SIGNING_PRIVATE_KEY: '' }, null],
      ['macos', { ...signs, ...fixtures }, onlyForQa],
      ['macos', signs, null],
      ['linux', nsh, null],
    ] as const) {
      const { exitCode, stderr, stdout } = Bun.spawnSync([script], { env: { CARGO_CFG_TARGET_OS: system, ...env } })

      expect(stderr.toString()).toContain(error ?? '')
      expect(exitCode === 0).toBe(error === null)
      expect(stdout.toString()).toContain('cargo:rerun-if-env-changed=CONDUIT_NATIVE_PACKAGE\n')
    }
  }, 60_000)
})
