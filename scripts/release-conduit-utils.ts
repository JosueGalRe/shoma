export type VersionBump = 'patch' | 'minor' | 'major'

export interface CommitInfo {
  sha: string
  subject: string
  body?: string
  files: string[]
}

export interface ChangelogGroups {
  added: CommitInfo[]
  fixed: CommitInfo[]
  changed: CommitInfo[]
  maintenance: CommitInfo[]
  other: CommitInfo[]
}

export interface FileUpdate {
  path: string
  update: (content: string) => string
}

interface Semver {
  major: number
  minor: number
  patch: number
}

/** The packages Conduit updates with. The DMG is only for installing by hand. */
export interface UpdaterPackages {
  readonly macos: string
  readonly windows: string
}

export interface ExpectedRelease {
  readonly tag: string
  readonly version: string
  readonly packages: UpdaterPackages
  /** What each package's `.sig` says */
  readonly signatures: UpdaterPackages
}

export const releaseRepo = 'JosueGalRe/shoma'

/** The last Conduit with a webview: every one after it is native. To confirm before the first of them is made. */
export const lastClassicVersion = '0.3.0'

/**
 * The jobs that published a version, as GitHub names them. Up to the last classic one, each platform had its own, with its
 * matrix values. Now it's only `publish`, which needs all the others.
 */
export function releaseJobsOf(version: string): string[] {
  return isNativeVersion(version)
    ? ['publish']
    : [
        'release (macos-latest, --target aarch64-apple-darwin)',
        'release (windows-latest, --target x86_64-pc-windows-msvc --bundles nsis)',
      ]
}

/** The first line of what each native version says of itself: older clients offer it whatever their macOS is */
export const macosNotice = `- macOS 14 or later is required. If you use macOS 13 or earlier, stay on Conduit ${lastClassicVersion}.`

/** Each client takes the name with its kind of package first, and the other one without it: both must be the same */
const updaterPlatforms = [
  { name: 'darwin-aarch64', system: 'macos' },
  { name: 'darwin-aarch64-app', system: 'macos' },
  { name: 'windows-x86_64', system: 'windows' },
  { name: 'windows-x86_64-nsis', system: 'windows' },
] as const

/** As the producer writes it: `2026-11-17T17:39:01.880Z` */
const utcDatePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/

const semverPartPattern = String.raw`(0|[1-9]\d*)`
const conduitTagPattern = new RegExp(String.raw`^conduit-v${semverPartPattern}\.${semverPartPattern}\.${semverPartPattern}$`)
const semverPattern = new RegExp(String.raw`^${semverPartPattern}\.${semverPartPattern}\.${semverPartPattern}$`)
const releaseCommitPattern = /^chore\(conduit\): release v\d+\.\d+\.\d+$/

export class EmptyChangelogError extends Error {
  constructor() {
    super('No Conduit-related commits found for changelog')
    this.name = 'EmptyChangelogError'
  }
}

export function parseConduitTag(tag: string): { version: string } | null {
  const match = conduitTagPattern.exec(tag)

  if (match === null) {
    return null
  }

  return { version: `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}` }
}

export function findLatestValidTag(tags: string[]): string | null {
  const validTags = tags
    .map((tag) => {
      return { parsed: parseConduitTag(tag), tag }
    })
    .filter((entry): entry is { parsed: { version: string }; tag: string } => {
      return entry.parsed !== null
    })
    .toSorted((left, right) => {
      return compareSemver(parseSemver(left.parsed.version), parseSemver(right.parsed.version))
    })

  return validTags.at(-1)?.tag ?? null
}

export function bumpVersion(version: string, bump: VersionBump): string {
  const parsed = parseSemver(version)

  if (bump === 'major') {
    return `${parsed.major + 1}.0.0`
  }

  if (bump === 'minor') {
    return `${parsed.major}.${parsed.minor + 1}.0`
  }

  return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`
}

export function filterConduitCommits(commits: CommitInfo[], sinceTag: string): CommitInfo[] {
  void sinceTag

  return commits.filter((commit) => {
    if (releaseCommitPattern.test(commit.subject)) {
      return false
    }

    return isConduitRelatedCommit(commit)
  })
}

export function groupChangelogCommits(commits: CommitInfo[]): ChangelogGroups {
  const groups = emptyGroups()

  for (const commit of commits) {
    const type = parseConventionalCommitType(commit.subject)

    if (type === 'feat') {
      groups.added.push(commit)
    } else if (type === 'fix') {
      groups.fixed.push(commit)
    } else if (type === 'perf' || type === 'refactor') {
      groups.changed.push(commit)
    } else if (type === 'docs' || type === 'test' || type === 'build' || type === 'ci' || type === 'chore') {
      groups.maintenance.push(commit)
    } else {
      groups.other.push(commit)
    }
  }

  return groups
}

export function generateChangelogEntry(version: string, date: string, groups: ChangelogGroups): string {
  if (isChangelogEmpty(groups)) {
    throw new EmptyChangelogError()
  }

  const sections = [
    isNativeVersion(version) ? macosNotice : '',
    formatChangelogSection('Added', groups.added),
    formatChangelogSection('Fixed', groups.fixed),
    formatChangelogSection('Changed', groups.changed),
    formatChangelogSection('Maintenance', groups.maintenance),
    formatChangelogSection('Other', groups.other),
  ].filter((section) => {
    return section.length > 0
  })

  return [`## [${version}] — ${date}`, ...sections].join('\n\n')
}

export function insertChangelogEntry(changelog: string, entry: string): string {
  const unreleasedHeading = '## [Unreleased]'
  const index = changelog.indexOf(unreleasedHeading)

  if (index === -1) {
    throw new Error('Could not find ## [Unreleased] heading in conduit/CHANGELOG.md')
  }

  const insertionPoint = index + unreleasedHeading.length
  const before = changelog.slice(0, insertionPoint)
  const rest = changelog.slice(insertionPoint)
  const nextRelease = rest.indexOf('\n## [')
  const end = nextRelease === -1 ? rest.length : nextRelease
  // What's under Unreleased becomes part of the entry, which may already start with the notice, after its heading
  const [, firstLine = ''] = entry.split('\n').filter(Boolean)
  const unreleased = rest
    .slice(0, end)
    .split('\n')
    .filter((line) => {
      return !isNotice(line) || !isNotice(firstLine)
    })
    .join('\n')
  const after = `${unreleased}${rest.slice(end)}`.replace(/^\n+/, '\n')

  return `${before}\n\n${entry}\n${after}`
}

export function planVersionFileUpdates(nextVersion: string): FileUpdate[] {
  return [
    {
      path: 'conduit/package.json',
      update: replaceFirstVersionJson(nextVersion),
    },
    {
      path: 'conduit/src-tauri/Cargo.toml',
      update: replaceCargoPackageVersion(nextVersion),
    },
    {
      path: 'conduit/src-tauri/tauri.conf.json',
      update: replaceFirstVersionJson(nextVersion),
    },
  ]
}

/** The names GitHub gives the assets: a dot where Tauri's have a space, and no version in the macOS package's */
export function publishedNames(version: string): UpdaterPackages & { readonly dmg: string } {
  return {
    dmg: `Shoma.Conduit_${version}_aarch64.dmg`,
    macos: 'Shoma.Conduit_aarch64.app.tar.gz',
    windows: `Shoma.Conduit_${version}_x64-setup.exe`,
  }
}

export function findUpdaterPackages(assetNames: string[], version: string): { errors: string[]; packages: UpdaterPackages } {
  const { dmg, ...packages } = publishedNames(version)
  const installables = [packages.macos, packages.windows, dmg]
  const errors: string[] = []

  for (const name of [...installables, `${packages.macos}.sig`, `${packages.windows}.sig`, 'latest.json']) {
    if (!assetNames.includes(name)) {
      errors.push(`${name} is missing`)
    }
  }

  for (const name of assetNames) {
    if (/\.(?:app\.tar\.gz|dmg|exe)$/i.test(name) && !installables.includes(name)) {
      errors.push(`${name} is not one of Conduit ${version}`)
    }
  }

  return { errors, packages }
}

/** Only the native versions need the notice. The rest of the notes doesn't matter, nor how its lines end. */
export function findNoticeErrors(notes: unknown, version: string, what: string): string[] {
  if (!isNativeVersion(version)) {
    return []
  }

  const lines = typeof notes === 'string' ? notes.split('\n') : []

  return lines.findLastIndex(isNotice) === 0 ? [] : [`${what} must have this as its first line, and only there: ${macosNotice}`]
}

/** What the release and `latest.json` say of a version: its entry in the changelog, without the heading or empty lines */
export function releaseNotes(changelog: string, version: string): string {
  const [, section = ''] = changelog.split(`## [${version}]`)
  const [notes = ''] = section.split('\n## [')

  return notes.split('\n').slice(1).filter(Boolean).join('\n')
}

/** Where the clients get a package. The names have nothing to encode. */
export function assetUrl(tag: string, name: string): string {
  return `https://github.com/${releaseRepo}/releases/download/${tag}/${encodeURIComponent(name)}`
}

/** Only the workflow that publishes makes it, never this computer */
export function createLatestJson({ packages, signatures, tag, version }: ExpectedRelease, notes: string, date: Date): object {
  return {
    notes,
    platforms: Object.fromEntries(
      updaterPlatforms.map(({ name, system }) => {
        return [name, { signature: signatures[system], url: assetUrl(tag, packages[system]) }]
      }),
    ),
    pub_date: date.toISOString(),
    version,
  }
}

export function validateLatestJson(json: unknown, expected: ExpectedRelease): { ok: boolean; errors: string[] } {
  const errors: string[] = []

  if (!isRecord(json)) {
    return { errors: ['latest.json must be an object'], ok: false }
  }

  // The clients read either name, and refuse a manifest with both
  if (json.version !== undefined && json.name !== undefined) {
    errors.push('version and its alias name must not come together')
  } else if ((json.version ?? json.name) !== expected.version) {
    errors.push(`version must be ${expected.version}`)
  }

  // The clients do without them, but one of another type makes them refuse the whole manifest
  if (!isAbsent(json.notes) && typeof json.notes !== 'string') {
    errors.push('notes must be a string')
  } else {
    errors.push(...findNoticeErrors(json.notes, expected.version, 'notes'))
  }

  if (!isAbsent(json.pub_date) && !isUtcDate(json.pub_date)) {
    errors.push('pub_date must be a real date like 2026-11-17T17:39:01.880Z')
  }

  // Tauri's updater reads them even with platforms
  for (const field of ['url', 'signature']) {
    if (Object.hasOwn(json, field)) {
      errors.push(`${field} must only be in each platform`)
    }
  }

  if (!isRecord(json.platforms)) {
    errors.push('platforms must be an object')

    return { errors, ok: false }
  }

  const published: string[] = updaterPlatforms.map(({ name }) => {
    return name
  })

  for (const platform of Object.keys(json.platforms)) {
    if (!published.includes(platform)) {
      errors.push(`platforms.${platform} is not one Conduit is published for`)
    }
  }

  for (const { name, system } of updaterPlatforms) {
    const url = assetUrl(expected.tag, expected.packages[system])

    for (const error of validatePlatform(json.platforms[name], url, expected.signatures[system])) {
      errors.push(`platforms.${name}${error}`)
    }
  }

  return { errors, ok: errors.length === 0 }
}

function emptyGroups(): ChangelogGroups {
  return {
    added: [],
    changed: [],
    fixed: [],
    maintenance: [],
    other: [],
  }
}

/** The line may still have half of a Windows line end */
function isNotice(line: string): boolean {
  return line.replace(/\r$/, '') === macosNotice
}

export function isNativeVersion(version: string): boolean {
  return isNewerVersion(version, lastClassicVersion)
}

export function isNewerVersion(version: string, than: string): boolean {
  return compareSemver(parseSemver(version), parseSemver(than)) > 0
}

function parseSemver(version: string): Semver {
  const match = semverPattern.exec(version)

  if (match === null) {
    throw new Error(`Invalid semver version: ${version}`)
  }

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  }
}

function compareSemver(left: Semver, right: Semver): number {
  if (left.major !== right.major) {
    return left.major - right.major
  }

  if (left.minor !== right.minor) {
    return left.minor - right.minor
  }

  return left.patch - right.patch
}

function isConduitRelatedCommit(commit: CommitInfo): boolean {
  const lowerMessage = `${commit.subject}\n${commit.body ?? ''}`.toLowerCase()
  const touchesConduit = commit.files.some((file) => {
    return file.startsWith('conduit/')
  })
  const touchesProtocol = commit.files.some((file) => {
    return file.startsWith('packages/protocol-contract/')
  })

  return commit.files.some((file) => {
    if (file.startsWith('conduit/')) {
      return true
    }

    if (file === '.github/workflows/conduit.yml') {
      return true
    }

    if (file.startsWith('scripts/release-conduit.')) {
      return true
    }

    if (file.startsWith('.agents/skills/conduit-release/')) {
      return true
    }

    if (file === 'AGENTS.md') {
      return touchesConduit || lowerMessage.includes('conduit-release')
    }

    if (touchesProtocol && file.startsWith('packages/protocol-contract/')) {
      return touchesConduit || lowerMessage.includes('conduit')
    }

    return false
  })
}

function parseConventionalCommitType(subject: string): string | null {
  const match = /^(\w+)(?:\([^)]*\))?!?:/.exec(subject)

  return match?.[1] ?? null
}

function isChangelogEmpty(groups: ChangelogGroups): boolean {
  return (
    groups.added.length === 0 &&
    groups.fixed.length === 0 &&
    groups.changed.length === 0 &&
    groups.maintenance.length === 0 &&
    groups.other.length === 0
  )
}

function formatChangelogSection(heading: string, commits: CommitInfo[]): string {
  if (commits.length === 0) {
    return ''
  }

  const bullets = commits.map((commit) => {
    return `- ${commit.subject} (${commit.sha.slice(0, 7)})`
  })

  return [`### ${heading}`, ...bullets].join('\n')
}

function replaceFirstVersionJson(nextVersion: string): (content: string) => string {
  return (content: string): string => {
    const updated = content.replace(/"version":\s*"[^"]+"/, `"version": "${nextVersion}"`)

    if (updated === content) {
      throw new Error('Could not find JSON version field')
    }

    return updated
  }
}

function replaceCargoPackageVersion(nextVersion: string): (content: string) => string {
  return (content: string): string => {
    const updated = content.replace(/^(version\s*=\s*)"[^"]+"/m, `$1"${nextVersion}"`)

    if (updated === content) {
      throw new Error('Could not find Cargo package version field')
    }

    return updated
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** The clients take `null` for one that isn't there */
function isAbsent(value: unknown): boolean {
  return value === undefined || value === null
}

function isUtcDate(value: unknown): boolean {
  if (typeof value !== 'string' || !utcDatePattern.test(value)) {
    return false
  }

  const date = new Date(value)

  // `Date` turns February 30 into March 2, and 24:00 into the next day
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 19) === value.slice(0, 19)
}

function validatePlatform(platform: unknown, url: string, signature: string): string[] {
  if (!isRecord(platform)) {
    return [' is required']
  }

  const errors: string[] = []

  // Parsed as the clients do, which take a space and `%20` for the same
  if (typeof platform.url !== 'string' || !URL.canParse(platform.url) || new URL(platform.url).href !== url) {
    errors.push(`.url must be ${url}`)
  }

  if (typeof platform.signature !== 'string' || platform.signature.length === 0) {
    errors.push('.signature is required')
  } else if (platform.signature !== signature) {
    errors.push(".signature must be the one in its package's .sig")
  }

  return errors
}
