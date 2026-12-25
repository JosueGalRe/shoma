/**
 * Makes the macOS packages of a Conduit that's already compiled, without signing them: the `.app`, its `.app.tar.gz` for
 * the updaters, and the disk image to install it by hand. They're where `release-conduit-packages.ts` looks for them,
 * which is what says whether they're right.
 *
 * `bun scripts/release-conduit-packages-macos.ts <executable> <bundle directory>`, with a directory that isn't there yet.
 * The disk image is mounted for a moment, out of `/Volumes` and of Finder's sight. If it can't be told for sure that it's
 * detached, it's left where it is: this is for the machines of CI, which are thrown away.
 */
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import config from '../conduit/src-tauri/tauri.conf.json'

import { appName, check, checkSame, checkValues, packageNames, run } from './release-conduit-packages.ts'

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
  withImage((writable) => {
    const source = join(dirname(writable), 'source')
    const volumeIcon = join(source, '.VolumeIcon.icns')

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

/**
 * Gives the path for an image in a directory that only this uses, so nobody else has it attached. The directory is deleted
 * only once it's sure that the image isn't attached: one that isn't there says nothing about it.
 */
export function withImage(work: (image: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'conduit-image-'))
  const image = join(directory, 'image.dmg')
  const volume = join(directory, 'volume')

  mkdirSync(volume)

  thenClean(
    () => {
      work(image)
    },
    () => {
      try {
        const disk = diskOf(image)

        check(disk === undefined, `it's still attached as ${disk}`)
        // It never deletes what a volume has: it fails if there's anything in it
        rmdirSync(volume)
        rmSync(directory, { recursive: true })
      } catch (error) {
        throw new Error(`${directory} stays as it is: ${String(error)}`, { cause: error })
      }
    },
  )
}

/** Mounts the image of a `withImage`, out of `/Volumes` and of Finder's sight, and detaches only the disk that it was given */
export function withVolume(image: string, access: '-readonly' | '-readwrite', work: (volume: string) => void): void {
  const volume = join(dirname(image), 'volume')
  const { exitCode, stderr, stdout } = Bun.spawnSync([
    'hdiutil',
    'attach',
    '-plist',
    access,
    '-nobrowse',
    '-noautoopen',
    '-mountpoint',
    volume,
    image,
  ])
  // It may give one even if it fails
  const disk = wholeDisk(stdout, 'system-entities')
  const attached = `hdiutil attach ended with ${exitCode}: ${stderr.toString()}`

  check(disk !== undefined, `${attached}. It doesn't say which disk it is, so nothing is detached`)

  thenClean(
    () => {
      check(exitCode === 0, attached)
      work(volume)
    },
    () => {
      detach(image, disk)
    },
  )
}

/** `clean` runs however `work` ends, and its error never hides the one of `work` */
function thenClean(work: () => void, clean: () => void): void {
  try {
    work()
  } catch (error) {
    try {
      clean()
    } catch (error_) {
      throw new Error(`${String(error)}\nAnd then: ${String(error_)}`, { cause: error_ })
    }

    throw error
  }

  clean()
}

/** Something of the system may still be looking at it, so it's asked more than once, and never forced */
function detach(image: string, disk: string): void {
  for (let tries = 0; tries < 5; tries += 1) {
    const found = diskOf(image)

    if (found === undefined) {
      return
    }

    // Once it's detached, its name may be of somebody else's
    check(found === disk, `${image} is attached as ${found}, and this one was ${disk}`)
    // Its own answer doesn't matter, and it may only unmount it: `diskOf` says what's left
    Bun.spawnSync(['hdiutil', 'detach', disk])

    if (diskOf(image) !== undefined) {
      Bun.sleepSync(1000)
    }
  }

  check(diskOf(image) === undefined, `hdiutil didn't detach ${disk}`)
}

/**
 * The disk that this very file is attached as, whatever its path is written like, or nothing if it isn't. Without an answer
 * that's understood, or without the file, it fails: that isn't the same as nothing.
 */
function diskOf(image: string): string | undefined {
  const own = statSync(image, { bigint: true })
  const info = run('hdiutil', ['info', '-plist'])
  const count = readValue(info, 'images') ?? ''

  check(/^\d+$/.test(count), "hdiutil doesn't say which images are attached")

  for (let index = 0; index < Number(count); index += 1) {
    const path = readValue(info, `images.${index}.image-path`)

    check(path !== undefined, "hdiutil doesn't say which image is attached")

    const other = statSync(path, { bigint: true, throwIfNoEntry: false })

    if (other?.dev === own.dev && other.ino === own.ino) {
      const disk = wholeDisk(info, `images.${index}.system-entities`)

      check(disk !== undefined, `hdiutil doesn't say which disk ${image} is`)

      return disk
    }
  }

  // Had it gone meanwhile, its path would have been none of those
  statSync(image)

  return undefined
}

/** The first disk of a list, and not one of its partitions */
function wholeDisk(plist: Buffer, entities: string): string | undefined {
  for (let index = 0; ; index += 1) {
    const device = readValue(plist, `${entities}.${index}.dev-entry`)

    if (device === undefined || /^\/dev\/disk\d+$/.test(device)) {
      return device
    }
  }
}

/**
 * What a command of macOS says with `-plist` at a path of keys, or nothing if it isn't there. Of a list, how many it has.
 * It reads nothing else, as not all of a plist can be converted.
 */
export function readValue(plist: Buffer, path: string): string | undefined {
  const { exitCode, stdout } = Bun.spawnSync(['plutil', '-extract', path, 'raw', '-o', '-', '-'], { stdin: plist })

  return exitCode === 0 ? stdout.toString().replace(/\n$/, '') : undefined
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
