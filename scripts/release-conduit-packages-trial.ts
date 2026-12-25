/**
 * Compares the macOS packages of `release-conduit-packages-macos.ts` with the ones of Tauri's CLI, from the same executable.
 * It's only for `main`, until they take their place: nothing here is handed over, and it changes none of them.
 *
 * `bun scripts/release-conduit-packages-trial.ts <executable> <bundle directory of the CLI> <the other one>`
 */
import { createHash } from 'node:crypto'
import { copyFileSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'

import { checkNoAttributes, readValue, withImage, withVolume } from './release-conduit-packages-macos.ts'
import {
  appName,
  check,
  checkApp,
  checkArchive,
  checkMachO,
  checkPackages,
  checkSame,
  packageNames,
  run,
  withDirectory,
} from './release-conduit-packages.ts'

const icon = readFileSync(join(import.meta.dir, '../conduit/src-tauri/icons/icon.icns'))

/** What each package has, a line for each thing */
interface Contents {
  readonly app: string[]
  readonly archive: string[]
  readonly volume: string[]
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Each one writes its values in another order */
function readInfo(file: string): string {
  const values: object = JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', file]).toString())

  return JSON.stringify(
    Object.entries(values).toSorted(([left], [right]) => {
      return left < right ? -1 : 1
    }),
  )
}

/** Without going through links, or what macOS writes by itself in a volume */
function list(root: string, directory = ''): string[] {
  return readdirSync(join(root, directory)).flatMap((name) => {
    const path = join(directory, name)
    const file = join(root, path)
    const entry = lstatSync(file)
    const mode = (entry.mode & 0o7777).toString(8)

    if (path === '.fseventsd') {
      return []
    }

    if (entry.isSymbolicLink()) {
      return [`${path} link ${readlinkSync(file)}`]
    }

    if (entry.isDirectory()) {
      return [`${path} directory ${mode}`, ...list(root, path)]
    }

    check(entry.isFile(), `${path} is something else`)

    return [`${path} file ${mode} ${name === 'Info.plist' ? readInfo(file) : sha256(readFileSync(file))}`]
  })
}

/** What Finder shows of it, and what it's made of. What the system doesn't say is an error, not a value to compare. */
function describeVolume(volume: string): string[] {
  const info = run('diskutil', ['info', '-plist', volume])
  const mode = (lstatSync(volume).mode & 0o7777).toString(8)

  return [
    `. directory ${mode}`,
    `has its icon: ${run('GetFileInfo', ['-ac', volume]).toString().trim()}`,
    // The last one also says whether it has a journal
    ...['VolumeName', 'FilesystemType', 'FilesystemName'].map((key) => {
      const value = readValue(info, key)

      check(value !== undefined && value !== '', `diskutil doesn't say the ${key} of ${volume}`)

      return `${key}: ${value}`
    }),
  ]
}

/** What the three packages in `bundle` have, once it's all that a release needs of them */
function look(bundle: string, executable: Buffer): Contents {
  const [image, archive] = packageNames.macos
  const app = join(bundle, 'macos', appName)
  const unpacked: string[] = []
  const volume: string[] = []

  checkPackages(bundle, packageNames.macos)
  checkApp(app, executable)
  checkArchive(join(bundle, archive), executable)
  checkNoAttributes(join(bundle, archive))

  withDirectory((directory) => {
    run('tar', ['-xpzf', join(bundle, archive), '-C', directory])
    unpacked.push(...list(directory))
  })

  const format = run('hdiutil', ['imageinfo', '-format', join(bundle, image)])
    .toString()
    .trim()

  check(format === 'UDZO', `${image} is ${format}, not UDZO`)

  // A copy, as somebody may have the package itself attached
  withImage((copy) => {
    copyFileSync(join(bundle, image), copy)

    withVolume(copy, '-readonly', (mounted) => {
      checkApp(join(mounted, appName), executable)
      volume.push(...list(mounted), ...describeVolume(mounted))
    })
  })

  checkSame(
    volume.filter((line) => {
      return !/^(?:\. directory|FilesystemName:)/.test(line) && !line.startsWith(appName)
    }),
    [
      `.VolumeIcon.icns file 644 ${sha256(icon)}`,
      'Applications link /Applications',
      'FilesystemType: hfs',
      'VolumeName: Shoma Conduit',
      'has its icon: 1',
    ],
    'what the disk image has with the app',
  )

  return { app: list(app), archive: unpacked, volume }
}

/** Both have what they need, and the same */
export function checkTrial(path: string, reference: string, trial: string): void {
  const executable = readFileSync(path)

  checkMachO(executable)

  const [expected, found] = [look(reference, executable), look(trial, executable)]

  for (const what of ['app', 'archive', 'volume'] as const) {
    checkSame(found[what], expected[what], `the ${what} made without Tauri's CLI`)
  }

  console.log(`${sha256(executable)}: both ways make the same three packages of it`)
}

if (import.meta.main) {
  const [executable, reference, trial, ...rest] = Bun.argv.slice(2)

  if (executable === undefined || reference === undefined || trial === undefined || rest.length > 0) {
    console.error('usage: release-conduit-packages-trial.ts <executable> <bundle directory of the CLI> <the other one>')
    process.exit(2)
  }

  checkTrial(executable, reference, trial)
}
