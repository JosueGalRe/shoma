/**
 * Makes the macOS packages of a Conduit that's already compiled, without signing them: the `.app`, its `.app.tar.gz` for
 * the updaters, and the disk image to install it by hand. They're where `release-conduit-packages.ts` looks for them,
 * which is what says whether they're right.
 *
 * `bun scripts/release-conduit-packages-macos.ts <executable> <bundle directory>`, with a directory that isn't there yet.
 * The disk image is mounted for a moment, out of `/Volumes` and of Finder's sight.
 */
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import config from '../conduit/src-tauri/tauri.conf.json'

import { appName, checkSame, checkValues, packageNames, run, withDirectory } from './release-conduit-packages.ts'

const { identifier, productName, version } = config
const conduit = join(import.meta.dir, '../conduit/src-tauri')
const icon = join(conduit, 'icons/icon.icns')

/** What's compiled has the version of `Cargo.toml` */
export function checkCargo(toml: string): void {
  checkValues(JSON.stringify(Reflect.get(Bun.TOML.parse(toml), 'package')), { version }, 'Cargo.toml')
}

/** The same modes whatever the umask is, and nothing else of the original files, such as their extended attributes */
export function makeApp(app: string, executable: Buffer): void {
  const contents = join(app, 'Contents')
  const info = join(contents, 'Info.plist')

  for (const directory of [app, contents, join(contents, 'MacOS'), join(contents, 'Resources')]) {
    mkdirSync(directory)
    chmodSync(directory, 0o755)
  }

  for (const [path, bytes, mode] of [
    [join(contents, 'MacOS/conduit'), executable, 0o755],
    [join(contents, 'Resources/icon.icns'), readFileSync(icon), 0o644],
  ] as const) {
    writeFileSync(path, bytes)
    chmodSync(path, mode)
  }

  // What the packages have always said
  writeFileSync(
    info,
    JSON.stringify({
      CFBundleDevelopmentRegion: 'English',
      CFBundleDisplayName: productName,
      CFBundleExecutable: 'conduit',
      CFBundleIconFile: 'icon.icns',
      CFBundleIdentifier: identifier,
      CFBundleInfoDictionaryVersion: '6.0',
      CFBundleName: productName,
      CFBundlePackageType: 'APPL',
      CFBundleShortVersionString: version,
      CFBundleVersion: version,
      CSResourcesFileMapped: true,
      LSMinimumSystemVersion: config.bundle.macOS.minimumSystemVersion,
      LSRequiresCarbon: true,
      NSHighResolutionCapable: true,
    }),
  )

  run('plutil', ['-convert', 'xml1', info])
  chmodSync(info, 0o644)
}

/** Without `._*` files or extended headers, which the updaters would take for part of the app, or the builder's name */
export function makeArchive(app: string, archive: string): void {
  run('tar', ['--format', 'gnutar', '--no-mac-metadata', '--numeric-owner', '-czf', archive, '-C', join(app, '..'), appName])
}

/** The `tar` of macOS takes `._*` files for attributes and doesn't list them, but the updaters extract them as any other */
export function checkNoAttributes(archive: string): void {
  const list = run('tar', ['--options', 'tar:!mac-ext', '-tzf', archive]).toString().trim().split('\n')
  const attributes = list.filter((path) => {
    return /(?:^|\/)\._/.test(path)
  })

  checkSame(attributes, [], 'the attributes in the package')
}

/** As it looks when Finder hasn't arranged it: the app, a link to where it goes, and the icon of the volume */
function makeDiskImage(app: string, image: string): void {
  withDirectory((directory) => {
    const source = join(directory, 'source')
    const volumeIcon = join(source, '.VolumeIcon.icns')
    const writable = join(directory, 'writable.dmg')

    mkdirSync(source)
    chmodSync(source, 0o755)
    cpSync(app, join(source, appName), { recursive: true })
    symlinkSync('/Applications', join(source, 'Applications'))
    writeFileSync(volumeIcon, readFileSync(icon))
    chmodSync(volumeIcon, 0o644)
    run('SetFile', ['-c', 'icnC', volumeIcon])
    run('hdiutil', ['create', '-srcfolder', source, '-volname', productName, '-fs', 'HFS+', '-format', 'UDRW', writable])

    withVolume(writable, '-readwrite', (volume) => {
      // Only a mounted volume can say that it has an icon
      run('SetFile', ['-a', 'C', volume])
      rmSync(join(volume, '.fseventsd'), { force: true, recursive: true })
    })

    run('hdiutil', ['convert', writable, '-format', 'UDZO', '-imagekey', 'zlib-level=9', '-o', image])
  })
}

/** Mounts an image out of `/Volumes` and of Finder's sight, in a directory of its own */
export function withVolume(image: string, access: '-readonly' | '-readwrite', work: (volume: string) => void): void {
  const volume = mkdtempSync(join(tmpdir(), 'conduit-volume-'))

  try {
    run('hdiutil', ['attach', access, '-nobrowse', '-noautoopen', '-mountpoint', volume, image])
    work(volume)
  } catch (error) {
    // It may have been mounted even if `attach` failed
    unmount(volume, error)

    throw error
  }

  unmount(volume)
}

/**
 * Something of the system may still be looking at it, so it's asked more than once. Only `rmdir` deletes the directory: it
 * fails while there's a volume in it, or anything else, and never deletes what a volume has.
 */
function unmount(volume: string, cause?: unknown): void {
  for (const force of [[], [], [], ['-force']]) {
    try {
      run('hdiutil', ['detach', ...force, volume])
    } catch {
      // `rmdir` says whether it matters
    }

    try {
      rmdirSync(volume)

      return
    } catch {
      Bun.sleepSync(1000)
    }
  }

  throw new Error(`${volume} is still mounted, so it stays as it is`, { cause })
}

if (import.meta.main) {
  const [executable, directory, ...rest] = Bun.argv.slice(2)

  if (executable === undefined || directory === undefined || rest.length > 0) {
    console.error('usage: release-conduit-packages-macos.ts <executable> <bundle directory>')
    process.exit(2)
  }

  const bundle = resolve(directory)
  const app = join(bundle, 'macos', appName)
  const [image, archive] = packageNames.macos

  checkCargo(readFileSync(join(conduit, 'Cargo.toml'), 'utf8'))

  for (const path of [bundle, join(bundle, 'macos'), join(bundle, 'dmg')]) {
    mkdirSync(path)
  }

  makeApp(app, readFileSync(executable))
  makeArchive(app, join(bundle, archive))
  makeDiskImage(app, join(bundle, image))
  console.log(`Conduit ${version} for macOS, without signing: ${packageNames.macos.join(', ')}`)
}
