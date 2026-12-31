import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, spyOn, test } from 'bun:test'

import { runReleaseCli, verifyRelease, type ReleaseCliDeps } from './release-conduit.ts'

import {
  bumpVersion,
  type CommitInfo,
  EmptyChangelogError,
  filterConduitCommits,
  findLatestValidTag,
  findUpdaterPackages,
  generateChangelogEntry,
  groupChangelogCommits,
  insertChangelogEntry,
  lastClassicVersion,
  macosNotice,
  parseConduitTag,
  planVersionFileUpdates,
  releaseJobsOf,
  releaseNotes,
  validateLatestJson,
} from './release-conduit-utils.ts'

interface CommandCall {
  args: string[]
  command: string
  cwd?: string
}

interface FakeCliDeps {
  calls: CommandCall[]
  deps: ReleaseCliDeps
  events: string[]
  outputs: Map<string, CannedOutput | CannedOutput[]>
  writes: Map<string, string>
}

type CannedOutput = { exitCode: number; stderr?: string; stdout?: string }

const workflowPath = '.github/workflows/conduit.yml'
const buildPath = '.github/workflows/conduit-packages.yml'

const repoFile = (path: string): string => {
  return readFileSync(join(import.meta.dir, '..', path), 'utf8')
}

const realWorkflow = repoFile(workflowPath)
const realBuild = repoFile(buildPath)

const commandKey = (command: string, args: string[]): string => `${command} ${args.join(' ')}`

const releaseSha = 'abcdef1234567890'
const [macosJob = '', windowsJob = ''] = releaseJobsOf('0.1.17')

const releaseRun = {
  conclusion: null,
  createdAt: '2026-05-30T00:00:00Z',
  databaseId: 12345,
  displayTitle: 'chore(conduit): release v0.1.17',
  event: 'push',
  headBranch: 'conduit-v0.1.17',
  headSha: releaseSha,
  status: 'in_progress',
}

interface JobChange {
  conclusion?: string | null
  name: string
  status?: string
}

const runJson = (status: string, ...jobs: JobChange[]): string => {
  return JSON.stringify({
    jobs: jobs.map((job) => {
      return { conclusion: 'success', status: 'completed', ...job }
    }),
    status,
  })
}

const jobsJson = (...jobs: JobChange[]): string => {
  return runJson('completed', ...jobs)
}

const successfulJobsJson = jobsJson({ name: macosJob }, { name: windowsJob })
const shaCommand = 'git rev-parse --verify refs/tags/conduit-v0.1.17^{commit}'
const runListCommand = `gh run list --repo JosueGalRe/shoma --workflow conduit.yml --event push --branch conduit-v0.1.17 --commit ${releaseSha} --json databaseId,headBranch,headSha,event,status,conclusion,displayTitle,createdAt`
const jobsCommand = 'gh run view 12345 --repo JosueGalRe/shoma --json jobs,status'

// As tauri-action published 0.3.0, where GitHub turned the space of "Shoma Conduit" into a dot
const macosPackage = 'Shoma.Conduit_aarch64.app.tar.gz'
const windowsPackage = 'Shoma.Conduit_0.1.17_x64-setup.exe'
const dmg = 'Shoma.Conduit_0.1.17_aarch64.dmg'
const releaseAssets = ['latest.json', dmg, windowsPackage, `${windowsPackage}.sig`, macosPackage, `${macosPackage}.sig`]

const signatureOf = (file: string): string => {
  return btoa(
    `untrusted comment: synthetic\nRUTsynthetic\ntrusted comment: timestamp:1\tfile:${file}\tversion:0.1.17\nsynthetic\n`,
  )
}

const release = {
  packages: { macos: macosPackage, windows: windowsPackage },
  signatures: { macos: signatureOf('Shoma Conduit.app.tar.gz'), windows: signatureOf('Shoma Conduit_0.1.17_x64-setup.exe') },
  tag: 'conduit-v0.1.17',
  version: '0.1.17',
}

const downloadUrl = (name: string): string => {
  return `https://github.com/JosueGalRe/shoma/releases/download/conduit-v0.1.17/${name}`
}

const macosEntry = { signature: release.signatures.macos, url: downloadUrl(macosPackage) }
const windowsEntry = { signature: release.signatures.windows, url: downloadUrl(windowsPackage) }

const latestJson = {
  notes: '### Fixed\n- fix(conduit): synthetic (abcdef1)',
  platforms: {
    'darwin-aarch64': macosEntry,
    'darwin-aarch64-app': macosEntry,
    'windows-x86_64': windowsEntry,
    'windows-x86_64-nsis': windowsEntry,
  },
  pub_date: '2026-05-30T00:00:00.000Z',
  version: '0.1.17',
}

const withPlatform = (name: string, platform: unknown): unknown => {
  return { ...latestJson, platforms: { ...latestJson.platforms, [name]: platform } }
}

const releaseViewOf = (assets: string[]): string => {
  return JSON.stringify({
    assets: assets.map((name) => {
      return { name }
    }),
    isDraft: false,
    isPrerelease: false,
    tagName: 'conduit-v0.1.17',
    url: 'https://github.com/JosueGalRe/shoma/releases/tag/conduit-v0.1.17',
  })
}

const viewCommand =
  'gh release view conduit-v0.1.17 --repo JosueGalRe/shoma --json tagName,isDraft,isPrerelease,assets,url,body'
const downloadCommand = (name: string): string => {
  return `gh release download conduit-v0.1.17 --repo JosueGalRe/shoma --pattern ${name} --output -`
}

const downloadCommands = ['latest.json', `${macosPackage}.sig`, `${windowsPackage}.sig`].map(downloadCommand)

const createFakeCliDeps = (overrides?: {
  env?: Record<string, string | undefined>
  platform?: NodeJS.Platform
  outputs?: Record<string, CannedOutput | CannedOutput[]>
  build?: string
  workflow?: string
}): FakeCliDeps => {
  const calls: CommandCall[] = []
  const events: string[] = []
  const writes = new Map<string, string>()
  const outputs = new Map<string, CannedOutput | CannedOutput[]>([
    ['git fetch --tags origin', { exitCode: 0 }],
    ['git branch --show-current', { exitCode: 0, stdout: 'main\n' }],
    ['git remote get-url origin', { exitCode: 0, stdout: 'git@github.com:JosueGalRe/shoma.git\n' }],
    ['git remote get-url --push --all origin', { exitCode: 0, stdout: 'git@github.com:JosueGalRe/shoma.git\n' }],
    ['git rev-parse main', { exitCode: 0, stdout: 'abc123\n' }],
    ['git rev-parse origin/main', { exitCode: 0, stdout: 'abc123\n' }],
    ['git status --porcelain=v1', { exitCode: 0, stdout: '' }],
    ['gh auth status', { exitCode: 0, stdout: 'Logged in\n' }],
    ['git tag --list conduit-v*', { exitCode: 0, stdout: 'conduit-v0.1.15\nconduit-v0.1.16\n' }],
    ['git rev-parse --verify --quiet refs/tags/conduit-v0.1.17', { exitCode: 1 }],
    ['git rev-parse --verify --quiet refs/tags/conduit-v0.2.0', { exitCode: 1 }],
    ['git ls-remote --exit-code --tags origin refs/tags/conduit-v0.1.17', { exitCode: 2 }],
    ['git ls-remote --exit-code --tags origin refs/tags/conduit-v0.2.0', { exitCode: 2 }],
    [
      'git log conduit-v0.1.16..HEAD --format=%x1e%H%x1f%s%x1f%b --name-only',
      { exitCode: 0, stdout: '\x1eabcdef1234567890\x1ffeat(conduit): add release dry-run\x1f\nconduit/src/main.ts\n' },
    ],
    [shaCommand, { exitCode: 0, stdout: `${releaseSha}\n` }],
    [runListCommand, { exitCode: 0, stdout: JSON.stringify([releaseRun]) }],
    [jobsCommand, { exitCode: 0, stdout: successfulJobsJson }],
    [viewCommand, { exitCode: 0, stdout: releaseViewOf(releaseAssets) }],
    [downloadCommand('latest.json'), { exitCode: 0, stdout: JSON.stringify(latestJson) }],
    [downloadCommand(`${macosPackage}.sig`), { exitCode: 0, stdout: release.signatures.macos }],
    [downloadCommand(`${windowsPackage}.sig`), { exitCode: 0, stdout: `${release.signatures.windows}\n` }],
  ])

  for (const [key, value] of Object.entries(overrides?.outputs ?? {})) {
    outputs.set(key, value)
  }

  return {
    calls,
    deps: {
      env: overrides?.env ?? {},
      exists: (path) => {
        return path === workflowPath || path === buildPath
      },
      platform: overrides?.platform ?? 'linux',
      readText: (path) => {
        events.push(`read:${path}`)

        const written = writes.get(path)

        if (written !== undefined) {
          return written
        }

        if (path === workflowPath) {
          return overrides?.workflow ?? realWorkflow
        }

        if (path === buildPath) {
          return overrides?.build ?? realBuild
        }

        if (path === 'conduit/Cargo.toml') {
          return '[package]\nname = "shoma"\nversion = "0.1.16"\n'
        }

        if (path === 'conduit/CHANGELOG.md') {
          return '# Changelog\n\n## [Unreleased]\n\n## [0.1.16] — 2026-05-29\n'
        }

        throw new Error(`Unexpected read: ${path}`)
      },
      run: (command, args, options) => {
        calls.push({ args, command, cwd: options?.cwd })
        events.push(`run:${commandKey(command, args)}${options?.cwd === undefined ? '' : ` cwd=${options.cwd}`}`)
        const canned = outputs.get(commandKey(command, args))
        const output = Array.isArray(canned) ? canned[0] : canned

        // The last one stays for the calls that follow
        if (Array.isArray(canned) && canned.length > 1) {
          outputs.set(commandKey(command, args), canned.slice(1))
        }

        return {
          exitCode: output?.exitCode ?? 0,
          stderr: output?.stderr ?? '',
          stdout: output?.stdout ?? '',
        }
      },
      today: () => '2026-05-30',
      writeText: (path, content) => {
        events.push(`write:${path}`)
        writes.set(path, content)
      },
    },
    events,
    outputs,
    writes,
  }
}

const captureConsole = (): { errors: string[]; logs: string[]; restore: () => void } => {
  const logs: string[] = []
  const errors: string[] = []
  const logSpy = spyOn(console, 'log').mockImplementation((message?: unknown) => {
    logs.push(String(message ?? ''))
  })
  const errorSpy = spyOn(console, 'error').mockImplementation((message?: unknown) => {
    errors.push(String(message ?? ''))
  })

  return {
    errors,
    logs,
    restore: () => {
      logSpy.mockRestore()
      errorSpy.mockRestore()
    },
  }
}

function commit(overrides: Partial<CommitInfo>): CommitInfo {
  return {
    body: overrides.body,
    files: overrides.files ?? ['conduit/src/main.ts'],
    sha: overrides.sha ?? '1234567890abcdef',
    subject: overrides.subject ?? 'feat(conduit): add release automation',
  }
}

describe('tag parsing', () => {
  test('parses valid conduit semver tags', () => {
    expect(parseConduitTag('conduit-v0.1.16')).toEqual({ version: '0.1.16' })
    expect(parseConduitTag('conduit-v10.20.30')).toEqual({ version: '10.20.30' })
  })

  test('rejects malformed conduit tags', () => {
    expect(parseConduitTag('v0.1.16')).toBeNull()
    expect(parseConduitTag('conduit-0.1.16')).toBeNull()
    expect(parseConduitTag('conduit-v0.1')).toBeNull()
    expect(parseConduitTag('conduit-v0.1.16-beta.1')).toBeNull()
    expect(parseConduitTag('conduit-v01.1.1')).toBeNull()
  })

  test('returns latest valid tag by semver and ignores malformed tags', () => {
    expect(findLatestValidTag(['conduit-v0.1.9', 'not-conduit', 'conduit-v0.10.0', 'conduit-v0.2.0'])).toBe('conduit-v0.10.0')
  })

  test('returns null when no valid tags exist', () => {
    expect(findLatestValidTag([])).toBeNull()
    expect(findLatestValidTag(['conduit-v1.2', 'loom-v9.9.9'])).toBeNull()
  })
})

describe('version bumping', () => {
  test('bumps patch minor and major versions', () => {
    expect(bumpVersion('0.1.16', 'patch')).toBe('0.1.17')
    expect(bumpVersion('0.1.16', 'minor')).toBe('0.2.0')
    expect(bumpVersion('0.1.16', 'major')).toBe('1.0.0')
  })

  test('rejects malformed versions', () => {
    expect(() => {
      return bumpVersion('1.2', 'patch')
    }).toThrow('Invalid semver version: 1.2')

    expect(() => {
      return bumpVersion('01.2.3', 'patch')
    }).toThrow('Invalid semver version: 01.2.3')
  })
})

describe('commit filtering', () => {
  test('includes conduit release-related paths and excludes unrelated commits', () => {
    const commits = [
      commit({ files: ['conduit/src/main.rs'], sha: 'a111111' }),
      commit({ files: ['.github/workflows/conduit.yml'], sha: 'b222222', subject: 'ci(conduit): harden release workflow' }),
      commit({ files: ['.github/workflows/conduit-packages.yml'], sha: 'b333333', subject: 'ci(conduit): package checks' }),
      commit({ files: ['scripts/release-conduit.test.ts'], sha: 'c333333', subject: 'test(conduit): cover release utils' }),
      commit({
        files: ['scripts/release-conduit-packages-windows.test.ts'],
        sha: 'c444444',
        subject: 'fix(conduit): update windows packaging test',
      }),
      commit({ files: ['.agents/skills/conduit-release/SKILL.md'], sha: 'd444444', subject: 'docs: document release skill' }),
      commit({
        files: ['AGENTS.md', '.agents/skills/conduit-release/SKILL.md'],
        sha: 'e555555',
        subject: 'docs: register release skill',
      }),
      commit({ files: ['loom/src/main.tsx'], sha: 'f666666', subject: 'feat(loom): update lobby' }),
    ]

    expect(
      filterConduitCommits(commits, 'conduit-v0.1.16').map((entry) => {
        return entry.sha
      }),
    ).toEqual(['a111111', 'b222222', 'b333333', 'c333333', 'c444444', 'd444444', 'e555555'])
  })

  test('excludes AGENTS.md commits unless they mention conduit-release or touch conduit files', () => {
    const commits = [
      commit({ files: ['AGENTS.md'], sha: 'a111111', subject: 'docs: update agent skills' }),
      commit({ files: ['AGENTS.md'], sha: 'b222222', subject: 'docs: register conduit-release skill' }),
    ]

    expect(
      filterConduitCommits(commits, 'conduit-v0.1.16').map((entry) => {
        return entry.sha
      }),
    ).toEqual(['b222222'])
  })

  test('applies protocol-contract inclusion rule', () => {
    const commits = [
      commit({
        files: ['packages/protocol-contract/src/index.ts'],
        sha: 'a111111',
        subject: 'feat(protocol): shared frame change',
      }),
      commit({
        files: ['packages/protocol-contract/src/index.ts'],
        sha: 'b222222',
        subject: 'feat(protocol): support conduit handshake',
      }),
      commit({
        files: ['packages/protocol-contract/src/index.ts', 'conduit/src/protocol.rs'],
        sha: 'c333333',
        subject: 'feat(protocol): shared payload',
      }),
      commit({
        body: 'Conduit needs this schema for updater traffic.',
        files: ['packages/protocol-contract/src/index.ts'],
        sha: 'd444444',
        subject: 'feat(protocol): shared payload',
      }),
    ]

    expect(
      filterConduitCommits(commits, 'conduit-v0.1.16').map((entry) => {
        return entry.sha
      }),
    ).toEqual(['b222222', 'c333333', 'd444444'])
  })

  test('excludes release commits', () => {
    const commits = [
      commit({ files: ['conduit/package.json'], sha: 'a111111', subject: 'chore(conduit): release v0.1.16' }),
      commit({ files: ['conduit/src/App.tsx'], sha: 'b222222', subject: 'fix(conduit): repair updater prompt' }),
    ]

    expect(
      filterConduitCommits(commits, 'conduit-v0.1.15').map((entry) => {
        return entry.sha
      }),
    ).toEqual(['b222222'])
  })
})

describe('changelog generation', () => {
  test('groups conventional commits into changelog sections', () => {
    const groups = groupChangelogCommits([
      commit({ sha: 'a1111111', subject: 'feat(conduit): add updater checks' }),
      commit({ sha: 'b2222222', subject: 'fix(conduit): keep prompt date valid' }),
      commit({ sha: 'c3333333', subject: 'perf(conduit): reduce reconnect churn' }),
      commit({ sha: 'd4444444', subject: 'docs(conduit): explain release flow' }),
      commit({ sha: 'e5555555', subject: 'ship conduit release helper' }),
    ])

    expect(groups.added).toHaveLength(1)
    expect(groups.fixed).toHaveLength(1)
    expect(groups.changed).toHaveLength(1)
    expect(groups.maintenance).toHaveLength(1)
    expect(groups.other).toHaveLength(1)
  })

  test('generates grouped changelog output with short SHA and subject', () => {
    const groups = groupChangelogCommits([
      commit({ sha: 'a111111999', subject: 'feat(conduit): add updater checks' }),
      commit({ sha: 'b222222999', subject: 'fix(conduit): keep prompt date valid' }),
    ])

    expect(generateChangelogEntry('0.1.17', '2026-05-30', groups)).toBe(
      [
        '## [0.1.17] — 2026-05-30',
        '### Added\n- feat(conduit): add updater checks (a111111)',
        '### Fixed\n- fix(conduit): keep prompt date valid (b222222)',
      ].join('\n\n'),
    )
  })

  test('empty changelog hard stop throws typed error', () => {
    expect(() => {
      return generateChangelogEntry('0.1.17', '2026-05-30', groupChangelogCommits([]))
    }).toThrow(EmptyChangelogError)
  })

  test('inserts changelog entry after Unreleased heading', () => {
    const changelog = '# Changelog\n\n## [Unreleased]\n\n## [0.1.16] — 2026-05-30\n'
    const entry = '## [0.1.17] — 2026-05-31\n\n### Fixed\n- fix(conduit): repair updater (abc1234)'

    expect(insertChangelogEntry(changelog, entry)).toBe(
      '# Changelog\n\n## [Unreleased]\n\n## [0.1.17] — 2026-05-31\n\n### Fixed\n- fix(conduit): repair updater (abc1234)\n\n## [0.1.16] — 2026-05-30\n',
    )
  })
})

describe('version update planning', () => {
  test("only changes Cargo's, which is everybody's", () => {
    expect(
      planVersionFileUpdates('0.1.17').map((update) => {
        return update.path
      }),
    ).toEqual(['conduit/Cargo.toml'])
  })

  test('goes to the next version from any other', () => {
    const updates = planVersionFileUpdates('0.1.17')
    const byPath = new Map(
      updates.map((update) => {
        return [update.path, update.update]
      }),
    )

    expect(byPath.get('conduit/Cargo.toml')?.('[package]\nversion = "0.1.14"\n')).toBe('[package]\nversion = "0.1.17"\n')
  })
})

describe('release assets', () => {
  test('finds the packages the updater installs, not the DMG', () => {
    expect(findUpdaterPackages(releaseAssets, '0.1.17')).toEqual({ errors: [], packages: release.packages })
  })

  test.each(releaseAssets)('requires %s', (missing) => {
    const names = releaseAssets.filter((name) => {
      return name !== missing
    })

    expect(findUpdaterPackages(names, '0.1.17').errors).toHaveLength(1)
  })

  test.each([
    ['the DMG of another version', dmg, 'Shoma.Conduit_0.1.16_aarch64.dmg'],
    ['the installer of a version that ends alike', windowsPackage, 'Shoma.Conduit_10.1.17_x64-setup.exe'],
    ['the installer of another product', windowsPackage, 'Other_0.1.17_x64-setup.exe'],
    ['the macOS package of another product', macosPackage, 'Other.Conduit_aarch64.app.tar.gz'],
    ['the DMG of another product', dmg, 'Other_0.1.17_aarch64.dmg'],
    ['a prefix', macosPackage, 'Old.Shoma.Conduit_aarch64.app.tar.gz'],
    ['the name before GitHub changed it', macosPackage, 'Shoma Conduit_aarch64.app.tar.gz'],
    ['the package of another Mac', macosPackage, 'Shoma.Conduit_x64.app.tar.gz'],
    ['the signature of another package', `${macosPackage}.sig`, 'Other_aarch64.app.tar.gz.sig'],
    ['a signature of the DMG, which Tauri never makes', `${macosPackage}.sig`, `${dmg}.sig`],
  ])('refuses %s', (_, name, other) => {
    // A package takes its signature along
    const names = releaseAssets.map((asset) => {
      return asset.replace(name, other)
    })

    expect(findUpdaterPackages(names, '0.1.17').errors).not.toEqual([])
  })

  test.each([
    'Other_aarch64.app.tar.gz',
    'Shoma.Conduit_0.1.17_aarch64.app.tar.gz',
    'Shoma.Conduit_0.1.16_x64-setup.exe',
    'Shoma.Conduit_0.1.17_aarch64-1.dmg',
  ])('refuses %s next to the right ones', (other) => {
    expect(findUpdaterPackages([...releaseAssets, other], '0.1.17').errors).toEqual([`${other} is not one of Conduit 0.1.17`])
  })

  test('lets a release have something else, which nobody installs', () => {
    expect(findUpdaterPackages([...releaseAssets, 'SHA256SUMS'], '0.1.17').errors).toEqual([])
  })
})

describe('latest.json validation', () => {
  test('accepts what tauri-action publishes', () => {
    expect(validateLatestJson(latestJson, release)).toEqual({ errors: [], ok: true })
  })

  test('takes the version from its alias, but not from both', () => {
    const { version, ...rest } = latestJson

    expect(validateLatestJson({ ...rest, name: version }, release).ok).toBe(true)
    expect(validateLatestJson({ ...rest, name: '0.1.16' }, release).errors).toEqual(['version must be 0.1.17'])
    expect(validateLatestJson({ ...latestJson, name: version }, release).ok).toBe(false)
  })

  test.each(['0.1.16', '0.1.17-beta.1', 'conduit-v0.1.17', undefined])('refuses the version %p', (version) => {
    expect(validateLatestJson({ ...latestJson, version }, release).errors).toEqual(['version must be 0.1.17'])
  })

  test.each([undefined, null])('accepts the notes and the date as %p', (absent) => {
    expect(validateLatestJson({ ...latestJson, notes: absent, pub_date: absent }, release).ok).toBe(true)
  })

  test.each([[[]], [{}], [1], [false]])('refuses the notes as %j', (notes) => {
    expect(validateLatestJson({ ...latestJson, notes }, release).errors).toEqual(['notes must be a string'])
  })

  test.each(['2026-11-17T17:39:01.880Z', '2026-12-22T22:24:00Z', '2028-02-29T23:59:59.999Z'])('accepts the date %s', (date) => {
    expect(validateLatestJson({ ...latestJson, pub_date: date }, release).ok).toBe(true)
  })

  test.each([
    123,
    '',
    'ayer',
    '2026-11-17',
    '2026-11-17T17:39:01',
    '2026-11-17 17:39:01Z',
    ' 2026-11-17T17:39:01Z',
    '2026-02-30T17:39:01.880Z',
    '2026-02-29T17:39:01Z',
    '2026-13-01T17:39:01Z',
    '2026-11-17T24:00:00Z',
    '2026-11-17T17:60:00Z',
  ])('refuses the date %j', (date) => {
    expect(validateLatestJson({ ...latestJson, pub_date: date }, release).errors).toEqual([
      'pub_date must be a real date like 2026-11-17T17:39:01.880Z',
    ])
  })

  test.each([
    ['url', macosEntry.url],
    ['url', null],
    ['signature', macosEntry.signature],
    ['signature', 1],
  ])('refuses %s out of the platforms, as %j', (field, value) => {
    expect(validateLatestJson({ ...latestJson, [field]: value }, release).errors).toEqual([
      `${field} must only be in each platform`,
    ])
  })

  test.each([
    ['linux-x86_64', {}],
    ['darwin-x86_64', macosEntry],
    ['windows-x86_64-msi', windowsEntry],
    ['toString', null],
  ])('refuses the platform %s', (name, platform) => {
    expect(validateLatestJson(withPlatform(name, platform), release).errors).toEqual([
      `platforms.${name} is not one Conduit is published for`,
    ])
  })

  const systems = [
    { entry: macosEntry, name: 'darwin-aarch64', other: windowsEntry },
    { entry: macosEntry, name: 'darwin-aarch64-app', other: windowsEntry },
    { entry: windowsEntry, name: 'windows-x86_64', other: macosEntry },
    { entry: windowsEntry, name: 'windows-x86_64-nsis', other: macosEntry },
  ]

  // Only one of the two names a client may read is wrong, so they contradict each other
  test.each(systems)('requires $name to be its package', ({ entry, name, other }) => {
    const url = `platforms.${name}.url must be ${entry.url}`
    const signature = `platforms.${name}.signature must be the one in its package's .sig`

    for (const [platform, errors] of [
      [undefined, [`platforms.${name} is required`]],
      [other, [url, signature]],
      [{ ...entry, signature: other.signature }, [signature]],
      [{ ...entry, signature: `${entry.signature}\n` }, [signature]],
      [{ ...entry, signature: '' }, [`platforms.${name}.signature is required`]],
      [{ url: entry.url }, [`platforms.${name}.signature is required`]],
      [{ signature: entry.signature }, [url]],
    ] as const) {
      expect(validateLatestJson(withPlatform(name, platform), release).errors).toEqual([...errors])
    }
  })

  test('refuses an empty .sig even if the manifest says the same', () => {
    const platforms = { ...latestJson.platforms, 'darwin-aarch64': { ...macosEntry, signature: '' } }
    const signatures = { ...release.signatures, macos: '' }

    expect(validateLatestJson({ ...latestJson, platforms }, { ...release, signatures }).errors).toContain(
      'platforms.darwin-aarch64.signature is required',
    )
  })

  test.each([
    ['the DMG', downloadUrl(dmg)],
    ['the signature', downloadUrl(`${macosPackage}.sig`)],
    ['the name before GitHub changed it', downloadUrl('Shoma%20Conduit_aarch64.app.tar.gz')],
    ['HTTP', macosEntry.url.replace('https:', 'http:')],
    ['another server', macosEntry.url.replace('github.com', 'github.com.example.com')],
    ['a user before another server', macosEntry.url.replace('github.com', 'github.com@example.com')],
    ['another repo', macosEntry.url.replace('JosueGalRe', 'Someone')],
    ['another tag', macosEntry.url.replace('conduit-v0.1.17', 'conduit-v0.1.16')],
    ['the latest release', macosEntry.url.replace('download/conduit-v0.1.17', 'latest/download')],
    ['a query', `${macosEntry.url}?x=1`],
    ['no URL', macosPackage],
  ])('refuses %s as the macOS package', (_, url) => {
    expect(validateLatestJson(withPlatform('darwin-aarch64-app', { ...macosEntry, url }), release).errors).toEqual([
      `platforms.darwin-aarch64-app.url must be ${macosEntry.url}`,
    ])
  })

  test('takes a name with a space as the clients do, encoded or not, but only once', () => {
    const packages = { ...release.packages, macos: 'Shoma Conduit_aarch64.app.tar.gz' }
    const validate = (name: string): boolean => {
      const macos = { ...macosEntry, url: downloadUrl(name) }
      const platforms = { ...latestJson.platforms, 'darwin-aarch64': macos, 'darwin-aarch64-app': macos }

      return validateLatestJson({ ...latestJson, platforms }, { ...release, packages }).ok
    }

    expect(validate('Shoma%20Conduit_aarch64.app.tar.gz')).toBe(true)
    expect(validate('Shoma Conduit_aarch64.app.tar.gz')).toBe(true)
    expect(validate('Shoma%2520Conduit_aarch64.app.tar.gz')).toBe(false)
    expect(validate('Shoma+Conduit_aarch64.app.tar.gz')).toBe(false)
  })
})

describe('release CLI dry-run', () => {
  test('rejects positional version arguments and points to --bump', () => {
    const fake = createFakeCliDeps()
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['0.1.17', '--dry-run'], fake.deps)).toBe(1)
      expect(consoleCapture.errors.join('\n')).toContain('use --bump patch|minor|major')
      expect(fake.calls).toEqual([])
    } finally {
      consoleCapture.restore()
    }
  })

  test('dry-run leaves worktree clean and does not run mutation commands', () => {
    const fake = createFakeCliDeps()
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch', '--dry-run'], fake.deps)).toBe(0)
      expect([...fake.writes.keys()]).toEqual([])
      expect(fake.calls.map((call) => commandKey(call.command, call.args))).not.toContain('cargo update -w')
      // All of them, so nothing that commits, tags or pushes goes unseen, whatever its options

      expect(
        fake.calls.map((call) => {
          return commandKey(call.command, call.args)
        }),
      ).toEqual([
        'git remote get-url origin',
        'git remote get-url --push --all origin',
        'git fetch --tags origin',
        'git branch --show-current',
        'git rev-parse main',
        'git rev-parse origin/main',
        'git status --porcelain=v1',
        'gh auth status',
        'git tag --list conduit-v*',
        'git rev-parse --verify --quiet refs/tags/conduit-v0.1.17',
        'git ls-remote --exit-code --tags origin refs/tags/conduit-v0.1.17',
        'git log conduit-v0.1.16..HEAD --format=%x1e%H%x1f%s%x1f%b --name-only',
      ])

      expect(consoleCapture.logs.join('\n')).toContain('Dry-run mode: no files edited')
    } finally {
      consoleCapture.restore()
    }
  })

  test('dirty worktree hard-stops with dirty file evidence', () => {
    const fake = createFakeCliDeps({
      outputs: {
        'git status --porcelain=v1': { exitCode: 0, stdout: ' M scripts/release-conduit.ts\n?? scratch.txt\n' },
      },
    })
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch', '--dry-run'], fake.deps)).toBe(1)
      expect(consoleCapture.errors.join('\n')).toContain('Worktree must be clean before release')
      expect(consoleCapture.errors.join('\n')).toContain('scripts/release-conduit.ts')
      expect(consoleCapture.errors.join('\n')).toContain('scratch.txt')
      expect(fake.calls.map((call) => commandKey(call.command, call.args))).not.toContain('gh auth status')
    } finally {
      consoleCapture.restore()
    }
  })

  test('stops without printing account details when authentication fails', () => {
    const fake = createFakeCliDeps({ outputs: { 'gh auth status': { exitCode: 1, stderr: 'private account details' } } })
    const result = runCli(['--bump', 'minor', '--dry-run'], fake)

    expect(result.exitCode).toBe(1)
    expect(result.output).toContain('gh auth status')
    expect(result.output).not.toContain('private account details')
  })

  test('preflight output includes required dry-run sections', () => {
    const fake = createFakeCliDeps()
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch', '--dry-run'], fake.deps)).toBe(0)
      const output = consoleCapture.logs.join('\n')

      expect(output).toContain('Version')
      expect(output).toContain('Latest tag: conduit-v0.1.16')
      expect(output).toContain('Calculated version: 0.1.17')
      expect(output).toContain('Changelog preview')
      expect(output).toContain('Planned file changes')
      expect(output).toContain('Local checks')
      expect(output).toContain('Signing')
      expect(output).toContain('Exact release steps')
    } finally {
      consoleCapture.restore()
    }
  })

  test('signing detection redacts secrets', () => {
    const fake = createFakeCliDeps({ env: { TAURI_SIGNING_PRIVATE_KEY: 'super-secret-private-key' } })
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch', '--dry-run'], fake.deps)).toBe(0)
      const output = consoleCapture.logs.join('\n')

      expect(output).toContain('TAURI_SIGNING_PRIVATE_KEY: present (value redacted)')
      expect(output).not.toContain('super-secret-private-key')
    } finally {
      consoleCapture.restore()
    }
  })
})

/** What the release says when it has these assets and `gh` answers this */
const errorWith = (assets: string[], outputs: Record<string, CannedOutput>): string => {
  const fake = createFakeCliDeps({ outputs: { [viewCommand]: { exitCode: 0, stdout: releaseViewOf(assets) }, ...outputs } })
  const consoleCapture = captureConsole()

  try {
    expect(runReleaseCli(['--bump', 'patch'], fake.deps)).toBe(1)

    return consoleCapture.errors.join('\n')
  } finally {
    consoleCapture.restore()
  }
}

describe('release verification', () => {
  test('verifies successful Actions run, release assets, and latest.json', () => {
    const fake = createFakeCliDeps()
    const consoleCapture = captureConsole()

    try {
      verifyRelease('conduit-v0.1.17', fake.deps)
      const commands = fake.calls.map((call) => {
        return commandKey(call.command, call.args)
      })

      expect(commands).toEqual([shaCommand, runListCommand, jobsCommand, viewCommand, ...downloadCommands])
      expect(consoleCapture.logs.join('\n')).toContain('Verified GitHub release assets and latest.json for conduit-v0.1.17')
    } finally {
      consoleCapture.restore()
    }
  })

  test('verifies the same tag again, without files of the time before', () => {
    const fake = createFakeCliDeps()
    const consoleCapture = captureConsole()

    try {
      verifyRelease('conduit-v0.1.17', fake.deps)

      const first = fake.events.splice(0)

      verifyRelease('conduit-v0.1.17', fake.deps)

      expect(fake.events).toEqual(first)

      expect(
        first.filter((event) => {
          return !event.startsWith('run:') || event.includes(' --dir ')
        }),
      ).toEqual([])
    } finally {
      consoleCapture.restore()
    }
  })

  test.each(['latest.json', `${macosPackage}.sig`, `${windowsPackage}.sig`])('stops when %s fails to download', (name) => {
    const errors = errorWith(releaseAssets, { [downloadCommand(name)]: { exitCode: 1, stderr: 'synthetic: no network' } })

    expect(errors).toContain(`gh release download conduit-v0.1.17 --pattern ${name} failed with exit code 1`)
    expect(errors).toContain('synthetic: no network')
  })

  test('reports the failed job and run without requesting logs', () => {
    const fake = createFakeCliDeps({
      outputs: {
        [jobsCommand]: { exitCode: 0, stdout: jobsJson({ conclusion: 'failure', name: macosJob }, { name: windowsJob }) },
      },
    })
    const result = runCli(['--bump', 'patch'], fake)

    expect(result.exitCode).toBe(1)
    expect(result.output).toContain(`GitHub Actions release run 12345 failed: ${macosJob}`)
    expect(result.output).toContain('https://github.com/JosueGalRe/shoma/actions/runs/12345')
    expect(fake.events.at(-1)).toBe(`run:${jobsCommand}`)
  })

  test('treats in-progress jobs with empty conclusion as pending, not failed', () => {
    const fake = createFakeCliDeps({
      outputs: {
        [jobsCommand]: [
          {
            exitCode: 0,
            stdout: runJson(
              'in_progress',
              { conclusion: '', name: macosJob, status: 'in_progress' },
              { conclusion: '', name: windowsJob, status: 'in_progress' },
            ),
          },
          { exitCode: 0, stdout: successfulJobsJson },
        ],
      },
    })
    const consoleCapture = captureConsole()
    const waitSpy = spyOn(Atomics, 'wait').mockReturnValue('timed-out')

    try {
      verifyRelease('conduit-v0.1.17', fake.deps)
      const logs = consoleCapture.logs.join('\n')
      const errors = consoleCapture.errors.join('\n')

      expect(logs).toContain('GitHub Actions release jobs passed for run 12345')
      expect(errors).not.toContain('GitHub Actions release run 12345 failed')
      expect(waitSpy).toHaveBeenCalledTimes(1)
      expect(waitSpy.mock.calls[0][3]).toBe(10_000)
    } finally {
      waitSpy.mockRestore()
      consoleCapture.restore()
    }
  })

  test('rejects broken latest.json after download', () => {
    const platforms = { ...latestJson.platforms, 'darwin-aarch64': { ...macosEntry, url: downloadUrl(dmg) } }
    const errors = errorWith(releaseAssets, {
      [downloadCommand('latest.json')]: {
        exitCode: 0,
        stdout: JSON.stringify({ ...latestJson, platforms, version: '0.1.16' }),
      },
    })

    expect(errors).toContain('latest.json validation failed')
    expect(errors).toContain('version must be 0.1.17')
    expect(errors).toContain(`platforms.darwin-aarch64.url must be ${macosEntry.url}`)
  })

  test.each([
    ['macOS', macosPackage, 'darwin-aarch64-app'],
    ['Windows', windowsPackage, 'windows-x86_64-nsis'],
  ])('rejects a signature that is not the one in the %s .sig', (_, name, platform) => {
    const errors = errorWith(releaseAssets, {
      [downloadCommand(`${name}.sig`)]: { exitCode: 0, stdout: signatureOf('another') },
    })

    expect(errors).toContain(`platforms.${platform}.signature must be the one in its package's .sig`)
  })

  test('rejects a release without the macOS updater package', () => {
    const assets = releaseAssets.filter((name) => {
      return name !== macosPackage
    })

    expect(errorWith(assets, {})).toContain(`${macosPackage} is missing`)
  })
})

describe('release CLI real mode', () => {
  test('isolates only the tests and skips just the two macOS tests that run osascript', () => {
    const fake = createFakeCliDeps({ env: { GH_TOKEN: 'synthetic', HOME: '/original' }, platform: 'darwin' })
    const { run } = fake.deps
    let home = ''

    fake.deps.run = (command, args, options) => {
      if (command === 'cargo' && args[0] === 'test') {
        expect(args).toEqual([
          'test',
          '--',
          '--skip',
          'an_app_that_changes_while_the_user_is_asked_stays',
          '--skip',
          'the_administrators_command_does_the_same',
        ])

        home = options?.env?.HOME ?? ''
        expect(home).not.toBe('/original')
        expect(options?.env?.USERPROFILE).toBe(home)
        expect(options?.env?.GH_TOKEN).toBeUndefined()
        expect(readdirSync(home)).toEqual([])
      } else {
        expect(options?.env).toBeUndefined()
      }

      return run(command, args, options)
    }

    expect(runCli(['--bump', 'patch'], fake).exitCode).toBe(0)
    expect(home).not.toBe('')
    expect(existsSync(home)).toBe(false)
  })

  test('runs version writes, changelog insertion, checks, commit, tag, and pushes in order', () => {
    const fake = createFakeCliDeps()
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch'], fake.deps)).toBe(0)

      const mutationEvents = fake.events.filter((event) => {
        return (
          event.startsWith('write:') ||
          event.startsWith('run:pnpm exec') ||
          event.startsWith('run:cargo update') ||
          event.startsWith('run:pnpm --filter') ||
          event.startsWith('run:cargo check') ||
          event.startsWith('run:cargo test') ||
          event.startsWith('run:git add') ||
          event.startsWith('run:git commit') ||
          event.startsWith('run:git tag') ||
          event.startsWith('run:git push') ||
          event.startsWith('run:gh release download')
        )
      })

      expect(mutationEvents).toEqual([
        'run:git tag --list conduit-v*',
        'write:conduit/Cargo.toml',
        'write:conduit/CHANGELOG.md',
        'run:pnpm exec vp fmt conduit/CHANGELOG.md',
        'run:cargo update -w cwd=conduit',
        'run:cargo check cwd=conduit',
        'run:cargo test cwd=conduit',
        'run:git add conduit/Cargo.toml conduit/CHANGELOG.md conduit/Cargo.lock',
        'run:git commit -m chore(conduit): release v0.1.17',
        'run:git tag -a conduit-v0.1.17 -m Conduit v0.1.17',
        'run:git push origin main',
        'run:git push origin conduit-v0.1.17',
        ...downloadCommands.map((command) => {
          return `run:${command}`
        }),
      ])
      expect(fake.writes.get('conduit/Cargo.toml')).toContain('version = "0.1.17"')
      expect(fake.writes.get('conduit/CHANGELOG.md')).toContain('## [0.1.17] — 2026-05-30')
    } finally {
      consoleCapture.restore()
    }
  })

  test('stops on first failed strict check before commit tag or push', () => {
    const fake = createFakeCliDeps({
      outputs: {
        'cargo check': { exitCode: 1, stderr: 'it does not compile\n' },
      },
    })
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch'], fake.deps)).toBe(1)
      const commands = fake.calls.map((call) => {
        return commandKey(call.command, call.args)
      })

      expect(consoleCapture.errors.join('\n')).toContain('Error: cargo check failed with exit code 1')
      expect(consoleCapture.errors.join('\n')).toContain('stdout excerpt:\n(empty)')
      expect(consoleCapture.errors.join('\n')).toContain('stderr excerpt:\nit does not compile')
      expect(consoleCapture.errors.join('\n')).toContain('git status --short:')
      expect(commands).toContain('cargo check')
      expect(commands).not.toContain('cargo test')
      expect(commands).not.toContain('git add -A')
      expect(commands).not.toContain('git commit -m chore(conduit): release v0.1.17')
      expect(commands).not.toContain('git tag -a conduit-v0.1.17 -m Conduit v0.1.17')
      expect(commands).not.toContain('git push origin main')
      expect(commands).not.toContain('git push origin conduit-v0.1.17')
    } finally {
      consoleCapture.restore()
    }
  })

  test('hard-stops when target tag already exists before any mutation', () => {
    const fake = createFakeCliDeps({
      outputs: {
        'git rev-parse --verify --quiet refs/tags/conduit-v0.1.17': { exitCode: 0, stdout: 'existing-tag\n' },
      },
    })
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch'], fake.deps)).toBe(1)
      const commands = fake.calls.map((call) => {
        return commandKey(call.command, call.args)
      })

      expect(consoleCapture.errors.join('\n')).toContain('Target tag conduit-v0.1.17 already exists locally')
      expect(fake.writes.size).toBe(0)
      expect(commands).not.toContain('git log conduit-v0.1.16..HEAD --format=%x1e%H%x1f%s%x1f%b --name-only')
      expect(commands).not.toContain('pnpm exec vp fmt conduit/CHANGELOG.md')
      expect(commands).not.toContain('cargo update -w')
      expect(commands).not.toContain('git commit -m chore(conduit): release v0.1.17')
      expect(commands).not.toContain('git tag -a conduit-v0.1.17 -m Conduit v0.1.17')
      expect(commands).not.toContain('git push origin main')
      expect(commands).not.toContain('git push origin conduit-v0.1.17')
    } finally {
      consoleCapture.restore()
    }
  })
})

/** What the CLI says, and how it ends, without waiting between one try and the next */
const runCli = (args: string[], fake: FakeCliDeps): { exitCode: number; output: string } => {
  const consoleCapture = captureConsole()
  const waitSpy = spyOn(Atomics, 'wait').mockReturnValue('timed-out')

  try {
    const exitCode = runReleaseCli(args, fake.deps)

    return { exitCode, output: [...consoleCapture.logs, ...consoleCapture.errors].join('\n') }
  } finally {
    waitSpy.mockRestore()
    consoleCapture.restore()
  }
}

const verifyWith = (outputs: Record<string, CannedOutput | CannedOutput[]>): { exitCode: number; output: string } => {
  return runCli(['--bump', 'patch'], createFakeCliDeps({ outputs }))
}

const verifyRuns = (...runs: unknown[]): { exitCode: number; output: string } => {
  return verifyWith({ [runListCommand]: { exitCode: 0, stdout: JSON.stringify(runs) } })
}

describe('release run', () => {
  const otherRuns = [
    ['the tag of a version that starts alike', { headBranch: 'conduit-v0.1.170' }],
    ['a title with the tag, from main', { displayTitle: 'conduit-v0.1.17', headBranch: 'main' }],
    ['no branch', { displayTitle: 'conduit-v0.1.17', headBranch: '' }],
    ['another commit', { headSha: '1234567890abcdef' }],
    ['the start of the commit', { headSha: releaseSha.slice(0, 7) }],
    ['another event', { event: 'workflow_dispatch' }],
  ] as const

  test.each(otherRuns)('does not take a run with %s', (_, change) => {
    const { exitCode, output } = verifyRuns({ ...releaseRun, ...change })

    expect(exitCode).toBe(1)
    expect(output).toContain(`Could not find tag-triggered conduit.yml run for conduit-v0.1.17 at ${releaseSha}`)
  })

  test('takes the right one wherever it is among the others', () => {
    const others = otherRuns.map(([, change], index) => {
      return { ...releaseRun, ...change, databaseId: index }
    })

    expect(verifyRuns(...others, releaseRun).exitCode).toBe(0)
    expect(verifyRuns(releaseRun, ...others).exitCode).toBe(0)
  })

  test('waits for it to appear', () => {
    const runs = [[], [releaseRun]].map((list) => {
      return { exitCode: 0, stdout: JSON.stringify(list) }
    })
    const { exitCode, output } = verifyWith({ [runListCommand]: runs })

    expect(exitCode).toBe(0)
    expect(output).toContain('Waiting for GitHub Actions run to appear... (1/12)')
  })

  test('refuses to choose between two', () => {
    const { exitCode, output } = verifyRuns(releaseRun, { ...releaseRun, databaseId: 6 })

    expect(exitCode).toBe(1)
    expect(output).toContain('More than one conduit.yml run for conduit-v0.1.17: 12345, 6')
  })

  test('stops without the commit of the tag', () => {
    const { exitCode, output } = verifyWith({ [shaCommand]: { exitCode: 128, stderr: 'synthetic: no tag' } })

    expect(exitCode).toBe(1)
    expect(output).toContain('synthetic: no tag')
  })
})

const verifyJobs = (...jobs: JobChange[]): string => {
  const outputs = { [jobsCommand]: { exitCode: 0, stdout: jobsJson(...jobs) } }
  const { exitCode, output } = runCli(['--bump', 'patch'], createFakeCliDeps({ outputs }))

  expect(output.includes('Verified GitHub release assets')).toBe(exitCode === 0)

  return exitCode === 0 ? 'ok' : output
}

describe('release jobs', () => {
  const macos = { name: macosJob }
  const windows = { name: windowsJob }
  // What another matrix of the same run could have
  const extras = [
    { name: 'ci' },
    { name: 'native (macos-latest, --target aarch64-apple-darwin)' },
    { name: 'native (windows-latest, --target x86_64-pc-windows-msvc --bundles nsis)' },
    { name: 'native / release (macos-latest, --target aarch64-apple-darwin)' },
    { name: 'release-tests (windows-latest)' },
  ]

  test('takes them in any order, next to any others', () => {
    expect(verifyJobs(macos, windows)).toBe('ok')
    expect(verifyJobs(windows, macos)).toBe('ok')
    expect(verifyJobs(...extras, windows, macos)).toBe('ok')
    expect(verifyJobs(macos, ...extras, windows)).toBe('ok')
  })

  test('does not mind how the others end', () => {
    const failed = extras.map((job) => {
      return { ...job, conclusion: 'failure' }
    })

    expect(verifyJobs(...failed, macos, windows)).toBe('ok')
  })

  test.each([
    ['macOS', macosJob, windows],
    ['Windows', windowsJob, macos],
  ])('needs the one of %s, whatever the others are', (_, name, other) => {
    const missing = `GitHub Actions release run 12345 ended without: ${name}`

    expect(verifyJobs(...extras, other)).toContain(missing)
    expect(verifyJobs(other, other)).toContain('exactly one job called')
    expect(verifyJobs(other, { name }, { name })).toContain(`exactly one job called "${name}"; found 2`)
    expect(verifyJobs(other, { name }, { conclusion: 'skipped', name })).toContain('found 2')
    expect(verifyJobs(other, { name: name.replace('latest', '26') })).toContain(missing)
    // GitHub doesn't expand the matrix of a skipped job
    expect(verifyJobs(other, { conclusion: 'skipped', name: 'release' })).toContain(missing)
  })

  test.each(['skipped', 'cancelled', 'neutral', 'failure'])('does not take one that ended as %s', (conclusion) => {
    expect(verifyJobs(...extras, macos, { conclusion, name: windowsJob })).toContain(
      `GitHub Actions release run 12345 failed: ${windowsJob}`,
    )

    expect(verifyJobs(...extras, windows, { conclusion, name: macosJob })).toContain(
      `GitHub Actions release run 12345 failed: ${macosJob}`,
    )
  })
})

/** What comes of the run as GitHub tells it each time, and how many times it was asked */
const followRun = (...answers: string[]): { asked: number; result: string } => {
  const outputs = {
    [jobsCommand]: answers.map((stdout) => {
      return { exitCode: 0, stdout }
    }),
  }
  const fake = createFakeCliDeps({ outputs })
  const { exitCode, output } = runCli(['--bump', 'patch'], fake)
  const asked = fake.calls.filter((call) => {
    return commandKey(call.command, call.args) === jobsCommand
  }).length

  return { asked, result: exitCode === 0 ? 'ok' : output }
}

describe('release jobs that take a while', () => {
  const macos = { name: macosJob }
  const windows = { name: windowsJob }
  const running = { conclusion: '', status: 'in_progress' }
  const none = runJson('queued')
  const one = runJson('in_progress', macos)
  const both = runJson('in_progress', macos, windows)

  test('waits for those that are not there yet', () => {
    expect(followRun(none, one, both)).toEqual({ asked: 3, result: 'ok' })

    expect(followRun(none, runJson('in_progress', { ...windows, ...running }), runJson('in_progress', windows), both)).toEqual({
      asked: 4,
      result: 'ok',
    })

    expect(followRun(runJson('in_progress', { name: 'ci' }), jobsJson(macos, windows)).asked).toBe(2)
  })

  test.each([
    ['none', none],
    ['one', one],
    ['the other', runJson('in_progress', windows)],
    ['others', runJson('in_progress', { name: 'ci' }, { name: 'native (macos-latest)' })],
    ['one that does not end', runJson('in_progress', macos, { ...windows, ...running })],
  ])('gives up at the limit with %s', (_, answer) => {
    const { asked, result } = followRun(answer)

    expect(asked).toBe(900)
    expect(result).toContain('Timed out waiting for GitHub Actions release jobs to complete')
  })

  test('stops as the run ends without them', () => {
    const without =
      'Found GitHub Actions run 12345 for conduit-v0.1.17\nError: GitHub Actions release run 12345 ended without: '

    expect(followRun(jobsJson())).toEqual({ asked: 1, result: `${without}${macosJob}, ${windowsJob}` })
    expect(followRun(jobsJson(macos))).toEqual({ asked: 1, result: `${without}${windowsJob}` })
    expect(followRun(none, one, jobsJson(windows))).toEqual({ asked: 3, result: `${without}${macosJob}` })

    expect(followRun(jobsJson(macos, { ...windows, ...running }))).toEqual({
      asked: 1,
      result: `${without}${windowsJob}`,
    })
  })

  test('does not wait for the other when one is there twice or went wrong', () => {
    const twice = followRun(runJson('in_progress', macos, macos), both)

    expect(twice.asked).toBe(1)
    expect(twice.result).toContain('found 2')

    for (const conclusion of ['failure', 'cancelled', 'skipped', 'timed_out']) {
      const wrong = followRun(runJson('in_progress', { ...macos, conclusion }), both)

      expect(wrong.asked).toBe(1)
      expect(wrong.result).toContain(`GitHub Actions release run 12345 failed: ${macosJob}`)
    }
  })

  test('needs to know how the run is', () => {
    expect(followRun(JSON.stringify({ jobs: [] })).result).toContain('status')
  })
})

/** What comes of the run of a version, as GitHub tells it each time */
const followVersion = (version: string, ...answers: string[]): string => {
  const fake = withVersion(version, { body: macosNotice, notes: macosNotice })

  fake.outputs.set(
    jobsCommand,
    answers.map((stdout) => {
      return { exitCode: 0, stdout }
    }),
  )

  const { exitCode, output } = runCli(['--bump', 'minor'], fake)

  return exitCode === 0 ? 'ok' : output
}

describe('the jobs of each version', () => {
  const native = bumpVersion(lastClassicVersion, 'minor')
  const classicJobs = [macosJob, windowsJob]
  const publishers = ['ci', 'packages / packages (macos-latest, macos)', 'publish']

  test('are two up to the last classic one, and one since', () => {
    for (const version of ['0.1.17', '0.2.2', lastClassicVersion]) {
      expect(releaseJobsOf(version)).toEqual(classicJobs)
      expect(verify(version, {})).toBe('ok')
      expect(verify(version, { jobs: publishers })).toContain(`ended without: ${macosJob}, ${windowsJob}`)
    }

    for (const version of [bumpVersion(lastClassicVersion, 'patch'), native, '1.0.0']) {
      expect(releaseJobsOf(version)).toEqual(['publish'])
      expect(verify(version, { body: macosNotice, jobs: publishers, notes: macosNotice })).toBe('ok')

      expect(verify(version, { body: macosNotice, jobs: classicJobs, notes: macosNotice })).toContain('ended without: publish')
    }
  })

  test('are waited for while the packages are made, and fail with them', () => {
    const making = runJson('in_progress', {
      conclusion: '',
      name: 'packages / packages (macos-latest, macos)',
      status: 'in_progress',
    })

    expect(followVersion(native, making, making, jobsJson({ name: 'publish' }))).toBe('ok')

    // GitHub skips it if what it needs fails
    for (const conclusion of ['skipped', 'failure', 'cancelled', 'timed_out']) {
      expect(followVersion(native, making, jobsJson({ conclusion, name: 'publish' }))).toContain(
        'release run 12345 failed: publish',
      )
    }

    expect(followVersion(native, jobsJson({ name: 'publish' }, { name: 'publish' }))).toContain('found 2')
    expect(followVersion(native, jobsJson({ name: 'packages / publish' }))).toContain('ended without: publish')
  })
})

type Step = Record<string, unknown>

/** The parts of a workflow, as they're in it, with nothing for those it doesn't have */
const record = (value: unknown): Record<string, unknown> => {
  return Object(value)
}

const steps = (job: unknown): Step[] => {
  const list = record(job).steps

  return Array.isArray(list) ? list.map(record) : []
}

const preflight = ({ build, workflow }: { build?: unknown; workflow?: unknown }): string => {
  const { exitCode, output } = runCli(
    ['--bump', 'patch', '--dry-run'],
    // YAML takes JSON
    createFakeCliDeps({
      build: build === undefined ? undefined : JSON.stringify(build),
      workflow: workflow === undefined ? undefined : JSON.stringify(workflow),
    }),
  )

  return exitCode === 0 ? 'ok' : output
}

/** What a step runs, with each command in a line */
function commandsOf(step?: Record<string, unknown>): string[] {
  return String(step?.run)
    .replaceAll(/\\\n */g, '')
    .trim()
    .split('\n')
}

describe('release workflow', () => {
  const workflow = record(Bun.YAML.parse(realWorkflow))
  const build = record(Bun.YAML.parse(realBuild))
  const jobs = record(workflow.jobs)
  const packages = record(jobs.packages)
  const publish = record(jobs.publish)
  const making = record(record(build.jobs).packages)
  const { include } = record(record(making.strategy).matrix)
  const [macos, windows] = Array.isArray(include) ? include.map(record) : []
  const tagsOnly = "github.event_name == 'push' && startsWith(github.ref, 'refs/tags/conduit-v')"

  test('takes the ones of this repo, with the platforms in any order', () => {
    expect(preflight({})).toBe('ok')

    const matrix = { include: [windows, macos] }

    expect(preflight({ build: { ...build, jobs: { packages: { ...making, strategy: { matrix } } } } })).toBe('ok')
  })

  test.each([
    ['no publisher', { publish: undefined }],
    ['one that waits for nothing', { publish: { ...publish, needs: undefined } }],
    ['one that waits for something else', { publish: { ...publish, needs: 'ci' } }],
    ['one that goes on whatever happens', { publish: { ...publish, if: `always() && ${tagsOnly}` } }],
    ['one for anything', { publish: { ...publish, if: undefined } }],
    ['one with another name', { publish: { ...publish, name: 'Publish' } }],
    ['two of them', { publish: { ...publish, strategy: { matrix: { platform: ['macos-latest', 'macos-26'] } } } }],
    ['no packages', { packages: undefined }],
    ['the packages of another workflow', { packages: { ...packages, uses: './.github/workflows/conduit.yml' } }],
    ['packages for anything', { packages: { ...packages, if: undefined } }],
  ])('refuses %s', (_, change) => {
    expect(preflight({ workflow: { ...workflow, jobs: { ...jobs, ...change } } })).toContain('`publish` must run once')
  })

  test.each([
    ['no concurrency', undefined],
    ['a group of its own for each tag', { ...record(publish.concurrency), group: `conduit-publish-\${{ github.ref }}` }],
    ['another group', { ...record(publish.concurrency), group: 'conduit' }],
    ['only the name of the group', 'conduit-publish'],
    ['the one before canceled', { ...record(publish.concurrency), 'cancel-in-progress': true }],
    ['the ones that wait canceled', { ...record(publish.concurrency), queue: 'single' }],
    ['no queue', { ...record(publish.concurrency), queue: undefined }],
  ])('refuses a publisher with %s', (_, concurrency) => {
    expect(preflight({ workflow: { ...workflow, jobs: { ...jobs, publish: { ...publish, concurrency } } } })).toContain(
      '`publish` must wait for any other one',
    )
  })

  test.each([
    ['no macOS', { include: [windows] }],
    ['no Windows', { include: [macos] }],
    ['nothing in it', { include: [] }],
    ['macOS twice', { include: [macos, macos] }],
    ['a third one', { include: [macos, windows, { ...macos, target: 'x86_64-unknown-linux-gnu' }] }],
    ['another target', { include: [macos, { ...windows, target: 'x86_64-pc-windows-gnu' }] }],
    ['another runner', { include: [macos, { ...windows, platform: 'windows-2019' }] }],
    ['the runner of the other one', { include: [{ ...macos, platform: 'windows-latest' }, windows] }],
    ['another system', { include: [macos, { ...windows, system: 'macos' }] }],
    ['another executable', { include: [macos, { ...windows, executable: 'other.exe' }] }],
    ['no system', { include: [macos, { ...windows, system: undefined }] }],
    ['another key', { include: [{ ...macos, arch: 'arm64' }, windows] }],
    ['the keys the other way round', { include: [Object.fromEntries(Object.entries({ ...macos }).toReversed()), windows] }],
    ...['platform', 'system', 'target', 'executable'].map((key) => {
      return [`a list as ${key}`, { include: [{ ...macos, [key]: [macos?.[key]] }, windows] }] as const
    }),
    // Joined, it's the text of the two
    ['both in one', { include: [{ ...macos, target: `${String(macos?.target)}\n${String(windows?.target)}` }] }],
    [
      'both in one, and nothing else',
      { include: [{ ...macos, target: `${String(macos?.target)}\n${String(windows?.target)}` }, {}] },
    ],
    ['an empty one more', { include: [macos, windows, {}] }],
    ['one of them twice', { include: [macos, windows, windows] }],
    ['no list', { include: { macos, windows } }],
    ['another axis', { channel: ['stable', 'beta'], include: [macos, windows] }],
    ['no matrix', undefined],
  ])('refuses the packages with %s', (_, matrix) => {
    expect(preflight({ build: { ...build, jobs: { packages: { ...making, strategy: { matrix } } } } })).toContain(
      'Conduit release matrix must be exactly macOS arm64 plus Windows x64',
    )
  })

  test('needs each package to be made in its own system', () => {
    const wrong = { ...build, jobs: { packages: { ...making, 'runs-on': 'macos-latest' } } }

    expect(preflight({ build: wrong })).toContain('must be exactly macOS arm64 plus Windows x64')
  })

  test('only publishes with actions that nobody can change', () => {
    const uses = steps(publish).flatMap((step) => {
      return step.uses === undefined ? [] : [step.uses]
    })

    expect(uses).toHaveLength(5)

    for (const action of uses) {
      expect(action).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/)
    }
  })

  test('tests the local build once, whenever it or its commands change', () => {
    const suite = 'scripts/release-conduit-packages-local.test.ts'
    const running = [...Object.entries(jobs), ...Object.entries(record(build.jobs))].flatMap(([name, job]) => {
      return steps(job)
        .flatMap(commandsOf)
        .filter((command) => {
          return command.includes('packages-local')
        })
        .map((command) => {
          return [name, command]
        })
    })

    expect(running).toEqual([
      ['ci', `bun test scripts/release-conduit.test.ts scripts/release-conduit-publish.test.ts ${suite}`],
    ])

    // Half of it doesn't run on Windows
    expect(record(jobs.ci)['runs-on']).toBe('ubuntu-latest')

    for (const event of ['push', 'pull_request']) {
      const { paths } = record(record(workflow.on)[event])

      for (const file of ['scripts/release-conduit-packages-local.ts', suite, 'conduit/package.json', workflowPath]) {
        expect(
          Array.isArray(paths) &&
            paths.some((path) => {
              return new Bun.Glob(String(path)).match(file)
            }),
        ).toBe(true)
      }
    }
  })

  test('needs the tags to start it, not only to name them', () => {
    const on = { push: { branches: ['conduit-v*'], tags: ['v*'] } }

    expect(preflight({ workflow: { ...workflow, on } })).toContain('must trigger on conduit-v* tags')
  })

  test('only signs, publishes or writes in `publish`, with each secret in its step', () => {
    const { publish: _, ...others } = jobs
    const used = /secrets\.|github\.token|GITHUB_TOKEN|tauri-action|contents: write|"contents":"write"/
    const keyed = steps(publish).filter((step) => {
      return used.test(JSON.stringify(step))
    })

    expect(JSON.stringify(others)).not.toMatch(used)
    expect(JSON.stringify(build)).not.toMatch(used)
    expect(Object.keys(packages)).toEqual(['if', 'permissions', 'uses'])
    expect(JSON.stringify({ ...publish, steps: [] }).match(new RegExp(used, 'g'))).toEqual(['"contents":"write"'])
    expect(publish.permissions).toEqual({ contents: 'write' })

    for (const job of [...Object.values(others), build]) {
      expect(record(job).permissions).toEqual({ contents: 'read' })
    }

    expect(
      keyed.map(({ env, name }) => {
        return [name, Object.keys(record(env))]
      }),
    ).toEqual([
      ['Sign', ['TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD']],
      ['Publish', ['GITHUB_TOKEN', 'MACOS', 'WINDOWS']],
    ])

    // Neither in what a step runs, which is in the log
    for (const { run } of [...steps(publish), ...steps(making)]) {
      expect(String(run)).not.toMatch(/\$\{\{|PRIVATE_KEY|TOKEN|set -x/)
    }
  })

  test('signs with what was built before the key is there, and builds nothing with it', () => {
    const commands = Object.fromEntries(
      steps(publish).map((step) => {
        return [step.name, commandsOf(step)]
      }),
    )

    expect(commands['Build the signer and the release preflight']).toEqual([
      'cargo build --manifest-path conduit/Cargo.toml --locked --example release_sign --example release_preflight',
    ])

    expect(
      commands.Sign?.map((line: string) => {
        return line.trim()
      }),
    ).toEqual([
      'for package in "$RUNNER_TEMP"/signing/*.app.tar.gz "$RUNNER_TEMP"/signing/*-setup.exe; do',
      'conduit/target/debug/examples/release_sign "${GITHUB_REF_NAME#conduit-v}" "$package"',
      'done',
    ])

    expect(realWorkflow).not.toMatch(/tauri-apps|cargo tauri|signer sign|npm |npx/)
  })

  test('signs the two packages with this version, and stops at the first that fails', () => {
    const sign = steps(publish).find(({ name }) => {
      return name === 'Sign'
    })
    const dir = mkdtempSync(join(tmpdir(), 'conduit-sign-'))
    const signer = join(dir, 'conduit/target/debug/examples/release_sign')
    const names = [macosPackage, windowsPackage, dmg]

    try {
      mkdirSync(join(signer, '..'), { recursive: true })
      mkdirSync(join(dir, 'signing'))
      writeFileSync(signer, '#!/bin/sh\necho "$1 ${2##*/}"\ntest "${2##*/}" != "$FAILS"\n', { mode: 0o755 })

      for (const name of names) {
        writeFileSync(join(dir, 'signing', name), '')
      }

      const run = (FAILS: string) => {
        const { exitCode, stdout } = Bun.spawnSync({
          cmd: ['/bin/bash', '--noprofile', '--norc', '-eo', 'pipefail', '-c', String(sign?.run)],
          cwd: dir,
          env: { FAILS, GITHUB_REF_NAME: 'conduit-v0.1.17', PATH: '/usr/bin:/bin', RUNNER_TEMP: dir },
        })

        return [exitCode, stdout.toString()]
      }

      expect(run('')).toEqual([0, `0.1.17 ${macosPackage}\n0.1.17 ${windowsPackage}\n`])
      expect(run(macosPackage)).toEqual([1, `0.1.17 ${macosPackage}\n`])
    } finally {
      rmSync(dir, { recursive: true })
    }
  })

  test('goes in order, with nothing that runs after a failure', () => {
    expect(
      steps(publish).map(({ name }) => {
        return name
      }),
    ).toEqual([
      'Checkout code',
      'Install Rust stable',
      'Install Bun',
      'Build the signer and the release preflight',
      'Receive the macOS packages',
      'Receive the Windows package',
      'Check what was received',
      'Sign',
      'Publish',
    ])

    for (const step of [publish, ...steps(publish), making, ...steps(making)]) {
      expect(Object.keys(step)).not.toContain('continue-on-error')
      expect(String(step.if)).not.toMatch(/always|failure|cancelled|!/)
    }

    // What neither `main` nor a pull request does
    expect([packages.if, publish.if]).toEqual([tagsOnly, tagsOnly])

    expect(
      steps(making).flatMap(({ if: condition, uses }) => {
        return String(uses).startsWith('actions/upload-artifact') ? [condition] : []
      }),
    ).toEqual(["github.ref_type == 'tag'"])
  })

  /** The steps that run there, by name. It only knows what the conditions of these steps use. */
  const on = (system: string, event: string, ref: string): string[] => {
    const context: Record<string, string> = {
      'github.event_name': event,
      'github.ref': ref,
      'github.ref_type': ref.startsWith('refs/tags/') ? 'tag' : 'branch',
      'matrix.system': system,
    }

    return steps(making).flatMap(({ if: condition, name }) => {
      const comparisons = typeof condition === 'string' ? condition.split(' && ') : []
      const runs = comparisons.every((comparison) => {
        const { left = '', right = '' } = /^(?<left>[\w.]+) == '(?<right>[^']*)'$/.exec(comparison)?.groups ?? {}

        expect(Object.keys(context)).toContain(left)

        return context[left] === right
      })

      return runs ? [String(name)] : []
    })
  }

  describe('the packages', () => {
    const before = ['Checkout code', 'Install Rust stable', 'Fix cargo PATH', 'Install Bun']
    const made = [...before, 'Test what makes and checks the packages', 'Compile Conduit']
    const stepsOf = {
      macos: [...made, 'Make the macOS packages', 'Check the packages'],
      windows: [...made, 'Get NSIS', 'Make the Windows installer', 'Check the packages'],
    }

    test.each(['macos', 'windows'] as const)(
      'are made on %s for a tag as on `main`, and only handed over for a tag',
      (system) => {
        expect(on(system, 'push', 'refs/heads/main')).toEqual(stepsOf[system])
        expect(on(system, 'push', 'refs/tags/conduit-v9.9.9')).toEqual([...stepsOf[system], 'Hand them over'])

        expect(making.outputs).toEqual({
          macos: '${{ steps.check.outputs.macos }}',
          windows: '${{ steps.check.outputs.windows }}',
        })
      },
    )

    test('come from the executable that was compiled, with no tool but the official NSIS', () => {
      const commands = Object.fromEntries(
        steps(making).map((step) => {
          return [step.name, commandsOf(step)]
        }),
      )

      expect(commands['Test what makes and checks the packages']).toEqual([
        'bun test ../scripts/release-conduit-packages.test.ts ../scripts/release-conduit-packages-minimum.test.ts "../scripts/release-conduit-packages-$SYSTEM.test.ts"',
      ])

      expect(commands['Make the macOS packages']).toEqual([
        'bun ../scripts/release-conduit-packages-macos.ts "$RUNNER_TEMP/compiled/$EXECUTABLE" "$RUNNER_TEMP/bundle"',
      ])

      // The script that takes it unpacks nothing before it checks its hash
      expect(commands['Get NSIS']).toEqual([
        `curl -fsSL --proto '=https' --retry 3 -o "$RUNNER_TEMP/nsis-3.13.zip" https://sourceforge.net/projects/nsis/files/NSIS%203/3.13/nsis-3.13.zip/download`,
      ])

      expect(commands['Make the Windows installer']).toEqual([
        'bun ../scripts/release-conduit-packages-windows.ts "$RUNNER_TEMP/compiled/$EXECUTABLE" "$RUNNER_TEMP/bundle" "$RUNNER_TEMP/nsis-3.13.zip"',
      ])

      expect(commands['Check the packages']).toEqual([
        'bun ../scripts/release-conduit-packages.ts "$SYSTEM" "$RUNNER_TEMP/compiled/$EXECUTABLE" "$RUNNER_TEMP/bundle" "$RUNNER_TEMP/handover"',
      ])

      expect(realBuild).not.toMatch(/tauri-apps|cargo tauri|pnpm|npm |npx/)
    })
  })
})

describe('origin', () => {
  const fetchCommand = 'git remote get-url origin'
  const pushCommand = 'git remote get-url --push --all origin'

  /** What the preflight says, and whether it did anything but ask for the two places */
  const withOrigin = (fetches: string, pushes: string): { acts: boolean; result: string } => {
    const fake = createFakeCliDeps({
      outputs: { [fetchCommand]: { exitCode: 0, stdout: fetches }, [pushCommand]: { exitCode: 0, stdout: pushes } },
    })
    const { exitCode, output } = runCli(['--bump', 'patch', '--dry-run'], fake)
    const acts = fake.calls.some((call) => {
      return ![fetchCommand, pushCommand].includes(commandKey(call.command, call.args))
    })

    return { acts, result: exitCode === 0 ? 'ok' : output }
  }

  const ssh = 'git@github.com:JosueGalRe/shoma.git'

  test.each([
    ssh,
    'git@github.com:JosueGalRe/shoma',
    'ssh://git@github.com/JosueGalRe/shoma.git',
    'ssh://git@github.com/JosueGalRe/shoma',
    'https://github.com/JosueGalRe/shoma.git',
    'https://github.com/JosueGalRe/shoma',
    'https://github.com/josuegalre/Shoma.git',
  ])('takes %s', (url) => {
    expect(withOrigin(`${url}\n`, `${url}\n`).result).toBe('ok')
    expect(withOrigin(`${ssh}\n`, `${url}\n`).result).toBe('ok')
  })

  test.each([
    'git@github.com:synthetic/shoma.git',
    'git@github.com:JosueGalRe/shoma-synthetic.git',
    'git@github.com:synthetic/JosueGalRe/shoma.git',
    'git@gitlab.com:JosueGalRe/shoma.git',
    'git@github.com.synthetic.test:JosueGalRe/shoma.git',
    'git@githubxcom:JosueGalRe/shoma.git',
    'https://github.com.synthetic.test/JosueGalRe/shoma.git',
    'https://synthetic.test/github.com/JosueGalRe/shoma.git',
    'https://github.com@synthetic.test/JosueGalRe/shoma.git',
    'https://synthetic.test/https://github.com/JosueGalRe/shoma.git',
    'http://github.com/JosueGalRe/shoma.git',
    'https://user:synthetic-token@github.com/JosueGalRe/shoma.git',
    'https://synthetic-token@github.com/JosueGalRe/shoma.git',
    '/synthetic/JosueGalRe/shoma.git',
    '',
    `${ssh}\n${ssh}`,
    `${ssh}\ngit@github.com:synthetic/shoma.git`,
    `git@github.com:synthetic/shoma.git\n${ssh}`,
  ])('refuses %j before anything else, without showing it', (url) => {
    for (const [origin, does] of [
      [withOrigin(`${ssh}\n`, `${url}\n`), 'push to'],
      [withOrigin(`${url}\n`, `${ssh}\n`), 'fetch from'],
    ] as const) {
      expect(origin.result).toBe(
        `Error: origin must ${does} github.com/JosueGalRe/shoma and nowhere else, by SSH or by HTTPS without credentials`,
      )

      expect(origin.acts).toBe(false)
    }
  })
})

interface Published {
  body?: unknown
  /** Those of its run, all of them right */
  jobs?: string[]
  notes?: unknown
}

/** GitHub and the repo with `version` about to be made after `previous`, or already published with these notes */
const withVersion = (
  version: string,
  published: Published,
  { changelog = '# Changelog\n\n## [Unreleased]\n', previous = lastClassicVersion } = {},
): FakeCliDeps => {
  const rename = (text: string): string => {
    return text.replaceAll('0.1.17', version).replaceAll('0.1.16', previous)
  }
  const fake = createFakeCliDeps({
    outputs: {
      [downloadCommand('latest.json')]: { exitCode: 0, stdout: JSON.stringify({ ...latestJson, notes: published.notes }) },
      'git tag --list conduit-v*': { exitCode: 0, stdout: 'conduit-v0.1.16\n' },
      [jobsCommand]: {
        exitCode: 0,
        stdout: jobsJson(
          ...(published.jobs ?? releaseJobsOf(version)).map((name) => {
            return { name }
          }),
        ),
      },
      [viewCommand]: {
        exitCode: 0,
        stdout: JSON.stringify({ ...JSON.parse(releaseViewOf(releaseAssets)), body: published.body }),
      },
    },
  })

  const outputs = [...fake.outputs]

  fake.outputs.clear()

  for (const [command, output] of outputs) {
    fake.outputs.set(rename(command), JSON.parse(rename(JSON.stringify(output))))
  }

  const { readText } = fake.deps

  fake.deps.readText = (path): string => {
    return path === 'conduit/CHANGELOG.md' ? (fake.writes.get(path) ?? changelog) : rename(readText(path))
  }

  return fake
}

/** Its lines with something in them, whatever they end with */
const withText = (text: string): string[] => {
  return text.split(/\r?\n/).filter(Boolean)
}

/** What verifying it on its own says, with nothing but its tag */
const verify = (version: string, published: Published): string => {
  const consoleCapture = captureConsole()

  try {
    verifyRelease(`conduit-v${version}`, withVersion(version, published).deps)

    return 'ok'
  } catch (error) {
    return String(error)
  } finally {
    consoleCapture.restore()
  }
}

/** The updater's tests that call `call`, by their name for Cargo */
const callers = (file: string, call: string): string[] => {
  const [, tests = ''] = repoFile(`conduit/src/updater/${file}.rs`).split('\nmod tests {')

  return tests.split(/\bfn (?=\w+\()/).flatMap((body) => {
    const [name = ''] = body.split('(')

    return body.slice(name.length).includes(call) ? [`updater::${file}::tests::${name}`] : []
  })
}

describe('the headless tests of `native`', () => {
  const { native } = record(record(Bun.YAML.parse(realWorkflow)).jobs)
  const step = steps(native).find(({ name }) => {
    return name === 'Run headless tests'
  })
  const macosUpdater = [
    'updater::macos::tests::an_app_that_changes_while_the_user_is_asked_stays',
    'updater::macos::tests::the_administrators_command_does_the_same',
  ]
  const windowsShell = 'updater::windows::tests::the_system_says_when_it_cant_open_it'
  const starts = 'tests::it_starts_with_its_window_unless_the_system_starts_it'
  const lateList = 'native::devices::tests::a_list_from_before_a_change_never_comes_after_the_one_with_it'

  /** What must run on each system, by target, with one test for each module, and what must not */
  const suites = (system: string): { runs: Record<string, string[]>; stays: Record<string, string[]> } => {
    const isMacos = system === 'macOS'
    const modules = ['fixture', 'tests', 'tray', 'window'].map((name) => {
      return `desktop::${name}::one`
    })

    modules.push(
      ...['copy', 'dialog', 'presence', 'qr', 'state', 'update'].map((name) => {
        return `native::${name}::tests::one`
      }),
    )

    return {
      runs: {
        conduit: [starts],
        desktop: ['one'],
        fixtures: ['one'],
        lib: [
          'i18n::tests::one',
          ...modules,
          'updates::tests::the_accepted_one_downloads_installs_and_restarts_once',
          ...(isMacos
            ? [
                'desktop::menu::tests::one',
                'native::double_click::tests::one',
                'updates::tests::with_an_updater::one',
                lateList,
              ]
            : ['native::devices::tests::one']),
        ],
        native_window: ['one'],
        signed_packages: [
          'updater::tests::one',
          'updater::windows::tests::one',
          ...(isMacos ? ['installation::tests::one', 'release_preflight::tests::one', 'updater::macos::tests::one'] : []),
        ],
      },
      stays: {
        // They open windows, use the system's instance or are in `signed_packages` too
        lib: ['desktop::instance::tests::one', 'desktop::system::tests::one', 'native::tests::one', 'updater::tests::one'],
        signed_packages: isMacos ? macosUpdater : [windowsShell],
      },
    }
  }

  /** Runs the step itself with a Cargo that only chooses, as the real one does, among these tests */
  const runStep = (system: string, lost?: string, change = String(step?.run)) => {
    const dir = mkdtempSync(join(tmpdir(), 'conduit-headless-'))

    try {
      const { runs, stays } = suites(system)
      const tests = Object.fromEntries(
        Object.entries(runs).map(([target, names]) => {
          return [target, [...names, ...(stays[target] ?? [])]]
        }),
      )
      const cargo = `#!${process.execPath}
        const tests = ${JSON.stringify(tests)}
        const args = process.argv.slice(2)
        const end = args.includes('--') ? args.indexOf('--') : args.length
        const filters = args.slice(end + 1)
        const skips = filters.filter((_, at) => filters[at - 1] === '--skip')
        const wanted = filters.filter((filter) => filter !== '--skip' && !skips.includes(filter))
        for (const target of Object.keys(tests).filter((name) => args.slice(0, end).some((arg) => arg === name || arg === '--' + name))) {
          const chosen = tests[target].filter((name) => {
            return name !== process.env.LOST && (wanted.length === 0 || wanted.some((one) => name.includes(one))) && !skips.some((one) => name.includes(one))
          })
          console.log('running ' + chosen.length + ' tests')
          for (const name of chosen) console.log('test ' + name + ' ... ok')
        }`

      mkdirSync(join(dir, 'bin'))
      writeFileSync(join(dir, 'bin/cargo'), cargo)
      writeFileSync(join(dir, 'bin/rustup'), '#!/bin/sh\necho /rustup\n')
      chmodSync(join(dir, 'bin/cargo'), 0o755)
      chmodSync(join(dir, 'bin/rustup'), 0o755)

      const run = (LOST?: string) => {
        return Bun.spawnSync({
          cmd: ['/bin/bash', '--noprofile', '--norc', '-eo', 'pipefail', '-c', change],
          env: { CARGO_HOME: dir, LOST, PATH: `${join(dir, 'bin')}:/usr/bin:/bin`, RUNNER_OS: system, RUNNER_TEMP: dir },
        })
      }

      // What a run with all of them leaves there doesn't count for the next one
      if (lost !== undefined) {
        run()
      }

      const { exitCode, stderr, stdout } = run(lost)
      const ran = [...stdout.toString().matchAll(/^test (?<name>.+) \.\.\. ok$/gm)].map(({ groups }) => {
        return groups?.name ?? ''
      })

      return { error: stderr.toString(), exitCode, ran }
    } finally {
      rmSync(dir, { force: true, recursive: true })
    }
  }

  test.each(['macOS', 'Windows'])('are these on %s, each once', (system) => {
    const { error, exitCode, ran } = runStep(system)

    expect(error).toBe('')
    expect(exitCode).toBe(0)
    expect(ran.toSorted()).toEqual(Object.values(suites(system).runs).flat().toSorted())
  })

  test.each(['macOS', 'Windows'])(
    'fail on %s without any one of them',
    (system) => {
      for (const name of Object.values(suites(system).runs).flat()) {
        const { error, exitCode } = runStep(system, name)

        expect(exitCode, name).toBe(1)
        expect(error, name).toMatch(/^(?:One of them had no test to run|No test of .+ ran)\n$/)
      }
    },
    60_000,
  )

  test('fail when one of them does', () => {
    const failing = String(step?.run).replace('cargo test', 'false')

    expect(failing).not.toBe(String(step?.run))
    expect(runStep('macOS', undefined, failing).exitCode).toBe(1)
  })

  test('leave out every test that starts a process or asks the system, by its name', () => {
    expect(callers('macos', 'Command::new(')).toEqual(['updater::macos::tests::run_unelevated'])
    expect(callers('macos', 'run_unelevated(').toSorted()).toEqual(macosUpdater)
    expect(callers('windows', '= open(')).toEqual([windowsShell])
  })
})

describe('the notice of the native versions', () => {
  // Whatever the first native one is, and the one after it
  const first = bumpVersion(lastClassicVersion, 'minor')
  const second = bumpVersion(first, 'patch')
  const changes = groupChangelogCommits([commit({ sha: 'a111111999' })])
  const classicEntry = generateChangelogEntry(lastClassicVersion, '2026-05-29', changes)
  const other = '### Added\n- feat(conduit): synthetic (a111111)'
  const wrongNotes = [
    ['no notes', null],
    ['nothing in them', ''],
    ['no notice', other],
    ['the notice after the rest', `${other}\n${macosNotice}`],
    ['the notice in the second line', `\n${macosNotice}\n${other}`],
    ['the notice under a heading', `### Changed\n${macosNotice}\n${other}`],
    ['the notice twice', `${macosNotice}\n${other}\n${macosNotice}`],
    ['the notice twice, with the line ends of Windows', `${macosNotice}\r\n${other}\r\n${macosNotice}\r\n`],
    ['the notice twice, with half a line end after it', `${macosNotice}\r\n${other}\r\n${macosNotice}\r`],
    ['something else in its line', `${macosNotice} Synthetic.\n${other}`],
    ['a space before it', ` ${macosNotice}\n${other}`],
    ['another version in it', `${macosNotice.replace(lastClassicVersion, '0.2.2')}\n${other}`],
  ] as const

  test('is an item that every client shows as it is', () => {
    expect(macosNotice).toBe('- macOS 14 or later is required. If you use macOS 13 or earlier, stay on Conduit 0.3.0.')
    // Nothing the native window takes for a mark
    expect(macosNotice.slice(2)).not.toMatch(/[*`#\n]/)
  })

  test('is in no version up to the last classic one, and in all after it', () => {
    for (const version of ['0.1.17', '0.2.99', lastClassicVersion]) {
      expect(generateChangelogEntry(version, '2026-05-30', changes)).not.toContain('macOS')
    }

    for (const bump of ['patch', 'minor', 'major'] as const) {
      const version = bumpVersion(lastClassicVersion, bump)

      expect(generateChangelogEntry(version, '2026-05-30', changes)).toBe(
        `## [${version}] — 2026-05-30\n\n${macosNotice}\n\n### Added\n- feat(conduit): add release automation (a111111)`,
      )
    }
  })

  test('is not a change on its own', () => {
    expect(() => {
      return generateChangelogEntry(first, '2026-05-30', groupChangelogCommits([]))
    }).toThrow(EmptyChangelogError)
  })

  test('goes along with what Unreleased has, only once, and leaves the classic entries alone', () => {
    const made = generateChangelogEntry(first, '2026-05-30', changes)

    for (const unreleased of [
      '',
      `${macosNotice}\n\n`,
      '### Changed\n\n- synthetic\n\n',
      `${macosNotice}\n- synthetic\n\n`,
      `### Changed\n\n- synthetic\n${macosNotice}\n\n`,
    ]) {
      const changelog = insertChangelogEntry(`## [Unreleased]\n\n${unreleased}${classicEntry}\n`, made)
      const [notice, ...rest] = releaseNotes(changelog, first).split('\n')

      expect(notice).toBe(macosNotice)
      expect(rest).not.toContain(macosNotice)
      expect(rest.includes('- synthetic')).toBe(unreleased.includes('- synthetic'))
      expect(changelog.endsWith(`\n${classicEntry}\n`)).toBe(true)
    }
  })

  test('is not taken from Unreleased for a classic one, even one that quotes it', () => {
    const quoted = `${classicEntry}\n\n### Changed\n${macosNotice}\n- docs(conduit): say "${macosNotice}"`

    for (const classic of [classicEntry, quoted]) {
      for (const end of ['\n', '\r\n']) {
        const unreleased = `${macosNotice}${end}- synthetic${end}`

        expect(insertChangelogEntry(`## [Unreleased]\n\n${unreleased}`, classic)).toBe(
          `## [Unreleased]\n\n${classic}\n\n${unreleased}`,
        )
      }
    }
  })

  test.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('goes once with what Unreleased has in %s, and changes no other line', (_, end) => {
    const made = generateChangelogEntry(first, '2026-05-30', changes)
    const quote = `- docs(conduit): say "${macosNotice}"`
    // What was published, with the notice of another version in it
    const older = ['## [0.2.2] — 2026-05-28', '', macosNotice, '- old', ''].join(end)

    for (const [lines, kept] of [
      [[macosNotice], []],
      [[macosNotice, '- synthetic'], ['- synthetic']],
      [
        ['### Changed', '', '- synthetic', quote, macosNotice],
        ['### Changed', '', '- synthetic', quote],
      ],
      [
        [macosNotice, '', '- synthetic  ', macosNotice, macosNotice],
        ['', '- synthetic  '],
      ],
      [
        [`${macosNotice} `, ` ${macosNotice}`],
        [`${macosNotice} `, ` ${macosNotice}`],
      ],
    ]) {
      for (const after of [older, '']) {
        const changelog = insertChangelogEntry(['## [Unreleased]', '', ...lines, after].join(end), made)

        expect(changelog.endsWith(`${end}${after}`)).toBe(true)
        expect(withText(changelog)).toEqual(withText(['## [Unreleased]', made, ...kept, after].join('\n')))

        const notes = releaseNotes(changelog, first)

        expect(verify(first, { body: notes, notes })).toBe('ok')
      }
    }
  })

  test('is made and verified in one native version after another', () => {
    let changelog = `# Changelog\n\n## [Unreleased]\n\n${classicEntry}\n`

    for (const [previous, version, bump] of [
      [lastClassicVersion, first, 'minor'],
      [first, second, 'patch'],
    ] as const) {
      const made = generateChangelogEntry(
        version,
        '2026-05-30',
        groupChangelogCommits([commit({ sha: 'abcdef1234567890', subject: 'feat(conduit): add release dry-run' })]),
      )
      const notes = releaseNotes(made, version)
      const fake = withVersion(version, { body: notes, notes }, { changelog, previous })
      const { exitCode, output } = runCli(['--bump', bump], fake)

      expect(output).toContain(`Verified GitHub release assets and latest.json for conduit-v${version}`)
      expect(exitCode).toBe(0)
      changelog = fake.writes.get('conduit/CHANGELOG.md') ?? ''
      expect(releaseNotes(changelog, version)).toBe(notes)
      expect(verify(version, { body: notes, notes })).toBe('ok')
    }

    expect(changelog.split(macosNotice)).toHaveLength(3)
    expect(changelog.endsWith(`\n${classicEntry}\n`)).toBe(true)
  })

  test('shows in the dry-run', () => {
    const { exitCode, output } = runCli(['--bump', 'minor', '--dry-run'], withVersion(first, {}))

    expect(exitCode).toBe(0)
    expect(output).toContain(`## [${first}] — 2026-05-30\n\n${macosNotice}\n`)
  })

  test.each([
    ['nothing else', macosNotice],
    ['the rest of the notes', `${macosNotice}\n${other}`],
    ['empty lines', `${macosNotice}\n\n${other}\n\n`],
    ['the line ends of Windows', `${macosNotice}\r\n${other}\r\n`],
  ])('passes with %s, in either place', (_, notes) => {
    expect(verify(first, { body: notes, notes: macosNotice })).toBe('ok')
    expect(verify(first, { body: macosNotice, notes })).toBe('ok')
  })

  test.each(wrongNotes)('refuses %s, in either place, and in a later version too', (_, wrong) => {
    for (const version of [first, second]) {
      const rule = `must have this as its first line, and only there: ${macosNotice}`

      expect(verify(version, { body: wrong, notes: macosNotice })).toContain(
        `GitHub release conduit-v${version}: its notes ${rule}`,
      )

      expect(verify(version, { body: macosNotice, notes: wrong })).toContain(`latest.json validation failed: notes ${rule}`)
    }
  })

  test('is not asked of a classic one, whatever its notes are', () => {
    for (const version of ['0.2.2', lastClassicVersion]) {
      for (const [, notes] of [...wrongNotes, ['the notice', macosNotice]] as const) {
        expect(verify(version, { body: notes, notes })).toBe('ok')
      }

      // As before `body` was asked for
      expect(verify(version, {})).toBe('ok')
    }
  })
})
