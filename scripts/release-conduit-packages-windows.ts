/**
 * Makes the Windows installer of a Conduit that's already compiled, with `conduit/src-tauri/nsis/installer.nsi`, the official
 * NSIS 3.13 and nothing of Tauri's CLI, and checks what's only its own. It runs neither Conduit nor the installer, and
 * `release-conduit-packages.ts windows` checks the rest, as it does with the one of Tauri's CLI.
 *
 * `bun scripts/release-conduit-packages-windows.ts <executable> <bundle directory> <Bin/makensis.exe>`, with a directory that
 * isn't there yet, and `7z` in the `PATH`.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

import config from '../conduit/src-tauri/tauri.conf.json'

import { checkCargo } from './release-conduit-packages-macos.ts'
import { checkMinimumWindows, checkNoWebview } from './release-conduit-packages-minimum.ts'
import { check, checkExecutable, checkPayload, checkSame, packageNames, run } from './release-conduit-packages.ts'

const { identifier, productName, version } = config
const conduit = join(import.meta.dir, '../conduit/src-tauri')
const nsisVersion = 'v3.13'

/** What the installer unpacks for itself while it runs: two of NSIS's own plugins, and the picture of its first page */
const temporary = ['System.dll', 'modern-wizard.bmp', 'nsDialogs.dll']

/** What `makensis` is told. The names are the ones that Tauri's bundler gave to what 0.3.0 left in the computer. */
export function compilerArgs(executable: string, size: number, installer: string): string[] {
  // As VIProductVersion needs it
  check(/^\d+\.\d+\.\d+$/.test(version), `${version} isn't a version for Windows`)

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
  const other = /^.*(?:webview|EdgeUpdate|nsis_tauri_utils).*$/im.exec(log)

  check(compiler === `MakeNSIS ${nsisVersion}`, `${compiler} compiled it`)
  checkNoWebview(log)
  // The template of Tauri may look for it in the registry. This one has no reason to.
  check(other === null, `the installer has something that isn't its own: ${other?.[0] ?? ''}`)
}

/** From 7-Zip's list, as `checkPayload`: all of them, and nothing else */
export function checkTemporary(list: string): void {
  const found = [...list.matchAll(/^Path = \$PLUGINSDIR[/\\](?<name>.+?)\r?$/gm)].map(({ groups }) => {
    return groups?.name ?? ''
  })

  checkSame(found, temporary, 'what the installer unpacks for itself')
}

/** Makes it where `release-conduit-packages.ts` looks for it */
export function makeInstaller(path: string, bundle: string, makensis: string): void {
  const [name = ''] = packageNames.windows
  const installer = join(bundle, name)
  const executable = readFileSync(path)
  // It would take the files of another NSIS
  const env = { ...process.env, NSISCONFDIR: undefined, NSISDIR: undefined }

  checkCargo(readFileSync(join(conduit, 'Cargo.toml'), 'utf8'))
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
  const [executable, bundle, makensis, ...rest] = Bun.argv.slice(2)

  if (executable === undefined || bundle === undefined || makensis === undefined || rest.length > 0) {
    console.error('usage: release-conduit-packages-windows.ts <executable> <bundle directory> <Bin/makensis.exe>')
    process.exit(2)
  }

  makeInstaller(executable, bundle, makensis)
}
