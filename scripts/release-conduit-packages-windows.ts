/**
 * Makes the Windows installer of a Conduit that's already compiled, with `conduit/src-tauri/nsis/installer.nsi` and the
 * official NSIS 3.13, and checks what's said as it's made. It runs neither Conduit nor the installer, and
 * `release-conduit-packages.ts windows` checks the rest.
 *
 * `bun scripts/release-conduit-packages-windows.ts <executable> <bundle directory> <nsis-3.13.zip>`, with a directory that
 * isn't there yet, and `7z` in the `PATH`. It downloads nothing, and unpacks NSIS for itself only if it's the official one:
 * https://sourceforge.net/projects/nsis/files/NSIS%203/3.13/nsis-3.13.zip/download
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

import config from '../conduit/src-tauri/app.json'

import { checkMinimumWindows, checkNoWebview } from './release-conduit-packages-minimum.ts'
import { check, checkSame, run, sha256, version, withDirectory } from './release-conduit-packages-utils.ts'
import { checkExecutable, checkPayload, packageNames } from './release-conduit-packages.ts'

const { identifier, name: productName } = config
const conduit = join(import.meta.dir, '../conduit/src-tauri')
const nsisVersion = 'v3.13'
const nsisDigest = 'ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8'

/** What the installer unpacks for itself while it runs: two of NSIS's own plugins, and the picture of its first page */
const temporary = ['System.dll', 'modern-wizard.bmp', 'nsDialogs.dll']

/** What `makensis` is told. The names are the ones that Tauri's bundler gave to what 0.3.0 left in the computer. */
export function compilerArgs(executable: string, size: number, installer: string): string[] {
  const values = {
    BUNDLEID: identifier,
    EXECUTABLE: resolve(executable),
    OUTFILE: resolve(installer),
    PRODUCTNAME: productName,
    PUBLISHER: identifier.split('.')[1] ?? '',
    SIZE: String(Math.ceil(size / 1024)),
    VERSION: version,
  }

  return [
    // Nor what the computer has for every script
    '/NOCONFIG',
    ...'/INPUTCHARSET UTF8 /OUTPUTCHARSET UTF8'.split(' '),
    '/V4',
    // A variable that isn't there, or a function that nothing calls, is only a warning
    '/WX',
    ...Object.entries(values).map(([name, value]) => {
      return `/D${name}=${value}`
    }),
    join(conduit, 'nsis', 'installer.nsi'),
  ]
}

/** By what `makensis` said, it refuses an old Windows first and has nothing to do with WebView2, nor with Tauri's plugin */
export function checkLog(log: string): void {
  const compiler = checkMinimumWindows(log)
  const plugin = /^.*nsis_tauri_utils.*$/im.exec(log)

  check(compiler === `MakeNSIS ${nsisVersion}`, `${compiler} compiled it`)
  checkNoWebview(log)
  check(plugin === null, `the installer has something that isn't its own: ${plugin?.[0] ?? ''}`)
}

/** From 7-Zip's list, as `checkPayload`: all of them, and nothing else */
export function checkTemporary(list: string): void {
  const found = [...list.matchAll(/^Path = \$PLUGINSDIR[/\\](?<name>.+?)\r?$/gm)].map(({ groups }) => {
    return groups?.name ?? ''
  })

  checkSame(found, temporary, 'what the installer unpacks for itself')
}

/** Gives the `makensis` of that file, which nobody else can change once it's known to be the official one */
export function withNsis(file: string, work: (makensis: string) => void): void {
  const bytes = readFileSync(file)

  check(sha256(bytes) === nsisDigest, `${file} isn't the official NSIS ${nsisVersion}: ${sha256(bytes)}`)

  withDirectory((directory) => {
    const zip = join(directory, 'nsis.zip')

    writeFileSync(zip, bytes)
    run('7z', ['x', `-o${directory}`, zip])
    work(join(directory, 'nsis-3.13', 'Bin', 'makensis.exe'))
  })
}

/** Makes it where `release-conduit-packages.ts` looks for it */
export function makeInstaller(path: string, bundle: string, makensis: string): void {
  const [name = ''] = packageNames.windows
  const installer = join(bundle, name)
  const executable = readFileSync(path)
  // It would take the files of another NSIS
  const env = { ...process.env, NSISCONFDIR: undefined, NSISDIR: undefined }

  check(isAbsolute(makensis), `${makensis} isn't the whole path of makensis`)

  const said = Bun.spawnSync([makensis, '/VERSION'], { env }).stdout.toString().trim()

  check(said === nsisVersion, `${makensis} isn't NSIS ${nsisVersion}: ${said}`)
  mkdirSync(bundle)
  mkdirSync(dirname(installer))

  const { exitCode, stderr, stdout } = Bun.spawnSync([makensis, ...compilerArgs(path, executable.length, installer)], { env })
  const log = stdout.toString()

  // All of it, or nobody would know why it failed
  console.log(log)
  check(exitCode === 0, `makensis ended with ${exitCode}: ${stderr.toString()}`)
  checkLog(log)

  const list = run('7z', ['l', '-slt', '-ba', installer]).toString()

  checkPayload(list)
  checkTemporary(list)
  checkExecutable(run('7z', ['e', '-so', installer, 'conduit.exe']), executable)
  checkExecutable(readFileSync(path), executable)
  console.log(`${name} has that executable, and only what it needs to install it`)
}

if (import.meta.main) {
  const [executable, bundle, nsis, ...rest] = Bun.argv.slice(2)

  if (executable === undefined || bundle === undefined || nsis === undefined || rest.length > 0) {
    console.error('usage: release-conduit-packages-windows.ts <executable> <bundle directory> <nsis-3.13.zip>')
    process.exit(2)
  }

  withNsis(nsis, (makensis) => {
    makeInstaller(executable, bundle, makensis)
  })
}
