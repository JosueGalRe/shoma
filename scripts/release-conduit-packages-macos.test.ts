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
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'bun:test'

import { makeApp, makeArchive } from './release-conduit-packages-macos.ts'
import { version } from './release-conduit-packages-utils.ts'
import { checkApp, checkArchive, checkEvents, checkNoAttributes, packageNames } from './release-conduit-packages.ts'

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

/**
 * Commands for a script to find instead of macOS's: an `hdiutil` that mounts nothing, whose images only say in which
 * directory they have their files. They're the only ones it finds, so without one of these it fails: it never gets to the
 * real one. As the real one, it has the disk of an image apart from its volume, and says what's attached, which always
 * has somebody else's image with the same name, and something that can't be converted to JSON. Only by its disk is one
 * detached. It keeps the events of a volume that can be written, but with `no_log`, unless `LOGS` says so.
 */
function fakeTools(): string {
  const tools = temporary()
  const fakes = {
    GetFileInfo: `echo "\${ICON:-1}"`,
    SetFile: 'test -e "$last"',
    diskutil: `printf '<plist><dict><key>VolumeName</key><string>%s</string>%s</dict></plist>' "\${VOLUME:-Shoma Conduit}" \\
        "\${FILESYSTEM-<key>FilesystemType</key><string>hfs</string><key>FilesystemName</key><string>HFS+</string>}"`,
    hdiutil: `attached="$LOG.attached" mounted="$LOG.mounted"
      devices() {
        printf '<key>system-entities</key><array>'
        for device in \${1:+"$1s1"} $1; do printf '<dict><key>dev-entry</key><string>%s</string></dict>' "$device"; done
        printf '</array>'
      }
      case "$1" in
        create)
          files="$(mktemp -d "$LOG.XXXXXX")"; cp -R "$3" "$files/volume"; echo "$files/volume" > "$last"
          if [[ -n "$CREATE_ATTACHES" ]]; then echo "$last" > "$attached"; fi ;;
        attach)
          echo "$last" > "$attached"
          said="$(printf '<plist><dict>'; devices "\${GIVES-/dev/disk4}"; printf '</dict></plist>')"
          if [[ -n "$ONLY_ATTACHES" ]]; then echo "$said"; exit 1; fi
          cp -R "$(<"$last")/." "$volume"
          chmod "$(stat -f %Lp "$(<"$last")")" "$volume"
          if [[ "$3" == -readwrite && ( -n "$LOGS" || ! -e "$volume/.fseventsd/no_log" ) ]]; then
            mkdir -p "$volume/.fseventsd"; echo synthetic > "$volume/.fseventsd/fseventsd-uuid"
          fi
          echo "$said"
          printf '%s\\n' "$3" "$(<"$last")" "$volume" > "$mounted" ;;
        detach)
          if [[ "$last" != /dev/disk4 ]]; then exit 64; fi
          if [[ -e "$mounted" ]]; then
            { read -r access; read -r files; read -r volume; } < "$mounted"
            if [[ "$access" == -readwrite ]]; then find "$files" -mindepth 1 -delete; cp -R "$volume/." "$files"; fi
            find "$volume" -mindepth 1 -delete
            rm "$mounted"
            if [[ "$ONLY_UNMOUNTS" == once ]]; then exit 0; fi
          fi
          if [[ "$ONLY_UNMOUNTS" == always ]]; then exit 0; fi
          rm "$attached" ;;
        convert) cp "$2" "$last" ;;
        imageinfo) echo "\${FORMAT:-UDZO}" ;;
        info)
          if [[ -n "$SAYS" && -e "$attached" ]]; then echo "$SAYS"; exit 0; fi
          if [[ -n "$LOSES" && -e "$attached" ]]; then mv "$(<"$attached")" "$(<"$attached").lost" || true; fi
          entry() {
            printf '<dict><key>image-path</key><string>%s</string><key>icon</key><data>AAEC</data>' "$1"
            devices "$2"
            printf '</dict>'
          }
          printf '<plist><dict><key>images</key><array>'
          entry /elsewhere/image.dmg /dev/disk9
          entry "$0" /dev/disk8
          if [[ -n "$OTHERS" ]]; then entry "$OTHERS" /dev/disk7; fi
          if [[ -e "$attached" ]]; then entry "$(<"$attached")" "\${DISK-/dev/disk4}"; fi
          printf '</array></dict></plist>' ;;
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
      echo "$call" | sed -E 's#/[^ ]*/##g' >> "$LOG"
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
    // But for what it only asks, again and again
    called: (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []).filter((call) => {
      return call !== 'hdiutil info -plist'
    }),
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

/** Checks what was just made, but for `change` */
function look(change?: (bundle: string, compiled: string) => void, env?: (bundle: string) => Options['env']) {
  const { bundle, compiled } = make()

  change?.(bundle, compiled)

  return runScript(join(import.meta.dir, 'release-conduit-packages.ts'), ['macos', compiled, bundle], {
    env: env?.(bundle),
  })
}

const notOnlyOurs = "the disk image's .fseventsd has to be a directory (700) with only an empty no_log (600)"

function volumeWith(change: (events: string) => void): string {
  const volume = temporary()
  const events = join(volume, '.fseventsd')

  mkdirSync(events, { mode: 0o700 })
  writeFileSync(join(events, 'no_log'), '', { mode: 0o600 })
  change(events)

  return volume
}

/** Nobody can read the files that shouldn't be there: if they were read, the error would be another one */
test.if(process.platform !== 'win32')('the events of a volume are known by their metadata alone', () => {
  const secret = { mode: 0o000 }

  checkEvents(
    volumeWith(() => {
      // As it's made
    }),
  )

  const changes: Record<string, (events: string) => void> = {
    'a directory for others': (events) => {
      chmodSync(events, 0o755)
    },
    'a file in its place': (events) => {
      rmSync(events, { recursive: true })
      writeFileSync(events, 'synthetic', secret)
    },
    'a link to a right one': (events) => {
      renameSync(events, `${events}.other`)
      symlinkSync(`${events}.other`, events)
    },
    'a mark for others': (events) => {
      chmodSync(join(events, 'no_log'), 0o644)
    },
    'a mark that is a directory': (events) => {
      rmSync(join(events, 'no_log'))
      mkdirSync(join(events, 'no_log'), { mode: 0o600 })
    },
    'a mark that is a link': (events) => {
      rmSync(join(events, 'no_log'))
      writeFileSync(join(events, '../empty'), '', { mode: 0o600 })
      symlinkSync('../empty', join(events, 'no_log'))
    },
    'a mark with something': (events) => {
      writeFileSync(join(events, 'no_log'), 'synthetic')
    },
    'a record': (events) => {
      writeFileSync(join(events, '0000000000000001'), 'synthetic', secret)
    },
    'an identifier': (events) => {
      writeFileSync(join(events, 'fseventsd-uuid'), 'synthetic', secret)
    },
    'another directory': (events) => {
      mkdirSync(join(events, 'other'))
    },
    'no mark': (events) => {
      rmSync(join(events, 'no_log'))
    },
    nothing: (events) => {
      rmSync(events, { recursive: true })
    },
  }

  for (const [what, change] of Object.entries(changes)) {
    const volume = volumeWith(change)
    let said = `takes ${what}`

    try {
      checkEvents(volume)
    } catch (error) {
      said = error instanceof Error ? error.message : ''
    }

    // All of it: neither a name nor a hash
    expect(said).toBe(notOnlyOurs)
  }
})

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
      CFBundleShortVersionString: version,
      CFBundleVersion: version,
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

  const detach = 'hdiutil detach disk4'
  const insisting = Array.from({ length: 5 }, () => {
    return detach
  })
  const kept = [expect.stringMatching(/^conduit-image-/)]

  describe('the disk image', () => {
    const upToTheVolume = [
      'SetFile -c icnC .VolumeIcon.icns',
      'hdiutil create -srcfolder source -volname Shoma Conduit -fs HFS+ -format UDRW image.dmg',
      'hdiutil attach -plist -readwrite -nobrowse -noautoopen -mountpoint volume image.dmg',
    ]
    const upToTheIcon = [...upToTheVolume, 'SetFile -a C volume']

    test('has the app, where it goes and its icon, with the other two where they are looked for', () => {
      const umask = process.umask(0o077)
      const { bundle, called, error, exitCode, left } = make()

      process.umask(umask)

      expect([exitCode, error, left]).toEqual([0, '', []])
      expect(called.slice(0, -1)).toEqual([...upToTheIcon, detach])

      expect(called.at(-1)).toStartWith('hdiutil convert image.dmg -format UDZO -imagekey zlib-level=9 -o Shoma Conduit_')

      expect(readdirSync(bundle).toSorted()).toEqual(['dmg', 'macos'])

      const [image, archive] = packageNames.macos

      checkApp(join(bundle, 'macos', name), executable)
      checkArchive(join(bundle, archive), executable)

      const volume = filesOf(join(bundle, image))
      const icon = join(volume, '.VolumeIcon.icns')

      checkApp(join(volume, name), executable)
      expect(readdirSync(volume).toSorted()).toEqual(['.VolumeIcon.icns', '.fseventsd', 'Applications', name])
      expect(readdirSync(join(volume, '.fseventsd'))).toEqual(['no_log'])
      expect(readFileSync(join(volume, '.fseventsd/no_log'))).toHaveLength(0)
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

    test.each([
      { REFUSES_ONCE: 'hdiutil detach' },
      // The volume's directory is already free, but not the image
      { ONLY_UNMOUNTS: 'once' },
    ])('waits until it is detached, with %p', (env) => {
      const { called, exitCode, left } = make({ env })

      expect([exitCode, left]).toEqual([0, []])
      expect(called.slice(0, -1)).toEqual([...upToTheIcon, detach, detach])
    })

    test.each([
      { called: upToTheIcon, env: { REFUSES: 'SetFile -a' }, error: 'SetFile ended with 16' },
      {
        called: upToTheVolume,
        detached: false,
        env: { REFUSES: 'hdiutil attach' },
        error: "attach ended with 16: . It doesn't say which disk",
      },
      // Mounted, even so
      { called: upToTheVolume, env: { FAILS_AFTER: 'hdiutil attach' }, error: 'attach ended with 1:' },
      { called: upToTheVolume, env: { ONLY_ATTACHES: '1' }, error: 'attach ended with 1:' },
    ])("isn't made, and nothing stays attached, with $env", ({ called, detached = true, env, error }) => {
      const failed = make({ env })

      expect(failed.exitCode).toBe(1)
      expect(failed.error).toContain(error)
      expect(failed.called).toEqual(detached ? [...called, detach] : called)
      expect(failed.left).toEqual([])
      expect(readdirSync(join(failed.bundle, 'dmg'))).toEqual([])
    })

    test.each([
      { called: upToTheIcon, env: { REFUSES_ONCE: 'SetFile -a' }, error: 'SetFile ended with 16' },
      { called: upToTheVolume, env: { FAILS_AFTER: 'hdiutil attach' }, error: 'attach ended with 1:' },
    ])(
      'never deletes what a volume has if it stays mounted whatever is done, with $env',
      ({ called, env, error }) => {
        const failed = make({ env: { ...env, REFUSES: 'hdiutil detach' } })

        expect(failed.exitCode).toBe(1)

        // First, why it was being unmounted
        expect(failed.error.replaceAll(/\n(?!And then: )/g, ' ')).toMatch(
          new RegExp(
            `${error}.*\\nAnd then: .*didn't detach /dev/disk4.*\\nAnd then: .*stays as it is: .*still attached as /dev/disk4`,
          ),
        )

        expect(failed.called).toEqual([...called, ...insisting])
        expect(failed.left).toEqual(kept)
        expect(readdirSync(join(failed.bundle, 'dmg'))).toEqual([])

        const volume = join(failed.temp, failed.left[0] ?? '', 'volume')

        expect(readdirSync(volume).toSorted()).toEqual(['.VolumeIcon.icns', '.fseventsd', 'Applications', name])
        checkApp(join(volume, name), executable)
      },
      20_000,
    )

    test.each([
      { called: insisting, env: { ONLY_UNMOUNTS: 'always' }, error: "didn't detach" },
      // Attached by somebody else, or again: neither is detached
      { called: [], env: { DISK: '/dev/disk7' }, error: 'is attached as /dev/disk7, and this one was /dev/disk4' },
      { called: [], env: { LOSES: '1' }, error: 'ENOENT' },
      { called: [], env: { DISK: '' }, error: "doesn't say which disk" },
      { called: [], env: { SAYS: 'nothing' }, error: "doesn't say which images" },
      { called: [], env: { SAYS: '<plist><dict/></plist>' }, error: "doesn't say which images" },
      {
        called: [],
        env: { SAYS: '<plist><dict><key>images</key><array><dict/></array></dict></plist>' },
        error: 'which image is',
      },
    ])(
      'keeps the file of an image that may be attached, even with nothing in the volume, with $env',
      ({ called, env, error }) => {
        const failed = make({ env })
        const [directory = ''] = failed.left

        expect(failed.exitCode).toBe(1)
        expect(failed.error).toContain(error)
        expect(failed.called).toEqual([...upToTheIcon, ...called])
        expect(failed.left).toEqual(kept)
        expect(existsSync(join(failed.temp, directory, env.LOSES === undefined ? 'image.dmg' : 'image.dmg.lost'))).toBe(true)
        expect(readdirSync(join(failed.bundle, 'dmg'))).toEqual([])
      },
      20_000,
    )

    test.each([
      // Without the disk from `attach`, the one that `info` says isn't taken for its own
      { called: upToTheVolume, env: { GIVES: '' }, error: 'so nothing is detached' },
      { called: upToTheVolume, env: { GIVES: '', ONLY_ATTACHES: '1' }, error: 'so nothing is detached' },
      {
        called: upToTheVolume.slice(0, -1),
        env: { CREATE_ATTACHES: '1', FAILS_AFTER: 'hdiutil create' },
        error: 'hdiutil ended with 1:',
      },
    ])('detaches nothing that it was not given, with $env', ({ called, env, error }) => {
      const failed = make({ env })

      expect(failed.exitCode).toBe(1)
      expect(failed.error).toContain(error)
      expect(failed.error).toContain('still attached as /dev/disk4')
      expect(failed.called).toEqual(called)
      expect(failed.left).toEqual(kept)
    })

    test("isn't made with macOS's own commands if these are missing", () => {
      const tools = fakeTools()

      rmSync(join(tools, 'hdiutil'))

      const { called, error, exitCode } = make({ tools })

      expect(exitCode).toBe(1)
      expect(error).toContain('hdiutil')
      expect(called).toEqual(['SetFile -c icnC .VolumeIcon.icns'])
    })
  })

  describe('the check', () => {
    const [image, archive] = packageNames.macos

    test('takes them, and only reads a copy of the disk image, once', () => {
      const { called, error, exitCode, left } = look()

      expect([exitCode, error, left]).toEqual([0, '', []])

      expect(called).toEqual([
        expect.stringMatching(/^hdiutil imageinfo -format Shoma Conduit_/),
        'hdiutil attach -plist -readonly -nobrowse -noautoopen -mountpoint volume image.dmg',
        'diskutil info -plist volume',
        'GetFileInfo -ac volume',
        'hdiutil detach disk4',
      ])
    })

    test('leaves a package attached if it already was', () => {
      const { called, error, exitCode, left } = look(undefined, (bundle) => {
        return { OTHERS: join(bundle, image) }
      })

      expect([exitCode, error, left]).toEqual([0, '', []])
      expect(called.join('\n')).not.toMatch(/attach .*Conduit_|detach disk7/)
    })

    test('forces nothing if the volume is in use, and keeps the copy', () => {
      const { called, error, exitCode, left } = look(undefined, () => {
        return { REFUSES: 'hdiutil detach' }
      })

      expect(exitCode).toBe(1)
      expect(error).toContain("didn't detach /dev/disk4")
      expect(error).toContain('still attached as /dev/disk4')
      expect(called.slice(-5)).toEqual(insisting)
      expect(called.join('\n')).not.toContain('-force')
      expect(left).toEqual(kept)
    }, 20_000)

    const withTheApp = 'what the disk image has with the app'

    /** In the volume, by where its files are */
    function inVolume(change: (volume: string) => void): (bundle: string) => void {
      return (bundle) => {
        change(filesOf(join(bundle, image)))
      }
    }

    test.each<[string, string, (bundle: string, compiled: string) => void]>([
      [
        'another link',
        withTheApp,
        inVolume((volume) => {
          rmSync(join(volume, 'Applications'))
          symlinkSync('/tmp', join(volume, 'Applications'))
        }),
      ],
      [
        'no link',
        withTheApp,
        inVolume((volume) => {
          rmSync(join(volume, 'Applications'))
        }),
      ],
      [
        'another icon',
        withTheApp,
        inVolume((volume) => {
          writeFileSync(join(volume, '.VolumeIcon.icns'), 'another')
        }),
      ],
      [
        'an icon only for its owner',
        withTheApp,
        inVolume((volume) => {
          chmodSync(join(volume, '.VolumeIcon.icns'), 0o600)
        }),
      ],
      [
        'something else',
        withTheApp,
        inVolume((volume) => {
          writeFileSync(join(volume, 'other'), '')
        }),
      ],
      [
        'attributes of a file apart',
        withTheApp,
        inVolume((volume) => {
          writeFileSync(join(volume, '._Applications'), '')
        }),
      ],
      [
        'a volume that others can write',
        withTheApp,
        inVolume((volume) => {
          chmodSync(volume, 0o777)
        }),
      ],
      [
        'another executable in the image',
        'the package has the executable',
        inVolume((volume) => {
          writeFileSync(join(volume, name, 'Contents/MacOS/conduit'), 'another')
        }),
      ],
      [
        'the compiled one written again',
        'the package has the executable',
        (_, compiled) => {
          writeFileSync(compiled, Buffer.concat([executable, Buffer.alloc(1)]))
        },
      ],
      [
        'attributes in the archive',
        'the attributes in the package',
        (bundle) => {
          command('xattr', '-w', 'com.example.kept', 'extended attribute', join(bundle, 'macos', name))
          command('tar', '-czf', join(bundle, archive), '-C', join(bundle, 'macos'), name)
        },
      ],
      [
        'one more package',
        'the packages',
        (bundle) => {
          writeFileSync(join(bundle, 'other.sig'), '')
        },
      ],
    ])("doesn't take them with %s", (_, error, change) => {
      const { error: said, exitCode, left } = look(change)

      expect(exitCode).toBe(1)
      expect(said).toContain(error)
      expect(left).toEqual([])
    })

    test("doesn't take what macOS would write in the volume even so, nor says what it is", () => {
      const { bundle, compiled, exitCode } = make({ env: { LOGS: '1' } })

      expect(exitCode).toBe(0)

      const { error } = runScript(join(import.meta.dir, 'release-conduit-packages.ts'), ['macos', compiled, bundle])

      expect(error).toContain(notOnlyOurs)
      expect(error).not.toMatch(/fseventsd-uuid|synthetic/)
      expect(error).not.toContain(new Bun.CryptoHasher('sha256').update('synthetic\n').digest('hex'))
    })

    test("doesn't say, nor read, what else is in the volume", () => {
      const { error } = look(
        inVolume((volume) => {
          writeFileSync(join(volume, 'private name'), 'synthetic')
        }),
      )

      expect(error).toContain(withTheApp)
      expect(error).not.toContain('private name')
      expect(error).not.toContain(new Bun.CryptoHasher('sha256').update('synthetic').digest('hex'))
    })

    test.each([
      { env: { ICON: '0' }, error: 'has its icon: 0' },
      { env: { VOLUME: 'other' }, error: 'VolumeName: other' },
      { env: { FILESYSTEM: '' }, error: 'FilesystemType: unknown' },
      { env: { FILESYSTEM: '<key>FilesystemType</key><string>hfs</string>' }, error: 'FilesystemName: unknown' },
      {
        env: { FILESYSTEM: '<key>FilesystemType</key><string>apfs</string><key>FilesystemName</key><string>APFS</string>' },
        error: 'FilesystemType: apfs',
      },
      { env: { FORMAT: 'UDRO' }, error: `${image} is UDRO, not UDZO` },
    ])('needs what the system says of an image and its volume: $env', ({ env, error }) => {
      const { error: said, exitCode } = look(undefined, () => {
        return env
      })

      expect(exitCode).toBe(1)
      expect(said).toContain(error)
    })
  })

  test('they have the version that Cargo compiles, and nothing else has to say it', () => {
    const repo = temporary()

    for (const file of [
      'release-conduit-packages-image.ts',
      'release-conduit-packages-macos.ts',
      'release-conduit-packages-utils.ts',
      'release-conduit-packages.ts',
      'release-conduit-utils.ts',
    ]) {
      cpSync(join(import.meta.dir, file), join(repo, 'scripts', file))
    }

    for (const file of ['app.json', 'icons/icon.icns']) {
      cpSync(join(conduit, file), join(repo, 'conduit/src-tauri', file))
    }

    writeFileSync(join(repo, 'conduit/src-tauri/Cargo.toml'), '[package]\nversion = "9.9.9"\n')

    const { bundle, error, exitCode } = make({ scripts: join(repo, 'scripts') })

    expect([exitCode, error]).toEqual([0, ''])
    expect(readdirSync(join(bundle, 'dmg'))).toEqual(['Shoma Conduit_9.9.9_aarch64.dmg'])

    const info = join(bundle, 'macos', name, 'Contents/Info.plist')

    expect(JSON.parse(command('plutil', '-convert', 'json', '-o', '-', info))).toMatchObject({
      CFBundleShortVersionString: '9.9.9',
      CFBundleVersion: '9.9.9',
    })
  })
})
