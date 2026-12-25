import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'bun:test'

import config from '../conduit/src-tauri/tauri.conf.json'

import { checkCargo, checkNoAttributes, makeApp, makeArchive } from './release-conduit-packages-macos.ts'
import { checkApp, checkArchive, packageNames } from './release-conduit-packages.ts'

const name = 'Shoma Conduit.app'
const conduit = join(import.meta.dir, '../conduit/src-tauri')
const directories: string[] = []

/** For arm64 and macOS 14, with one library, as `checkMachO` needs it */
const executable = Buffer.alloc(88)

for (const [offset, value] of [
  [0, 4_277_009_103],
  [4, 16_777_228],
  [16, 2],
  // LC_BUILD_VERSION
  [32, 50],
  [36, 24],
  [40, 1],
  [44, 14 * 0x1_00_00],
  // LC_LOAD_DYLIB
  [56, 12],
  [60, 32],
  [64, 24],
] as const) {
  executable.writeUInt32LE(value, offset)
}

executable.write('libc', 80)

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true })
  }
})

function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), 'conduit-packages-macos-test-'))

  directories.push(directory)

  return directory
}

function command(...line: string[]): string {
  const { exitCode, stderr, stdout } = Bun.spawnSync(line)

  expect([exitCode, stderr.toString()]).toEqual([0, ''])

  return stdout.toString()
}

test('the packages say the version that Cargo compiles', () => {
  checkCargo(readFileSync(join(conduit, 'Cargo.toml'), 'utf8'))

  for (const toml of ['[package]\nversion = "9.9.9"', `[package]\n[dependencies]\nversion = "${config.version}"`]) {
    expect(() => {
      checkCargo(toml)
    }).toThrow('Cargo.toml: version is')
  }
})

/**
 * Commands for a script to find instead of macOS's: an `hdiutil` that mounts nothing, whose images only say in which
 * directory they have their files. They're the only ones it finds, so without one of these it fails: it never gets to the
 * real one.
 */
function fakeTools(): string {
  const tools = temporary()
  const fakes = {
    GetFileInfo: `echo "\${ICON:-1}"`,
    SetFile: 'test -e "$last"',
    diskutil: `printf '   %s\\n' "Volume Name:   \${VOLUME:-Shoma Conduit}" 'File System Personality:   HFS+'`,
    hdiutil: `case "$1" in
        create) files="$(mktemp -d "$LOG.XXXXXX")"; cp -R "$3" "$files/volume"; echo "$files/volume" > "$last" ;;
        attach)
          cp -R "$(<"$last")/." "$volume"
          mkdir "$volume/.fseventsd"
          echo "$2 $(<"$last")" > "$LOG.mounted" ;;
        detach)
          read -r access files < "$LOG.mounted"
          if [[ "$access" == -readwrite ]]; then find "$files" -mindepth 1 -delete; cp -R "$last/." "$files"; fi
          find "$last" -mindepth 1 -delete
          rm "$LOG.mounted" ;;
        convert) cp "$2" "$last" ;;
        info) echo "image-path : $ATTACHED" ;;
        *) exit 64 ;;
      esac`,
  }

  for (const [tool, code] of Object.entries(fakes)) {
    writeFileSync(
      join(tools, tool),
      `#!/bin/bash
      set -e
      PATH=/bin:/usr/bin
      umask 022
      last="\${@: -1}"
      volume="\${@: -2:1}"
      call="${tool} $*"
      echo "$call" | sed -E 's#/[^ ]*/##g; s#conduit-volume-[^ ]*#volume#' >> "$LOG"
      if [[ -n "$REFUSES" && "$call" == "$REFUSES"* ]]; then exit 16; fi
      if [[ -n "$REFUSES_ONCE" && "$call" == "$REFUSES_ONCE"* && ! -e "$LOG.refused" ]]; then touch "$LOG.refused"; exit 16; fi
      ${code}
      if [[ -n "$FAILS_AFTER" && "$call" == "$FAILS_AFTER"* ]]; then exit 1; fi`,
      { mode: 0o755 },
    )
  }

  for (const tool of ['plutil', 'tar']) {
    symlinkSync(join('/usr/bin', tool), join(tools, tool))
  }

  return tools
}

interface Options {
  readonly bundle?: string
  readonly env?: Record<string, string | undefined>
  readonly scripts?: string
  readonly tools?: string
}

/** Where the files of an image are */
function filesOf(image: string): string {
  return readFileSync(image, 'utf8').trim()
}

/** Runs a script, and gives what it called, in order, and what it left in the temporary directory */
function runScript(script: string, args: string[], { env = {}, tools = fakeTools() }: Options = {}) {
  const directory = temporary()
  const log = join(directory, 'log')
  const temp = join(directory, 'temp')

  mkdirSync(temp)

  const { exitCode, stderr } = Bun.spawnSync([process.execPath, script, ...args], {
    env: { ...env, LOG: log, PATH: tools, TMPDIR: temp },
  })

  return {
    called: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [],
    error: stderr.toString(),
    exitCode,
    left: readdirSync(temp),
    temp,
  }
}

/** Makes the three packages */
function make({ bundle = join(temporary(), 'bundle'), scripts = import.meta.dir, ...options }: Options = {}) {
  const compiled = join(temporary(), 'conduit')

  writeFileSync(compiled, executable)

  return { bundle, compiled, ...runScript(join(scripts, 'release-conduit-packages-macos.ts'), [compiled, bundle], options) }
}

// With `plutil`, the `tar` and the modes that are only there
describe.if(process.platform === 'darwin')('for macOS', () => {
  test('the app has what it always had, whatever the umask is', () => {
    const app = join(temporary(), name)
    const umask = process.umask(0o077)

    try {
      makeApp(app, executable)
    } finally {
      process.umask(umask)
    }

    checkApp(app, executable)

    expect(JSON.parse(command('plutil', '-convert', 'json', '-o', '-', join(app, 'Contents/Info.plist')))).toEqual({
      CFBundleDevelopmentRegion: 'English',
      CFBundleDisplayName: 'Shoma Conduit',
      CFBundleExecutable: 'conduit',
      CFBundleIconFile: 'icon.icns',
      CFBundleIdentifier: 'com.shoma.conduit',
      CFBundleInfoDictionaryVersion: '6.0',
      CFBundleName: 'Shoma Conduit',
      CFBundlePackageType: 'APPL',
      CFBundleShortVersionString: config.version,
      CFBundleVersion: config.version,
      CSResourcesFileMapped: true,
      LSMinimumSystemVersion: '14.0',
      LSRequiresCarbon: true,
      NSHighResolutionCapable: true,
    })

    expect(() => {
      makeApp(app, executable)
    }).toThrow('EEXIST')
  })

  test('its archive has nothing of macOS or of who makes it', () => {
    const directory = temporary()
    const app = join(directory, name)
    const archive = join(directory, 'app.tar.gz')

    makeApp(app, executable)
    command('xattr', '-w', 'com.example.kept', 'extended attribute', join(app, 'Contents/MacOS/conduit'))
    makeArchive(app, archive)
    checkArchive(archive, executable)
    checkNoAttributes(archive)

    // What macOS's `tar` doesn't list
    const bytes = Buffer.from(Bun.gunzipSync(readFileSync(archive)))

    for (const extra of ['._conduit', 'com.example.kept', 'PaxHeader', 'SCHILY', 'LIBARCHIVE']) {
      expect(bytes.includes(extra)).toBe(false)
    }

    // The names of the user and the group
    expect(
      bytes.subarray(265, 329).every((byte) => {
        return byte === 0
      }),
    ).toBe(true)

    // As `tar` makes it by itself, which both updaters refuse
    command('xattr', '-w', 'com.example.kept', 'extended attribute', app)
    command('tar', '-czf', archive, '-C', directory, name)

    expect(() => {
      checkNoAttributes(archive)
    }).toThrow('the attributes in the package: ["')

    // They would leave this one in the app
    writeFileSync(join(app, 'Contents/MacOS/._conduit'), '')
    makeArchive(app, archive)

    expect(() => {
      checkNoAttributes(archive)
    }).toThrow('the attributes in the package: ["')

    rmSync(join(app, 'Contents/MacOS/._conduit'))
    chmodSync(join(app, 'Contents/MacOS/conduit'), 0o644)
    makeArchive(app, archive)

    expect(() => {
      checkArchive(archive, executable)
    }).toThrow('conduit file 644')
  })

  describe('the disk image', () => {
    const upToTheVolume = [
      'SetFile -c icnC .VolumeIcon.icns',
      'hdiutil create -srcfolder source -volname Shoma Conduit -fs HFS+ -format UDRW writable.dmg',
      'hdiutil attach -readwrite -nobrowse -noautoopen -mountpoint volume writable.dmg',
    ]
    const upToTheIcon = [...upToTheVolume, 'SetFile -a C volume']
    const detach = 'hdiutil detach volume'

    test('has the app, where it goes and its icon, with the other two where they are looked for', () => {
      const umask = process.umask(0o077)
      const { bundle, called, error, exitCode, left } = make()

      process.umask(umask)

      expect([exitCode, error, left]).toEqual([0, '', []])
      expect(called.slice(0, -1)).toEqual([...upToTheIcon, detach])

      expect(called.at(-1)).toStartWith('hdiutil convert writable.dmg -format UDZO -imagekey zlib-level=9 -o Shoma Conduit_')

      expect(readdirSync(bundle).toSorted()).toEqual(['dmg', 'macos'])

      const [image, archive] = packageNames.macos

      checkApp(join(bundle, 'macos', name), executable)
      checkArchive(join(bundle, archive), executable)

      const volume = filesOf(join(bundle, image))
      const icon = join(volume, '.VolumeIcon.icns')

      checkApp(join(volume, name), executable)
      expect(readdirSync(volume).toSorted()).toEqual(['.VolumeIcon.icns', 'Applications', name])
      expect(lstatSync(volume).mode % 0o1000).toBe(0o755)
      expect(readlinkSync(join(volume, 'Applications'))).toBe('/Applications')
      expect(lstatSync(icon).mode % 0o1000).toBe(0o644)
      expect(readFileSync(icon)).toEqual(readFileSync(join(conduit, 'icons/icon.icns')))

      // It never takes another build's place
      const again = make({ bundle })

      expect(again.exitCode).toBe(1)
      expect(again.error).toContain('EEXIST')
      expect(again.called).toEqual([])
    })

    test('waits for a busy volume', () => {
      const { called, exitCode, left } = make({ env: { REFUSES_ONCE: 'hdiutil detach' } })

      expect([exitCode, left]).toEqual([0, []])
      expect(called.slice(0, -1)).toEqual([...upToTheIcon, detach, detach])
    })

    test.each([
      { called: upToTheIcon, env: { REFUSES: 'SetFile -a' }, error: 'SetFile ended with 16' },
      { called: upToTheVolume, env: { REFUSES: 'hdiutil attach' }, error: 'hdiutil ended with 16' },
      // Mounted, even so
      { called: upToTheVolume, env: { FAILS_AFTER: 'hdiutil attach' }, error: 'hdiutil ended with 1:' },
    ])("isn't made, and nothing stays mounted, with $env", ({ called, env, error }) => {
      const failed = make({ env })

      expect(failed.exitCode).toBe(1)
      expect(failed.error).toContain(error)
      expect(failed.called).toEqual([...called, detach])
      expect(failed.left).toEqual([])
      expect(readdirSync(join(failed.bundle, 'dmg'))).toEqual([])
    })

    test.each([
      { called: upToTheIcon, env: { REFUSES_ONCE: 'SetFile -a' }, error: 'SetFile ended with 16' },
      { called: upToTheVolume, env: { FAILS_AFTER: 'hdiutil attach' }, error: 'hdiutil ended with 1:' },
    ])(
      'never deletes what a volume has if it stays mounted whatever is done, with $env',
      ({ called, env, error }) => {
        const failed = make({ env: { ...env, REFUSES: 'hdiutil detach' } })

        expect(failed.exitCode).toBe(1)
        expect(failed.error).toContain('is still mounted, so it stays as it is')
        // And why it was being unmounted
        expect(failed.error).toContain(error)
        expect(failed.called).toEqual([...called, detach, detach, detach, 'hdiutil detach -force volume'])
        expect(failed.left).toEqual([expect.stringMatching(/^conduit-volume-/)])
        expect(readdirSync(join(failed.bundle, 'dmg'))).toEqual([])

        const volume = join(failed.temp, failed.left[0] ?? '')

        expect(readdirSync(volume).toSorted()).toEqual(['.VolumeIcon.icns', '.fseventsd', 'Applications', name])
        checkApp(join(volume, name), executable)
      },
      20_000,
    )

    test("isn't made with macOS's own commands if these are missing", () => {
      const tools = fakeTools()

      rmSync(join(tools, 'hdiutil'))

      const { called, error, exitCode } = make({ tools })

      expect(exitCode).toBe(1)
      expect(error).toContain('hdiutil')
      expect(called).toEqual(['SetFile -c icnC .VolumeIcon.icns'])
    })
  })

  describe('the trial', () => {
    interface Both {
      readonly compiled: string
      readonly reference: string
      readonly trial: string
    }

    const [image, archive] = packageNames.macos

    /** Compares two that are the same but for `change`, as if Tauri's CLI had made the first one */
    function compare(change?: (both: Both) => void, env?: Options['env']) {
      const { bundle: reference, compiled } = make()
      const both = { compiled, reference, trial: make().bundle }

      change?.(both)

      return runScript(
        join(import.meta.dir, 'release-conduit-packages-trial.ts'),
        [compiled, reference, both.trial],
        env === undefined ? {} : { env },
      )
    }

    test('takes the same packages, and only reads them', () => {
      const { called, error, exitCode, left } = compare(({ reference }) => {
        // Tauri's CLI writes them in another order
        const info = join(reference, 'macos', name, 'Contents/Info.plist')
        const values: object = JSON.parse(command('plutil', '-convert', 'json', '-o', '-', info))

        writeFileSync(info, JSON.stringify(Object.fromEntries(Object.entries(values).toReversed())))
      })
      const attach = 'hdiutil attach -readonly -nobrowse -noautoopen -mountpoint volume Shoma Conduit_'
      const mounting = called.filter((call) => {
        return call.startsWith('hdiutil')
      })

      expect([exitCode, error, left]).toEqual([0, '', []])

      expect(mounting).toEqual([
        expect.stringMatching(attach),
        'hdiutil detach volume',
        expect.stringMatching(attach),
        'hdiutil detach volume',
        'hdiutil info',
      ])
    })

    test.each<[string, string, (both: Both) => void]>([
      [
        'the disk image has with the app',
        'another link',
        ({ trial }) => {
          rmSync(join(filesOf(join(trial, image)), 'Applications'))
          symlinkSync('/tmp', join(filesOf(join(trial, image)), 'Applications'))
        },
      ],
      [
        'the disk image has with the app',
        'no link in the one of the CLI',
        ({ reference }) => {
          rmSync(join(filesOf(join(reference, image)), 'Applications'))
        },
      ],
      [
        'the disk image has with the app',
        'another icon',
        ({ trial }) => {
          writeFileSync(join(filesOf(join(trial, image)), '.VolumeIcon.icns'), 'another')
        },
      ],
      [
        'the disk image has with the app',
        'an icon only for its owner',
        ({ trial }) => {
          chmodSync(join(filesOf(join(trial, image)), '.VolumeIcon.icns'), 0o600)
        },
      ],
      [
        'the disk image has with the app',
        'something else',
        ({ trial }) => {
          writeFileSync(join(filesOf(join(trial, image)), 'other'), '')
        },
      ],
      [
        'the package has the executable',
        'another executable in the image',
        ({ trial }) => {
          writeFileSync(join(filesOf(join(trial, image)), name, 'Contents/MacOS/conduit'), 'another')
        },
      ],
      [
        'the package has the executable',
        'the compiled one written again',
        ({ compiled }) => {
          writeFileSync(compiled, Buffer.concat([executable, Buffer.alloc(1)]))
        },
      ],
      [
        "the app made without Tauri's CLI",
        'another value in the app',
        ({ trial }) => {
          command('plutil', '-replace', 'CFBundleName', '-string', 'other', join(trial, 'macos', name, 'Contents/Info.plist'))
        },
      ],
      [
        "the volume made without Tauri's CLI",
        'another value in the image',
        ({ trial }) => {
          command('plutil', '-remove', 'LSRequiresCarbon', join(filesOf(join(trial, image)), name, 'Contents/Info.plist'))
        },
      ],
      [
        'the attributes in the package',
        'attributes',
        ({ trial }) => {
          command('xattr', '-w', 'com.example.kept', 'extended attribute', join(trial, 'macos', name))
          command('tar', '-czf', join(trial, archive), '-C', join(trial, 'macos'), name)
        },
      ],
      [
        'the packages',
        'one more package',
        ({ trial }) => {
          writeFileSync(join(trial, 'other.sig'), '')
        },
      ],
    ])('says that %s are other ones, with %s', (error, _, change) => {
      const { error: said, exitCode, left } = compare(change)

      expect(exitCode).toBe(1)
      expect(said).toContain(error)
      expect(left).toEqual([])
    })

    test.each([
      { env: { ICON: '0' }, error: 'has its icon: 0' },
      { env: { VOLUME: 'other' }, error: 'Volume Name: other' },
      { env: { ATTACHED: '/temp/conduit-package-1/writable.dmg' }, error: '/writable.dmg is still attached' },
      { env: { ATTACHED: `/bundle/${image}` }, error: `${image} is still attached` },
    ])('needs what the system says of a volume, and none left: $env', ({ env, error }) => {
      const { error: said, exitCode } = compare(undefined, env)

      expect(exitCode).toBe(1)
      expect(said).toContain(error)
    })
  })

  test("nothing is made if Cargo doesn't compile that version", () => {
    const repo = temporary()

    for (const file of ['release-conduit-packages-macos.ts', 'release-conduit-packages.ts', 'release-conduit-utils.ts']) {
      cpSync(join(import.meta.dir, file), join(repo, 'scripts', file))
    }

    for (const file of ['tauri.conf.json', 'icons/icon.icns']) {
      cpSync(join(conduit, file), join(repo, 'conduit/src-tauri', file))
    }

    writeFileSync(join(repo, 'conduit/src-tauri/Cargo.toml'), '[package]\nversion = "9.9.9"\n')

    const { bundle, called, error, exitCode } = make({ scripts: join(repo, 'scripts') })

    expect(exitCode).toBe(1)
    expect(error).toContain(`Cargo.toml: version is 9.9.9, not ${config.version}`)
    expect(called).toEqual([])
    expect(existsSync(bundle)).toBe(false)
  })
})
