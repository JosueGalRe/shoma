/**
 * Whether the packages have the very Conduit that was compiled, and it's the one a release needs. It only reads: nothing
 * is installed or opened, and the disk image is mounted read-only. Signatures are for `release_preflight`, and what's
 * compiled in it for `build.rs`, with `CONDUIT_NATIVE_PACKAGE`.
 *
 * `bun scripts/release-conduit-packages.ts <macos | windows> <executable> <bundle directory>`, with a copy of the
 * executable from before it was bundled, which the bundler must leave as it was.
 *
 * With one more directory, it leaves the packages there under their published names, and what they are in the step's
 * output, apart from them, if `TARGET`, which they were compiled for, is theirs. `… received <tag> <downloads>
 * <directory>` is for who signs them: with both outputs in `MACOS` and `WINDOWS`, and what each job left in `macos` and
 * `windows` of the downloads, it puts the three together in a new directory if they're those, from this same commit.
 */
import { createHash } from 'node:crypto'
import { appendFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import config from '../conduit/src-tauri/tauri.conf.json'

import { parseConduitTag, publishedNames } from './release-conduit-utils.ts'

const { identifier, productName, version } = config

export const appName = `${productName}.app`

export const packageNames = {
  macos: [`dmg/${productName}_${version}_aarch64.dmg`, `macos/${appName}.tar.gz`],
  windows: [`nsis/${productName}_${version}_x64-setup.exe`],
}

const published = publishedNames(version)

/** What each job hands over, with its packages in the order of `packageNames` */
const handovers = {
  macos: { packages: [published.dmg, published.macos], target: 'aarch64-apple-darwin' },
  windows: { packages: [published.windows], target: 'x86_64-pc-windows-msvc' },
}

export type System = keyof typeof packageNames

interface Handover {
  readonly bundle: string
  readonly commit: string
  readonly digests: string[]
  readonly directory: string
  /** What the job compiled for, by itself */
  readonly target: string | undefined
}

const minimumMacos = config.bundle.macOS.minimumSystemVersion

/** `desktop::ICON`: without it neither the window nor the tray open */
const windowsIcon = 32_512

/** Nothing else that could be published by mistake, a signature included */
export function checkPackages(bundle: string, expected: string[]): void {
  const found = readdirSync(bundle, { recursive: true })
    .map((path) => {
      return String(path).replaceAll('\\', '/')
    })
    .filter((path) => {
      return /\.(?:dmg|exe|gz|msi|sig|zip)$/i.test(path)
    })

  checkSame(found, expected, 'the packages')
}

/** An `.app` exactly as the updaters take it, 0.3.0's included, with `executable` in it */
export function checkApp(app: string, executable: Buffer): void {
  const modes = ['.', ...readdirSync(app, { recursive: true })].map((path) => {
    const entry = lstatSync(join(app, String(path)))
    // Reading from anything else, such as a pipe, may never end
    const [kind = 'other'] = [
      entry.isFile() && 'file',
      entry.isDirectory() && 'directory',
      entry.isSymbolicLink() && 'link',
    ].filter((is) => {
      return is !== false
    })

    return `${String(path)} ${kind} ${(entry.mode & 0o7777).toString(8)}`
  })

  checkSame(
    modes,
    [
      '. directory 755',
      'Contents directory 755',
      'Contents/Info.plist file 644',
      'Contents/MacOS directory 755',
      'Contents/MacOS/conduit file 755',
      'Contents/Resources directory 755',
      'Contents/Resources/icon.icns file 644',
    ],
    'what the app has',
  )

  checkValues(
    run('plutil', ['-convert', 'json', '-o', '-', join(app, 'Contents/Info.plist')]).toString(),
    {
      CFBundleExecutable: 'conduit',
      CFBundleIconFile: 'icon.icns',
      CFBundleIdentifier: identifier,
      CFBundleShortVersionString: version,
      CFBundleVersion: version,
      LSMinimumSystemVersion: minimumMacos,
    },
    'Info.plist',
  )

  const icon = readFileSync(join(import.meta.dir, '../conduit/src-tauri/icons/icon.icns'))

  check(readFileSync(join(app, 'Contents/Resources/icon.icns')).equals(icon), "the app's icon is another one")
  checkExecutable(readFileSync(join(app, 'Contents/MacOS/conduit')), executable)
}

/** `MH_MAGIC_64` (feedfacf) and `CPU_TYPE_ARM64` (0100000c). In decimal: the formatter and the linter want other letters. */
const machOMagic = 4_277_009_103
const machOArm64 = 16_777_228
/** `LC_LOAD_DYLIB`, `LC_LAZY_LOAD_DYLIB`, and the weak, reexported and upward ones */
const machOLibraries = new Set([12, 32, 2_147_483_672, 2_147_483_679, 2_147_483_683])

/**
 * For Apple silicon only, for the macOS that `Info.plist` says, and without a webview in what it opens with. NSH has the
 * path of WebKit in it, for a component of its own that Conduit doesn't use, so the path alone says nothing.
 */
export function checkMachO(executable: Buffer): void {
  check(
    executable.readUInt32LE(0) === machOMagic && executable.readUInt32LE(4) === machOArm64,
    "the executable isn't for arm64",
  )

  const libraries: string[] = []
  const minimums: string[] = []
  let offset = 32

  for (let command = executable.readUInt32LE(16); command > 0; command -= 1) {
    // LC_BUILD_VERSION
    if (executable.readUInt32LE(offset) === 0x32) {
      const platform = executable.readUInt32LE(offset + 8) === 1 ? 'macOS' : 'another system'
      const patch = executable.readUInt8(offset + 12)

      minimums.push(
        `${platform} ${executable.readUInt16LE(offset + 14)}.${executable.readUInt8(offset + 13)}${patch === 0 ? '' : `.${patch}`}`,
      )
    }

    if (machOLibraries.has(executable.readUInt32LE(offset))) {
      const start = offset + executable.readUInt32LE(offset + 8)

      libraries.push(executable.toString('latin1', start, executable.indexOf(0, start)))
    }

    offset += executable.readUInt32LE(offset + 4)
  }

  const webviews = libraries.filter((library) => {
    return /webkit|javascriptcore/i.test(library)
  })

  checkSame(minimums, [`macOS ${minimumMacos}`], 'what the executable is for')
  check(libraries.length > 0, 'the executable opens with no library, so it was read wrong')
  checkSame(webviews, [], 'the webview the executable opens with')
}

/** NSIS's own program is always x86, whatever it installs. `IMAGE_FILE_MACHINE_I386` is 332: 014c. */
export function checkPe(file: Buffer, machine: 'x64' | 'x86', what: string): void {
  const header = file.readUInt32LE(60)

  check(file.toString('latin1', header, header + 4) === 'PE\0\0', `${what} isn't a Windows program`)
  check(file.readUInt16LE(header + 4) === { x64: 0x86_64, x86: 332 }[machine], `${what} isn't ${machine}`)
}

/**
 * That Conduit opens in a Windows with nothing else installed: neither the Visual C++ runtime nor WebView2, and with the
 * icon and the manifest that `build.rs` gives it. For x64 only, after `checkPe`.
 */
export function checkNeeds(executable: Buffer): void {
  const header = executable.readUInt32LE(60) + 24
  const sections = header + executable.readUInt16LE(header - 4)
  /** Where in the file is what will be at this address */
  const at = (address: number): number => {
    for (let index = 0; index < executable.readUInt16LE(header - 18); index += 1) {
      const section = sections + index * 40
      const offset = address - executable.readUInt32LE(section + 12)

      if (offset >= 0 && offset < executable.readUInt32LE(section + 16)) {
        return executable.readUInt32LE(section + 20) + offset
      }
    }

    throw new Error(`the executable has nothing at ${address}`)
  }
  const directory = (index: number): number => {
    return executable.readUInt32LE(header + 112 + index * 8)
  }
  /** The libraries it opens with, or the ones it loads later, each entry of `size` with the address of its name at `name` */
  const libraries = (index: number, size: number, name: number): string[] => {
    const found: string[] = []
    const table = directory(index)

    for (let entry = table === 0 ? 0 : at(table) + name; entry !== 0; entry += size) {
      const address = executable.readUInt32LE(entry)

      if (address === 0) {
        break
      }

      const start = at(address)

      found.push(executable.toString('latin1', start, executable.indexOf(0, start)))
    }

    return found
  }
  const imported = [...libraries(1, 20, 12), ...libraries(13, 32, 4)]
  const others = imported.filter((library) => {
    return /^(?:concrt|msvcp|vcruntime|webview2)/i.test(library)
  })

  check(imported.length > 0, 'the executable imports nothing, so it was read wrong')
  checkSame(others, [], 'what the executable needs that a Windows may not have')

  check(directory(2) !== 0, 'the executable has no resources')

  const resources = at(directory(2))
  /** What is under `id` in the list at `offset`, if anything */
  const find = (offset: number | undefined, id: number): number | undefined => {
    if (offset === undefined) {
      return undefined
    }

    const list = resources + offset
    const count = executable.readUInt16LE(list + 12) + executable.readUInt16LE(list + 14)

    for (let entry = list + 16; entry < list + 16 + count * 8; entry += 8) {
      if (executable.readUInt32LE(entry) === id) {
        // Without the bit that says it's another list
        return executable.readUInt32LE(entry + 4) % 0x80_00_00_00
      }
    }

    return undefined
  }

  // RT_GROUP_ICON and RT_MANIFEST
  check(find(find(0, 14), windowsIcon) !== undefined, `the executable has no icon ${windowsIcon}`)
  check(find(find(0, 24), 1) !== undefined, 'the executable has no manifest')
  check(executable.includes('Microsoft.Windows.Common-Controls'), "the manifest doesn't ask for the Common Controls")
}

/** What Windows says of a program, as JSON */
export function checkVersions(json: string, what: string): void {
  checkValues(json, { FileVersion: version, ProductVersion: version }, `the versions of ${what}`)
}

/**
 * What the installer leaves in the user's computer, from 7-Zip's list. The rest is NSIS's own, for while it runs: a plugin
 * is only there if something calls it, and the one that downloads is for WebView2.
 */
export function checkPayload(list: string): void {
  const paths = [...list.matchAll(/^Path = (?<path>.+?)\r?$/gm)].map((match) => {
    return match.groups?.path ?? ''
  })
  const files = paths.filter((path) => {
    return !/^\$PLUGINSDIR[/\\]/.test(path)
  })
  const webview = paths.filter((path) => {
    return /nsisdl|inetc|webview|edge/i.test(path)
  })

  checkSame(webview, [], 'what the installer has for WebView2')
  checkSame(files, ['conduit.exe', 'uninstall.exe'], 'what the installer has')
}

export function checkExecutable(found: Buffer, expected: Buffer): void {
  check(found.equals(expected), `the package has the executable ${sha256(found)}, not ${sha256(expected)}`)
}

/** `package` is a `.app.tar.gz`, whose only root is the app: 0.3.0 drops the first directory without looking at it */
export function checkArchive(file: string, executable: Buffer): void {
  const list = run('tar', ['-tzf', file]).toString().trim().split('\n')
  const modes = run('tar', ['-tvzf', file]).toString().trim().split('\n')

  check(
    list.every((path) => {
      return path === appName || path.startsWith(`${appName}/`)
    }),
    `${appName} isn't the only thing in the package`,
  )

  // `tar` resolves hard links, and may leave out special permissions, as it extracts them
  check(
    modes.every((entry) => {
      return /^(?:drwxr-xr-x|-rwxr-xr-x|-rw-r--r--) /.test(entry)
    }),
    `the package has links or other permissions:\n${modes.join('\n')}`,
  )

  withDirectory((directory) => {
    run('tar', ['-xpzf', file, '-C', directory])
    checkApp(join(directory, appName), executable)
  })
}

/** Leaves the packages in `directory`, if they're still the ones with these digests, and says what they are */
export function handOver(system: System, { bundle, commit, digests, directory, target: compiled }: Handover): string {
  const { packages, target } = handovers[system]

  check(compiled === target, `the ${system} packages were compiled for ${compiled ?? 'an unknown target'}, not ${target}`)
  mkdirSync(directory)

  for (const [index, name] of packageNames[system].entries()) {
    const bytes = readFileSync(join(bundle, name))

    check(sha256(bytes) === digests[index], `${name} changed as it was checked`)
    writeFileSync(join(directory, packages[index] ?? ''), bytes)
  }

  return JSON.stringify({ commit, digests, target, version })
}

/**
 * `said` is what each job said in its output, and `downloads` has what each one left, apart: together, one could hide
 * another with its name. Only once all of it is right are the three in `directory`, which is new. None is opened.
 */
export function receive(
  said: Record<System, string | undefined>,
  downloads: string,
  { commit, directory, tag }: { readonly commit: string; readonly directory: string; readonly tag: string },
): void {
  const received: [string, Buffer][] = []

  check(parseConduitTag(tag)?.version === version, `${tag} isn't the tag of Conduit ${version}`)
  checkSame(readdirSync(downloads), ['macos', 'windows'], 'the downloads')

  for (const system of ['macos', 'windows'] as const) {
    const { packages, target } = handovers[system]
    const from = join(downloads, system)
    const handover = said[system] ?? ''

    check(handover !== '', `the ${system} job said nothing of its packages`)
    checkValues(handover, { commit, target, version }, `what the ${system} job made`)
    check(lstatSync(from).isDirectory(), `${system} is a link, or not a directory`)
    checkSame(readdirSync(from), packages, `the packages received from the ${system} job`)

    const files = packages.map((name): [string, Buffer] => {
      const file = join(from, name)
      const entry = lstatSync(file)

      check(entry.isFile() && entry.nlink === 1, `${name} is a link, or not a file`)

      return [name, readFileSync(file)]
    })

    checkDigests(system, handover, files)
    received.push(...files)
  }

  mkdirSync(directory)

  for (const [name, bytes] of received) {
    writeFileSync(join(directory, name), bytes)
  }
}

/** Whether these are the bytes that a job says it made, in the order of `handovers`, so none passes for another */
export function checkDigests(system: System, handover: string, files: [string, Buffer][]): void {
  const names = files.map(([name]) => {
    return name
  })
  const found = JSON.stringify(
    files.map(([, bytes]) => {
      return sha256(bytes)
    }),
  )
  const expected = JSON.stringify(Reflect.get(JSON.parse(handover), 'digests'))

  check(found === expected, `${names.join(' and ')}: ${found}, but the ${system} job made ${expected}`)
}

function checkMacos(bundle: string, executable: Buffer): void {
  checkMachO(executable)
  checkArchive(join(bundle, 'macos', `${appName}.tar.gz`), executable)

  withDirectory((directory) => {
    const volume = join(directory, 'volume')

    mkdirSync(volume)

    run('hdiutil', [
      'attach',
      '-readonly',
      '-nobrowse',
      '-noautoopen',
      '-mountpoint',
      volume,
      join(bundle, 'dmg', `${productName}_${version}_aarch64.dmg`),
    ])

    try {
      checkApp(join(volume, appName), executable)
    } finally {
      run('hdiutil', ['detach', '-force', volume])
    }
  })
}

/** Windows reads them itself, without opening the program, whose path goes apart from the command */
function readVersions(program: string): string {
  const command = `[Diagnostics.FileVersionInfo]::GetVersionInfo($env:PROGRAM) | Select-Object FileVersion, ProductVersion | ConvertTo-Json`

  return run('pwsh', ['-NoProfile', '-NonInteractive', '-Command', command], { PROGRAM: resolve(program) }).toString()
}

function checkWindows(bundle: string, path: string, executable: Buffer): void {
  const installer = join(bundle, 'nsis', `${productName}_${version}_x64-setup.exe`)
  const list = run('7z', ['l', '-slt', '-ba', installer]).toString()

  console.log(list.match(/^Path = .+$/gm)?.join('\n'))
  checkPayload(list)
  checkPe(readFileSync(installer), 'x86', 'the installer')
  checkPe(executable, 'x64', 'the executable')
  checkVersions(readVersions(installer), 'the installer')
  checkVersions(readVersions(path), 'the executable')
  checkNeeds(executable)
  checkExecutable(run('7z', ['e', '-so', installer, 'conduit.exe']), executable)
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

function sha256(bytes: Buffer): string {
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

export function headCommit(): string {
  return run('git', ['-C', import.meta.dir, 'rev-parse', 'HEAD'])
    .toString()
    .trim()
}

function checkBundled(system: System, path: string, [bundle, directory]: [string, string?]): void {
  const executable = readFileSync(path)

  console.log(`${sha256(executable)}  the executable, before it was bundled`)
  checkPackages(bundle, packageNames[system])

  const digests = packageNames[system].map((name) => {
    const digest = sha256(readFileSync(join(bundle, name)))

    console.log(`${digest}  ${name}`)

    return digest
  })

  if (system === 'macos') {
    checkMacos(bundle, executable)
  } else {
    checkWindows(bundle, path, executable)
  }

  if (directory !== undefined) {
    const { GITHUB_OUTPUT: output, TARGET: target } = process.env

    check(output !== undefined, "there's no GITHUB_OUTPUT to say what the packages are")
    appendFileSync(output, `${system}=${handOver(system, { bundle, commit: headCommit(), digests, directory, target })}\n`)
  }

  console.log(`Conduit ${version} for ${system}: the packages have that executable`)
}

if (import.meta.main) {
  const [command, first, second, third, ...rest] = Bun.argv.slice(2)

  if (command === 'received' && first !== undefined && second !== undefined && third !== undefined && rest.length === 0) {
    const { MACOS, WINDOWS } = process.env

    receive({ macos: MACOS, windows: WINDOWS }, second, { commit: headCommit(), directory: third, tag: first })
    console.log(`${first}: these are the three packages its jobs made`)
  } else if (
    (command === 'macos' || command === 'windows') &&
    first !== undefined &&
    second !== undefined &&
    rest.length === 0
  ) {
    checkBundled(command, first, [second, third])
  } else {
    console.error('usage: release-conduit-packages.ts <macos | windows> <executable> <bundle directory> [directory]')
    console.error('       release-conduit-packages.ts received <tag> <downloads> <directory>')
    process.exit(2)
  }
}
