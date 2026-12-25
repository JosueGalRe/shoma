import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, describe, expect, test } from 'bun:test'

import conduit from '../conduit/package.json'

import { replaceOutputs } from './release-conduit-packages-local.ts'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true })
  }
})

function temporary(): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'conduit packages local ')))

  directories.push(directory)

  return directory
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

/** Every file there is, with its text */
function read(root: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => {
        return entry.isFile()
      })
      .map((entry) => {
        const path = join(entry.parentPath, entry.name)

        return [path.slice(root.length + 1).replaceAll('\\', '/'), readFileSync(path, 'utf8')]
      }),
  )
}

describe('the outputs', () => {
  const outputs = ['macos/A.app', 'dmg/A.dmg']
  const old = { 'dmg/A.dmg': 'old', 'dmg/other.dmg': 'other', 'macos/A.app/Contents/a': 'old', notes: 'other' }
  const built = { 'dmg/A.dmg': 'new', 'macos/A.app/Contents/a': 'new' }

  function prepare(found: Record<string, string>) {
    const root = temporary()
    const [bundle, made, previous] = [join(root, 'bundle'), join(root, 'made'), join(root, 'previous')]

    write(bundle, found)
    write(made, built)

    return {
      bundle,
      made,
      replace: () => {
        replaceOutputs(made, bundle, { outputs, previous })
      },
    }
  }

  test('only take the place of the ones with their names', () => {
    const { bundle, replace } = prepare(old)

    replace()
    expect(read(bundle)).toEqual({ ...old, ...built })
  })

  test.each([
    ['a file of somebody else in the app', { ...old, 'macos/A.app/Contents/mine': 'mine' }, 'Contents/mine'],
    ['a directory in the place of a package', { 'dmg/A.dmg/mine': 'mine' }, "isn't what a build leaves there"],
    ['a file with the name of a directory of the app', { 'dmg/A.dmg': 'old', 'macos/A.app/Contents': 'mine' }, 'Contents isn'],
    ['a file in the place of the app', { 'macos/A.app': 'mine' }, "isn't what a build leaves there"],
  ])('leave everything as it was with %s', (_, found, error) => {
    const { bundle, made, replace } = prepare(found)

    expect(replace).toThrow(error.replace('/', process.platform === 'win32' ? '\\' : '/'))
    expect(read(bundle)).toEqual(found)
    expect(read(made)).toEqual(built)
  })

  test.if(process.platform !== 'win32').each([
    ['dmg/A.dmg', 'mine/a'],
    ['macos/A.app/Contents', 'mine'],
    ['macos/A.app/Contents/a', 'mine/a'],
  ])("don't follow a link in %s, nor lose where it goes", (path, target) => {
    const { bundle, made, replace } = prepare({ 'mine/a': 'mine' })

    mkdirSync(dirname(join(bundle, path)), { recursive: true })
    symlinkSync(join(bundle, target), join(bundle, path))
    expect(replace).toThrow(`${path} isn't what a build leaves there`)
    expect(readlinkSync(join(bundle, path))).toBe(join(bundle, target))
    expect(readFileSync(join(bundle, 'mine/a'), 'utf8')).toBe('mine')
    expect(read(made)).toEqual(built)
  })

  test.if(process.platform !== 'win32')('go back, and so does what was there, if the disk refuses one halfway', () => {
    const { bundle, replace } = prepare(old)

    // The app can still go in its place, but nothing in `dmg` can move
    chmodSync(join(bundle, 'dmg'), 0o555)

    try {
      expect(replace).toThrow('EACCES')
      expect(read(bundle)).toEqual(old)
    } finally {
      chmodSync(join(bundle, 'dmg'), 0o755)
    }
  })
})

function macos(text: string): Record<string, string> {
  return { 'dmg/A.dmg': text, 'macos/A.app.tar.gz': text, 'macos/A.app/conduit': text }
}

/** Its script with others in the place of Cargo and of what makes and checks the packages, on any system */
describe.if(process.platform !== 'win32')('a build', () => {
  const packages = { macos: ['dmg/A.dmg', 'macos/A.app.tar.gz'], windows: ['nsis/A.exe'] }
  const release = 'conduit/src-tauri/target/release'

  const fakes = {
    'conduit/src-tauri/Cargo.toml': readFileSync(join(import.meta.dir, '../conduit/src-tauri/Cargo.toml'), 'utf8'),
    'scripts/release-conduit-packages-macos.ts': `import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
      const [executable, bundle] = Bun.argv.slice(2)
      const text = readFileSync(executable, 'utf8')
      for (const path of ['', '/dmg', '/macos', '/macos/A.app']) mkdirSync(bundle + path)
      writeFileSync(bundle + '/macos/A.app/conduit', text)
      writeFileSync(bundle + '/dmg/A.dmg', text)
      if (process.env.FAILS === 'making') process.exit(1)
      writeFileSync(bundle + '/macos/A.app.tar.gz', text)`,
    'scripts/release-conduit-packages-windows.ts': `import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
      export function withNsis(file) { if (readFileSync(file, 'utf8') !== 'official') throw new Error("isn't the official NSIS") }
      if (import.meta.main) {
        const [executable, bundle, nsis] = Bun.argv.slice(2)
        withNsis(nsis)
        mkdirSync(bundle + '/nsis', { recursive: true })
        writeFileSync(bundle + '/nsis/A.exe', readFileSync(executable))
      }`,
    'scripts/release-conduit-packages.ts': `export const appName = 'A.app'
      export const packageNames = ${JSON.stringify(packages)}
      export function checkApp() { if (process.env.FAILS === 'app') throw new Error('another app') }
      if (import.meta.main && process.env.FAILS === 'checking') process.exit(1)`,
    'system.ts': `const { ARCH, PLATFORM } = process.env
      Object.defineProperty(process, 'platform', { value: PLATFORM })
      Object.defineProperty(process, 'arch', { value: ARCH })`,
    // The last one is what it compiles. `STALE` is another one, from before.
    'tools/cargo': `#!/bin/bash
      echo "$*" >> "$LOG"
      if [[ "$FAILS" == compiling ]]; then exit 101; fi
      triple=; while (($#)); do if [[ "$1" == --target ]]; then triple="$2/"; fi; shift; done
      directory="\${ELSEWHERE:-$PWD/target}/\${triple}release"
      /bin/mkdir -p "$directory"; echo -n "$TEXT" > "$directory/conduit"
      echo '{"reason":"compiler-artifact","target":{"name":"other"},"executable":null}'
      if [[ "$FAILS" != saying ]]; then
        echo '{"reason":"compiler-artifact","target":{"name":"conduit"},"executable":"'"$directory/conduit"'"}'
      fi
      echo '{"reason":"build-finished","success":true}'`,
    'tools/xcrun': `#!/bin/bash
      if [[ "$FAILS" == tools ]]; then echo "unable to find $2" >&2; exit 72; fi`,
  }

  function prepare() {
    const repo = temporary()

    write(repo, fakes)

    for (const file of ['release-conduit-packages-local.ts', 'release-conduit-packages-utils.ts']) {
      cpSync(join(import.meta.dir, file), join(repo, 'scripts', file))
    }

    write(repo, { 'tools/7z': '#!/bin/bash', 'tools/pwsh': '#!/bin/bash' })

    for (const tool of readdirSync(join(repo, 'tools'))) {
      chmodSync(join(repo, 'tools', tool), 0o755)
    }

    const build = (command: 'build' | 'build:mac-arm64' | 'build:windows-x64', env: Record<string, string> = {}) => {
      const [bun, script = '', ...args] = conduit.scripts[command].split(' ')

      expect([bun, script]).toEqual(['bun', '../scripts/release-conduit-packages-local.ts'])

      const { exitCode, stderr, stdout } = Bun.spawnSync(
        [process.execPath, '--preload', join(repo, 'system.ts'), join(repo, 'conduit', script), ...args],
        {
          env: {
            ARCH: 'arm64',
            LOG: join(repo, 'log'),
            // Nothing of the computer's: Ubuntu's runner has a `7z`
            PATH: join(repo, 'tools'),
            PLATFORM: 'darwin',
            TEXT: 'new',
            ...env,
          },
        },
      )

      return { error: stderr.toString(), exitCode, said: stdout.toString() }
    }

    return {
      build,
      called: () => {
        return existsSync(join(repo, 'log')) ? readFileSync(join(repo, 'log'), 'utf8').trim().split('\n') : []
      },
      repo,
    }
  }

  const compiling = 'build --release --locked --message-format=json-render-diagnostics'

  test("makes this Mac's packages, again and again, and keeps the rest", () => {
    const { build, called, repo } = prepare()
    const bundle = join(repo, release, 'bundle')
    const others = { 'dmg/A_old.dmg': 'other', 'macos/A.app.tar.gz.sig': 'other', 'mine/notes': 'other' }

    expect(build('build', { TEXT: 'first' }).exitCode).toBe(0)
    expect(read(bundle)).toEqual(macos('first'))
    write(bundle, others)

    const { error, exitCode, said } = build('build', { TEXT: 'second' })

    expect([exitCode, error]).toEqual([0, ''])
    expect(read(bundle)).toEqual({ ...macos('second'), ...others })
    expect(said).toContain('not of this build: macos/A.app.tar.gz.sig, dmg/A_old.dmg')
    expect(called()).toEqual([compiling, compiling])
    expect(readdirSync(join(repo, release)).toSorted()).toEqual(['bundle', 'conduit'])
  })

  test('makes the ones of a target in its directory', () => {
    const { build, called, repo } = prepare()

    // From an Intel Mac too
    expect(build('build:mac-arm64', { ARCH: 'x64' }).exitCode).toBe(0)
    expect(called()).toEqual([`${compiling} --target aarch64-apple-darwin`])
    expect(read(join(repo, 'conduit/src-tauri/target/aarch64-apple-darwin/release/bundle'))).toEqual(macos('new'))
  })

  test('takes the executable that Cargo has just made, and not an old one', () => {
    const { build, repo } = prepare()
    const elsewhere = temporary()

    write(repo, { [`${release}/conduit`]: 'stale' })
    expect(build('build', { ELSEWHERE: elsewhere }).exitCode).toBe(0)
    expect(read(join(elsewhere, 'release/bundle'))).toEqual(macos('new'))
    expect(existsSync(join(repo, release, 'bundle'))).toBe(false)
  })

  test.each(['tools', 'compiling', 'saying', 'making', 'checking', 'app'])('that fails %s keeps the old packages', (FAILS) => {
    const { build, repo } = prepare()
    const before = { 'conduit/src-tauri/target/release/bundle/mine': 'other' }

    expect(build('build', { TEXT: 'old' }).exitCode).toBe(0)
    write(repo, before)

    const { exitCode, said } = build('build', { FAILS })

    expect(exitCode).toBe(1)
    expect(said).not.toContain('Made now')
    expect(read(join(repo, release, 'bundle'))).toEqual({ ...macos('old'), mine: 'other' })

    expect(
      readdirSync(join(repo, release)).filter((name) => {
        return name.startsWith('bundle-')
      }),
    ).toEqual([])
  })

  test("makes Windows's installer, only with the official NSIS, and says so before compiling", () => {
    const { build, called, repo } = prepare()
    const windows = { ARCH: 'x64', PLATFORM: 'win32' }

    expect(build('build', windows).error).toContain("nsis-3.13.zip isn't there")
    write(repo, { 'conduit/src-tauri/target/nsis-3.13.zip': 'another' })
    expect(build('build', windows).error).toContain("isn't the official NSIS")
    expect(called()).toEqual([])
    write(repo, { 'conduit/src-tauri/target/nsis-3.13.zip': 'official' })

    for (const tool of ['7z', 'pwsh']) {
      rmSync(join(repo, 'tools', tool))
      expect(build('build', windows).error).toContain(`${tool} isn't in the PATH`)
      expect(called()).toEqual([])
      write(repo, { [`tools/${tool}`]: '' })
      chmodSync(join(repo, 'tools', tool), 0o755)
    }

    for (const command of ['build', 'build:windows-x64'] as const) {
      expect(build(command, windows).exitCode).toBe(0)
    }

    expect(called()).toEqual([compiling, `${compiling} --target x86_64-pc-windows-msvc`])
    expect(read(join(repo, release, 'bundle'))).toEqual({ 'nsis/A.exe': 'new' })
    expect(read(join(repo, 'conduit/src-tauri/target/x86_64-pc-windows-msvc/release/bundle'))).toEqual({ 'nsis/A.exe': 'new' })
  })

  test('only compiles the core on Linux', () => {
    const { build, called, repo } = prepare()

    expect(build('build', { ARCH: 'x64', PLATFORM: 'linux' }).exitCode).toBe(0)
    expect(called()).toEqual(['build --release --locked'])
    expect(readdirSync(join(repo, release))).toEqual(['conduit'])
  })

  test.each([
    ['build', 'darwin', 'x64'],
    ['build', 'win32', 'arm64'],
    ['build:mac-arm64', 'win32', 'x64'],
    ['build:windows-x64', 'darwin', 'arm64'],
    ['build:windows-x64', 'linux', 'x64'],
  ] as const)('%s compiles nothing on %s %s, which has no such packages', (command, PLATFORM, ARCH) => {
    const { build, called } = prepare()

    expect(build(command, { ARCH, PLATFORM }).exitCode).toBe(1)
    expect(called()).toEqual([])
  })
})
