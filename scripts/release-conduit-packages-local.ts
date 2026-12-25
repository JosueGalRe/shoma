/**
 * Compiles Conduit and makes its packages in this computer, without signing them. They're to try them: a release only
 * takes the ones that its own jobs make.
 *
 * `bun scripts/release-conduit-packages-local.ts [macos | windows]`: with a system, for its target. Without one, for this
 * computer, and on Linux it only compiles the core. They go to `bundle`, next to the executable, once they're checked. Until
 * then nothing there changes, and then only what has their very names. It downloads nothing but what Cargo needs.
 */
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'

import { check, run } from './release-conduit-packages-utils.ts'
import { withNsis } from './release-conduit-packages-windows.ts'
import { appName, checkApp, packageNames, type System } from './release-conduit-packages.ts'

const conduit = join(import.meta.dir, '../conduit/src-tauri')
const nsis = join(conduit, 'target/nsis-3.13.zip')

const systems = {
  macos: {
    arch: 'arm64',
    outputs: [`macos/${appName}`, ...packageNames.macos],
    platform: 'darwin',
    target: 'aarch64-apple-darwin',
  },
  windows: { arch: 'x64', outputs: packageNames.windows, platform: 'win32', target: 'x86_64-pc-windows-msvc' },
}

/** Says all that it does, and fails if it does */
function start(command: string, args: string[], stdout: 'inherit' | 'pipe' = 'inherit'): string {
  const result = Bun.spawnSync([command, ...args], { cwd: conduit, stderr: 'inherit', stdout })

  check(result.exitCode === 0, `${command} ended with ${result.exitCode}`)

  return result.stdout?.toString() ?? ''
}

/** Gives the executable that Cargo says it is, wherever this computer's settings put it: another one may be an old one */
function compile(args: string[]): string {
  const said = start('cargo', ['build', '--release', '--locked', '--message-format=json-render-diagnostics', ...args], 'pipe')

  const [executable, ...others] = said
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      const { executable: path, target } = JSON.parse(line)

      return typeof path === 'string' && target.name === 'conduit' ? [path] : []
    })

  check(executable !== undefined && others.length === 0, "Cargo doesn't say which executable it is")

  return executable
}

/** Before compiling, which takes minutes */
function checkTools(system: System): void {
  if (system === 'macos') {
    // Those of Xcode, or of its command line tools
    for (const tool of ['SetFile', 'GetFileInfo']) {
      run('xcrun', ['--find', tool])
    }

    return
  }

  check(existsSync(nsis), `${nsis} isn't there. The address of the official one is in release-conduit-packages-windows.ts`)

  // The second one reads the version of what they make
  for (const tool of ['7z', 'pwsh']) {
    check(Bun.which(tool) !== null, `${tool} isn't in the PATH`)
  }

  withNsis(nsis, () => {
    // Its hash is right, and it can be unpacked
  })
}

/** Only what a build leaves is replaced: anything else in its place, or inside of it, is an error, and so is a link */
function checkReplaceable(old: string, made: string): void {
  const [found, expected] = [lstatSync(old, { throwIfNoEntry: false }), lstatSync(made, { throwIfNoEntry: false })]

  if (found === undefined) {
    return
  }

  check(
    (found.isFile() && expected?.isFile() === true) || (found.isDirectory() && expected?.isDirectory() === true),
    `${old} isn't what a build leaves there. Move it to another place`,
  )

  if (found.isDirectory()) {
    for (const name of readdirSync(old)) {
      checkReplaceable(join(old, name), join(made, name))
    }
  }
}

/** All of them or none. What was there goes to `previous`, and comes back if any of them can't take its place. */
export function replaceOutputs(
  made: string,
  bundle: string,
  { outputs, previous }: { outputs: string[]; previous: string },
): void {
  const moved: [string, string][] = []

  const move = (from: string, to: string): void => {
    mkdirSync(dirname(to), { recursive: true })
    renameSync(from, to)
    moved.unshift([from, to])
  }

  for (const output of outputs) {
    checkReplaceable(join(bundle, output), join(made, output))
  }

  try {
    for (const output of outputs) {
      if (existsSync(join(bundle, output))) {
        move(join(bundle, output), join(previous, output))
      }

      move(join(made, output), join(bundle, output))
    }
  } catch (error) {
    for (const [from, to] of moved) {
      try {
        renameSync(to, from)
      } catch (error_) {
        console.error(`${to} can't go back to ${from}: ${String(error_)}`)
      }
    }

    throw error
  }
}

function hasFiles(directory: string): boolean {
  return (
    existsSync(directory) &&
    readdirSync(directory, { recursive: true, withFileTypes: true }).some((entry) => {
      return !entry.isDirectory()
    })
  )
}

function makePackages(system: System, executable: string): void {
  const { outputs } = systems[system]
  const bundle = join(dirname(executable), 'bundle')
  // In the same disk, so that they only have to be renamed
  const work = mkdtempSync(join(dirname(executable), 'bundle-'))
  const [compiled, made, previous] = [join(work, basename(executable)), join(work, 'made'), join(work, 'previous')]
  let isPlaced = false

  try {
    copyFileSync(executable, compiled)

    start(process.execPath, [
      join(import.meta.dir, `release-conduit-packages-${system}.ts`),
      compiled,
      made,
      ...(system === 'windows' ? [nsis] : []),
    ])

    start(process.execPath, [join(import.meta.dir, 'release-conduit-packages.ts'), system, compiled, made])

    if (system === 'macos') {
      checkApp(join(made, 'macos', appName), readFileSync(compiled))
    }

    replaceOutputs(made, bundle, { outputs, previous })
    isPlaced = true
  } finally {
    if (isPlaced || !hasFiles(previous)) {
      rmSync(work, { force: true, recursive: true })
    } else {
      console.error(`What couldn't go back to ${bundle} stays in ${previous}`)
    }
  }

  console.log(`Made now, without signing, in ${bundle}: ${outputs.join(', ')}`)

  const others = [...new Set(outputs.map(dirname))].flatMap((directory) => {
    return readdirSync(join(bundle, directory))
      .map((name) => {
        return `${directory}/${name}`
      })
      .filter((path) => {
        return !outputs.includes(path)
      })
  })

  if (others.length > 0) {
    console.log(`Already there, and not of this build: ${others.join(', ')}`)
  }
}

if (import.meta.main) {
  const [asked, ...rest] = Bun.argv.slice(2)
  const { arch, platform } = process

  if ((asked !== undefined && asked !== 'macos' && asked !== 'windows') || rest.length > 0) {
    console.error('usage: release-conduit-packages-local.ts [macos | windows]')
    process.exit(2)
  }

  if (asked === undefined && platform === 'linux') {
    start('cargo', ['build', '--release', '--locked'])
    console.log("Only the core: there's no app for Linux, nor packages")
  } else {
    const system = asked ?? (platform === 'darwin' ? 'macos' : 'windows')
    const { arch: own, platform: needed, target } = systems[system]

    check(platform === needed, `the packages for ${system} are only made there, and this is ${platform}`)
    check(asked !== undefined || arch === own, `there are no packages for ${platform} ${arch}, only for ${target}`)
    checkTools(system)
    makePackages(system, compile(asked === undefined ? [] : ['--target', target]))
  }
}
