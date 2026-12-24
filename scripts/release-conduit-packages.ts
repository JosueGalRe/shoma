/**
 * Whether the packages have the very Conduit that was compiled, and it's the one a release needs. It only reads: nothing
 * is installed or opened, and the disk image is mounted read-only. Signatures are for `release_preflight`, and what's
 * compiled in it for `build.rs`, with `CONDUIT_NATIVE_PACKAGE`.
 *
 * `bun scripts/release-conduit-packages.ts <macos | windows> <executable> <bundle directory>`, with a copy of the
 * executable from before it was bundled, since the bundler writes on it.
 */
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import config from '../conduit/src-tauri/tauri.conf.json'

const { identifier, productName, version } = config
const appName = `${productName}.app`

export const packageNames = {
  macos: [`dmg/${productName}_${version}_aarch64.dmg`, `macos/${appName}.tar.gz`],
  windows: [`nsis/${productName}_${version}_x64-setup.exe`],
}

/** Tauri's own when the config has none, which is only as good as what the executable needs */
const minimumMacos = readMinimumMacos(config.bundle)

const unpatched = Buffer.from('__TAURI_BUNDLE_TYPE_VAR_UNK')
const patched = Buffer.from('__TAURI_BUNDLE_TYPE_VAR_NSS')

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

/** For Apple silicon only, and for no newer macOS than `Info.plist` says. Apple silicon starts at macOS 11. */
export function checkMachO(executable: Buffer): void {
  check(
    executable.readUInt32LE(0) === machOMagic && executable.readUInt32LE(4) === machOArm64,
    "the executable isn't for arm64",
  )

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

    offset += executable.readUInt32LE(offset + 4)
  }

  const expected = Number.parseFloat(minimumMacos) < 11 ? '11.0' : minimumMacos

  checkSame(minimums, [`macOS ${expected}`], 'what the executable is for')
}

/** NSIS's own program is always x86, whatever it installs. `IMAGE_FILE_MACHINE_I386` is 332: 014c. */
export function checkPe(file: Buffer, machine: 'x64' | 'x86', what: string): void {
  const header = file.readUInt32LE(60)

  check(file.toString('latin1', header, header + 4) === 'PE\0\0', `${what} isn't a Windows program`)
  check(file.readUInt16LE(header + 4) === { x64: 0x86_64, x86: 332 }[machine], `${what} isn't ${machine}`)
}

/** What Windows says of a program, as JSON */
export function checkVersions(json: string, what: string): void {
  checkValues(json, { FileVersion: version, ProductVersion: version }, `the versions of ${what}`)
}

/** What the installer leaves in the user's computer, from 7-Zip's list. The rest is NSIS's own, for while it runs. */
export function checkPayload(list: string): void {
  const files = [...list.matchAll(/^Path = (?<path>.+?)\r?$/gm)]
    .map((match) => {
      return match.groups?.path ?? ''
    })
    .filter((path) => {
      return !/^\$PLUGINSDIR[/\\]/.test(path)
    })

  checkSame(files, ['conduit.exe', 'uninstall.exe'], 'what the installer has')
}

/**
 * The bundler writes in the executable which package it's in, for Tauri's updater, and nothing else may change. Without
 * Tauri there's no mark: then the installer must have the executable as it was compiled.
 */
export function withBundleType(executable: Buffer): Buffer {
  const mark = executable.indexOf(unpatched)

  check(mark !== -1, "the executable has no mark for Tauri's updater")
  check(!executable.includes(unpatched, mark + 1), "the executable has more than one mark for Tauri's updater")

  const result = Buffer.from(executable)

  patched.copy(result, mark)

  return result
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
  checkExecutable(run('7z', ['e', '-so', installer, 'conduit.exe']), withBundleType(executable))
}

function readMinimumMacos(bundle: object): string {
  const macos: unknown = Reflect.get(bundle, 'macOS')
  const minimum: unknown = typeof macos === 'object' && macos !== null ? Reflect.get(macos, 'minimumSystemVersion') : undefined

  return typeof minimum === 'string' ? minimum : '10.13'
}

function check(condition: boolean, error: string): asserts condition {
  if (!condition) {
    throw new Error(error)
  }
}

function checkSame(found: string[], expected: string[], what: string): void {
  const [left, right] = [found.toSorted(), expected.toSorted()]

  check(Bun.deepEquals(left, right), `${what}: ${JSON.stringify(left)}. Expected: ${JSON.stringify(right)}`)
}

function checkValues(json: string, expected: Record<string, string>, what: string): void {
  const values: unknown = JSON.parse(json)

  for (const [key, value] of Object.entries(expected)) {
    const found: unknown = typeof values === 'object' && values !== null ? Reflect.get(values, key) : undefined

    check(found === value, `${what}: ${key} is ${String(found)}, not ${value}`)
  }
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function run(command: string, args: string[], env: Record<string, string> = {}): Buffer {
  const { exitCode, stderr, stdout } = Bun.spawnSync([command, ...args], { env: { ...process.env, ...env } })

  check(exitCode === 0, `${command} ended with ${exitCode}: ${stderr.toString()}`)

  return stdout
}

function withDirectory(work: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'conduit-package-'))

  try {
    work(directory)
  } finally {
    rmSync(directory, { recursive: true })
  }
}

if (import.meta.main) {
  const [system, path, bundle, ...rest] = Bun.argv.slice(2)

  if ((system !== 'macos' && system !== 'windows') || path === undefined || bundle === undefined || rest.length > 0) {
    console.error('usage: release-conduit-packages.ts <macos | windows> <executable> <bundle directory>')
    process.exit(2)
  }

  const executable = readFileSync(path)

  console.log(`${sha256(executable)}  the executable, before it was bundled`)
  checkPackages(bundle, packageNames[system])

  for (const name of packageNames[system]) {
    console.log(`${sha256(readFileSync(join(bundle, name)))}  ${name}`)
  }

  if (system === 'macos') {
    checkMacos(bundle, executable)
  } else {
    checkWindows(bundle, path, executable)
  }

  console.log(`Conduit ${version} for ${system}: the packages have that executable`)
}
