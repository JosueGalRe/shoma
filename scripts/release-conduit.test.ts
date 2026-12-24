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
  parseConduitTag,
  planVersionFileUpdates,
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

const workflow = [
  'name: Build Conduit',
  'on:',
  '  push:',
  '    tags:',
  "      - 'conduit-v*'",
  'jobs:',
  '  release:',
  '    strategy:',
  '      matrix:',
  '        include:',
  "          - platform: 'macos-latest'",
  "            args: '--target aarch64-apple-darwin'",
  "          - platform: 'windows-latest'",
  "            args: '--target x86_64-pc-windows-msvc --bundles nsis'",
  '    steps:',
].join('\n')

const commandKey = (command: string, args: string[]): string => `${command} ${args.join(' ')}`


const successfulRunListJson = JSON.stringify([
  {
    conclusion: null,
    createdAt: '2026-05-30T00:00:00Z',
    databaseId: 12345,
    displayTitle: 'conduit-v0.1.17',
    event: 'push',
    headBranch: 'conduit-v0.1.17',
    headSha: 'abcdef1234567890',
    status: 'in_progress',
  },
])

const successfulJobsJson = JSON.stringify({
  jobs: [
    { conclusion: 'success', name: 'release (macos-latest, aarch64-apple-darwin)', status: 'completed' },
    { conclusion: 'success', name: 'release (windows-latest, x86_64-pc-windows-msvc)', status: 'completed' },
  ],
})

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

const viewCommand = 'gh release view conduit-v0.1.17 --repo JosueGalRe/shoma --json tagName,isDraft,isPrerelease,assets,url'
const downloadCommand = (name: string): string => {
  return `gh release download conduit-v0.1.17 --repo JosueGalRe/shoma --pattern ${name} --output -`
}

const downloadCommands = ['latest.json', `${macosPackage}.sig`, `${windowsPackage}.sig`].map(downloadCommand)

const createFakeCliDeps = (overrides?: {
  env?: Record<string, string | undefined>
  outputs?: Record<string, CannedOutput | CannedOutput[]>
}): FakeCliDeps => {
  const calls: CommandCall[] = []
  const events: string[] = []
  const writes = new Map<string, string>()
  const outputs = new Map<string, CannedOutput | CannedOutput[]>([
    ['git fetch --tags origin', { exitCode: 0 }],
    ['git branch --show-current', { exitCode: 0, stdout: 'main\n' }],
    ['git remote get-url origin', { exitCode: 0, stdout: 'git@github.com:JosueGalRe/shoma.git\n' }],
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
    [
      'gh run list --workflow conduit.yml --json databaseId,headBranch,headSha,event,status,conclusion,displayTitle,createdAt',
      { exitCode: 0, stdout: successfulRunListJson },
    ],
    ['gh run view 12345 --json jobs', { exitCode: 0, stdout: successfulJobsJson }],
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
      exists: (path) => path === '.github/workflows/conduit.yml',
      readText: (path) => {
        events.push(`read:${path}`)

        const written = writes.get(path)

        if (written !== undefined) {
          return written
        }

        if (path === '.github/workflows/conduit.yml') {
          return workflow
        }

        if (path === 'conduit/src-tauri/tauri.conf.json') {
          return '{\n  "version": "0.1.16",\n  "bundle": {\n    "createUpdaterArtifacts": true\n  }\n}\n'
        }

        if (path === 'conduit/package.json') {
          return '{\n  "name": "@shoma/conduit",\n  "version": "0.1.16"\n}\n'
        }

        if (path === 'conduit/src-tauri/Cargo.toml') {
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
      commit({ files: ['conduit/src-tauri/src/main.rs'], sha: 'a111111' }),
      commit({ files: ['.github/workflows/conduit.yml'], sha: 'b222222', subject: 'ci(conduit): harden release workflow' }),
      commit({ files: ['scripts/release-conduit.test.ts'], sha: 'c333333', subject: 'test(conduit): cover release utils' }),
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
    ).toEqual(['a111111', 'b222222', 'c333333', 'd444444', 'e555555'])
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
        files: ['packages/protocol-contract/src/index.ts', 'conduit/src-tauri/src/protocol.rs'],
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
  test('plans all three version file updates together', () => {
    expect(
      planVersionFileUpdates('0.1.17').map((update) => {
        return update.path
      }),
    ).toEqual(['conduit/package.json', 'conduit/src-tauri/Cargo.toml', 'conduit/src-tauri/tauri.conf.json'])
  })

  test('normalizes mismatched version files to next version', () => {
    const updates = planVersionFileUpdates('0.1.17')
    const byPath = new Map(
      updates.map((update) => {
        return [update.path, update.update]
      }),
    )

    expect(byPath.get('conduit/package.json')?.('{\n  "version": "0.1.15"\n}\n')).toBe('{\n  "version": "0.1.17"\n}\n')

    expect(byPath.get('conduit/src-tauri/Cargo.toml')?.('[package]\nversion = "0.1.14"\n')).toBe(
      '[package]\nversion = "0.1.17"\n',
    )

    expect(byPath.get('conduit/src-tauri/tauri.conf.json')?.('{\n  "version": "0.1.16"\n}\n')).toBe(
      '{\n  "version": "0.1.17"\n}\n',
    )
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
        'git fetch --tags origin',
        'git branch --show-current',
        'git remote get-url origin',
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

      expect(commands).toEqual([
        'gh run list --workflow conduit.yml --json databaseId,headBranch,headSha,event,status,conclusion,displayTitle,createdAt',
        'gh run view 12345 --json jobs',
        viewCommand,
        ...downloadCommands,
      ])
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

  test('collects failed Actions log evidence', () => {
    const fake = createFakeCliDeps({
      outputs: {
        'gh run view 12345 --json jobs': {
          exitCode: 0,
          stdout: JSON.stringify({
            jobs: [
              { conclusion: 'failure', name: 'release (macos-latest, aarch64-apple-darwin)', status: 'completed' },
              { conclusion: 'success', name: 'release (windows-latest, x86_64-pc-windows-msvc)', status: 'completed' },
            ],
          }),
        },
        'gh run view 12345 --log-failed': { exitCode: 0, stdout: 'macOS signer failed\nstack trace line\n' },
      },
    })
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch'], fake.deps)).toBe(1)
      const errors = consoleCapture.errors.join('\n')

      expect(errors).toContain('GitHub Actions release run 12345 failed')
      expect(errors).toContain('Failed log excerpt:')
      expect(errors).toContain('macOS signer failed')
      expect(fake.calls.map((call) => commandKey(call.command, call.args))).toContain('gh run view 12345 --log-failed')
    } finally {
      consoleCapture.restore()
    }
  })

  test('treats in-progress jobs with empty conclusion as pending, not failed', () => {
    const fake = createFakeCliDeps({
      outputs: {
        'gh run view 12345 --json jobs': [
          {
            exitCode: 0,
            stdout: JSON.stringify({
              jobs: [
                { conclusion: '', name: 'release (macos-latest, aarch64-apple-darwin)', status: 'in_progress' },
                { conclusion: '', name: 'release (windows-latest, x86_64-pc-windows-msvc)', status: 'in_progress' },
              ],
            }),
          },
          { exitCode: 0, stdout: successfulJobsJson },
        ],
      },
    })
    const consoleCapture = captureConsole()

    try {
      verifyRelease('conduit-v0.1.17', fake.deps)
      const logs = consoleCapture.logs.join('\n')
      const errors = consoleCapture.errors.join('\n')

      expect(logs).toContain('GitHub Actions release jobs passed for run 12345')
      expect(errors).not.toContain('GitHub Actions release run 12345 failed')
    } finally {
      consoleCapture.restore()
    }
  }, 15_000)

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
  test('runs version writes, changelog insertion, checks, commit, tag, and pushes in order', () => {
    const fake = createFakeCliDeps()
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch'], fake.deps)).toBe(0)

      const mutationEvents = fake.events
        .filter((event) => {
          return event.startsWith('write:') || event.startsWith('run:pnpm exec') || event.startsWith('run:cargo update') || event.startsWith('run:pnpm --filter') || event.startsWith('run:cargo check') || event.startsWith('run:cargo test') || event.startsWith('run:git add') || event.startsWith('run:git commit') || event.startsWith('run:git tag') || event.startsWith('run:git push') || event.startsWith('run:gh release download')
        })

      expect(mutationEvents).toEqual([
        'run:git tag --list conduit-v*',
        'write:conduit/package.json',
        'write:conduit/src-tauri/Cargo.toml',
        'write:conduit/src-tauri/tauri.conf.json',
        'write:conduit/CHANGELOG.md',
        'run:pnpm exec vp fmt conduit/src-tauri/tauri.conf.json conduit/CHANGELOG.md',
        'run:cargo update -w cwd=conduit/src-tauri',
        'run:pnpm --filter @shoma/conduit typecheck',
        'run:pnpm --filter @shoma/conduit test',
        'run:pnpm --filter @shoma/conduit build:frontend',
        'run:cargo check --manifest-path conduit/src-tauri/Cargo.toml',
        'run:cargo test --manifest-path conduit/src-tauri/Cargo.toml',
        'run:git add conduit/package.json conduit/src-tauri/Cargo.toml conduit/src-tauri/tauri.conf.json conduit/CHANGELOG.md conduit/src-tauri/Cargo.lock',
        'run:git commit -m chore(conduit): release v0.1.17',
        'run:git tag -a conduit-v0.1.17 -m Conduit v0.1.17',
        'run:git push origin main',
        'run:git push origin conduit-v0.1.17',
        ...downloadCommands.map((command) => {
          return `run:${command}`
        }),
      ])
      expect(fake.writes.get('conduit/package.json')).toContain('"version": "0.1.17"')
      expect(fake.writes.get('conduit/src-tauri/Cargo.toml')).toContain('version = "0.1.17"')
      expect(fake.writes.get('conduit/src-tauri/tauri.conf.json')).toContain('"version": "0.1.17"')
      expect(fake.writes.get('conduit/CHANGELOG.md')).toContain('## [0.1.17] — 2026-05-30')
    } finally {
      consoleCapture.restore()
    }
  })

  test('stops on first failed strict check before commit tag or push', () => {
    const fake = createFakeCliDeps({
      outputs: {
        'pnpm --filter @shoma/conduit build:frontend': { exitCode: 1, stderr: 'frontend build failed\n' },
      },
    })
    const consoleCapture = captureConsole()

    try {
      expect(runReleaseCli(['--bump', 'patch'], fake.deps)).toBe(1)
      const commands = fake.calls.map((call) => {
        return commandKey(call.command, call.args)
      })

      expect(consoleCapture.errors.join('\n')).toContain('Error: pnpm --filter @shoma/conduit build:frontend failed with exit code 1')
      expect(consoleCapture.errors.join('\n')).toContain('stdout excerpt:\n(empty)')
      expect(consoleCapture.errors.join('\n')).toContain('stderr excerpt:\nfrontend build failed')
      expect(consoleCapture.errors.join('\n')).toContain('git status --short:')
      expect(commands).toContain('pnpm --filter @shoma/conduit typecheck')
      expect(commands).toContain('pnpm --filter @shoma/conduit test')
      expect(commands).toContain('pnpm --filter @shoma/conduit build:frontend')
      expect(commands).not.toContain('cargo check --manifest-path conduit/src-tauri/Cargo.toml')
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
      expect(commands).not.toContain('pnpm exec vp fmt conduit/src-tauri/tauri.conf.json')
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
