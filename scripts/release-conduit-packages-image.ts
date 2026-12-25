/**
 * Mounts disk images for whoever makes or checks the macOS packages, without touching anybody else's. If it can't be told
 * for sure that one is detached, it's left where it is: this is for the machines of CI, which are thrown away.
 */
import { mkdirSync, mkdtempSync, rmdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { check, run } from './release-conduit-packages-utils.ts'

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
