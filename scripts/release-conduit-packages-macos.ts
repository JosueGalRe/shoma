/**
 * Makes the macOS packages of a Conduit that's already compiled, without signing them: the `.app`, its `.app.tar.gz` for
 * the updaters, and the disk image to install it by hand. They're where `release-conduit-packages.ts` looks for them,
 * which is what says whether they're right.
 *
 * `bun scripts/release-conduit-packages-macos.ts <executable> <bundle directory>`, with a directory that isn't there yet.
 * The disk image is mounted for a moment, out of `/Volumes` and of Finder's sight.
 */
import { chmodSync, cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import config from '../conduit/src-tauri/app.json'

import { withImage, withVolume } from './release-conduit-packages-image.ts'
import { run, version } from './release-conduit-packages-utils.ts'
import { appName, packageNames } from './release-conduit-packages.ts'

const { identifier, minimumMacos, name: productName } = config
const conduit = join(import.meta.dir, '../conduit/src-tauri')
const icon = join(conduit, 'icons/icon.icns')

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
      LSMinimumSystemVersion: minimumMacos,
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

/** As it looks when Finder hasn't arranged it: the app, a link to where it goes, and the icon of the volume */
function makeDiskImage(app: string, image: string): void {
  withImage((writable) => {
    const source = join(dirname(writable), 'source')
    const volumeIcon = join(source, '.VolumeIcon.icns')
    const events = join(source, '.fseventsd')

    mkdirSync(source)
    chmodSync(source, 0o755)
    cpSync(app, join(source, appName), { recursive: true })
    symlinkSync('/Applications', join(source, 'Applications'))
    writeFileSync(volumeIcon, readFileSync(icon))
    chmodSync(volumeIcon, 0o644)
    run('SetFile', ['-c', 'icnC', volumeIcon])
    // From the first time it's mounted, macOS keeps no record in it of what changes, nor of who made it
    mkdirSync(events)
    chmodSync(events, 0o700)
    writeFileSync(join(events, 'no_log'), '')
    chmodSync(join(events, 'no_log'), 0o600)
    run('hdiutil', ['create', '-srcfolder', source, '-volname', productName, '-fs', 'HFS+', '-format', 'UDRW', writable])

    withVolume(writable, '-readwrite', (volume) => {
      // Only a mounted volume can say that it has an icon
      run('SetFile', ['-a', 'C', volume])
    })

    run('hdiutil', ['convert', writable, '-format', 'UDZO', '-imagekey', 'zlib-level=9', '-o', image])
  })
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

  for (const path of [bundle, join(bundle, 'macos'), join(bundle, 'dmg')]) {
    mkdirSync(path)
  }

  makeApp(app, readFileSync(executable))
  makeArchive(app, join(bundle, archive))
  makeDiskImage(app, join(bundle, image))
  console.log(`Conduit ${version} for macOS, without signing: ${packageNames.macos.join(', ')}`)
}
