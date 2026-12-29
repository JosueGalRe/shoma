#!/usr/bin/env bun
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  EmptyChangelogError,
  bumpVersion,
  filterConduitCommits,
  findLatestValidTag,
  findNoticeErrors,
  findUpdaterPackages,
  generateChangelogEntry,
  groupChangelogCommits,
  insertChangelogEntry,
  parseConduitTag,
  planVersionFileUpdates,
  releaseJobsOf,
  releaseRepo,
  validateLatestJson,
  type CommitInfo,
  type VersionBump,
} from './release-conduit-utils.ts'

interface CommandResult {
  exitCode: number
  stderr: string
  stdout: string
}

interface RunOptions {
  cwd?: string
  readonly env?: Record<string, string | undefined>
}

export interface ReleaseCliDeps {
  env: Record<string, string | undefined>
  exists: (path: string) => boolean
  readonly platform: NodeJS.Platform
  readText: (path: string) => string
  run: (command: string, args: string[], options?: RunOptions) => CommandResult
  today: () => string
  writeText: (path: string, content: string) => void
}

interface ParsedArgs {
  bump: VersionBump
  dryRun: boolean
}

interface GitHubRunSummary {
  conclusion: string | null
  createdAt: string
  databaseId: number
  displayTitle: string
  event: string
  headBranch: string | null
  headSha: string
  status: string
}

interface GitHubJobSummary {
  conclusion: string | null
  name: string
  status: string
}

interface GitHubReleaseAsset {
  name: string
}

interface GitHubReleaseSummary {
  assets: GitHubReleaseAsset[]
  body: unknown
  isDraft: boolean
  isPrerelease: boolean
  tagName: string
  url: string
}

interface ReleasePlan {
  changelogEntry: string
  latestTag: string
  nextTag: string
  nextVersion: string
  plannedFileChanges: string[]
  signingKeyPresent: boolean
}

class CliError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CliError'
  }
}

class ReleaseCommandError extends Error {
  readonly commandLabel: string
  readonly exitCode: number
  readonly stderr: string
  readonly stdout: string

  constructor(commandLabel: string, result: CommandResult) {
    super(`${commandLabel} failed with exit code ${result.exitCode}`)
    this.name = 'ReleaseCommandError'
    this.commandLabel = commandLabel
    this.exitCode = result.exitCode
    this.stderr = result.stderr
    this.stdout = result.stdout
  }
}

const usage = [
  'Usage: ./scripts/release-conduit.sh --bump patch|minor|major [--dry-run]',
  '',
  'Options:',
  '  --bump patch|minor|major  Calculate the next version from the latest conduit-v* tag',
  '  --dry-run                 Print the release plan without editing files, committing, tagging, pushing, or creating releases',
  '  --help                    Show this help',
].join('\n')

const localChecks = [
  'cargo check in conduit/src-tauri',
  'cargo test in conduit/src-tauri with an isolated home (on macOS, skip the two tests that run osascript)',
]

const releaseRepoUrlPattern = new RegExp(
  String.raw`^(?:git@github\.com:|ssh://git@github\.com/|https://github\.com/)${releaseRepo}(?:\.git)?$`,
  'i',
)

const releaseJobPollDelayMs = 10_000

/** Two hours and a half: the packages and what publishes them have an hour each, one after the other */
const releaseJobPollMaxAttempts = 900

const tagCondition = "github.event_name == 'push' && startsWith(github.ref, 'refs/tags/conduit-v')"

/** One publication at a time, whatever its version is, and none is canceled */
const publishConcurrency = { 'cancel-in-progress': false, group: 'conduit-publish', queue: 'max' }

/** The matrix of `conduit-packages.yml`, as JSON, with its keys in this order */
const releaseBuilds = [
  '{"platform":"macos-latest","system":"macos","target":"aarch64-apple-darwin","executable":"conduit"}',
  '{"platform":"windows-latest","system":"windows","target":"x86_64-pc-windows-msvc","executable":"conduit.exe"}',
]

const releaseSteps = (version: string): string[] => [
  `Update conduit/src-tauri/Cargo.toml to ${version}`,
  `Insert generated changelog entry in conduit/CHANGELOG.md`,
  'Run pnpm exec vp fmt conduit/CHANGELOG.md',
  'Run cargo update -w in conduit/src-tauri',
  ...localChecks.map((check) => `Run ${check}`),
  `Commit chore(conduit): release v${version}`,
  `Create annotated tag conduit-v${version}`,
  'Push origin main',
  `Push origin conduit-v${version}`,
]

const defaultDeps: ReleaseCliDeps = {
  env: process.env,
  exists: existsSync,
  platform: process.platform,
  readText: (path) => readFileSync(path, 'utf8'),
  run: (command, args, options) => {
    const result = spawnSync(command, args, { ...options, encoding: 'utf8' })

    return {
      exitCode: result.status ?? 1,
      stderr: result.stderr,
      stdout: result.stdout,
    }
  },
  today: () => new Date().toISOString().slice(0, 10),
  writeText: (path, content) => {
    writeFileSync(path, content)
  },
}

export const parseReleaseArgs = (args: string[]): ParsedArgs | 'help' => {
  let bump: VersionBump | null = null
  let dryRun = false

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]

    if (arg === '--help' || arg === '-h') {
      return 'help'
    }

    if (arg === '--dry-run') {
      dryRun = true
      continue
    }

    if (arg === '--bump') {
      const value = args[index + 1]

      if (value !== 'patch' && value !== 'minor' && value !== 'major') {
        throw new CliError('Expected --bump patch|minor|major')
      }

      bump = value
      index += 1
      continue
    }

    if (arg.startsWith('--bump=')) {
      const value = arg.slice('--bump='.length)

      if (value !== 'patch' && value !== 'minor' && value !== 'major') {
        throw new CliError('Expected --bump patch|minor|major')
      }

      bump = value
      continue
    }

    if (arg.startsWith('-')) {
      throw new CliError(`Unknown option: ${arg}`)
    }

    throw new CliError(`Explicit version arguments are unsupported; use --bump patch|minor|major instead of ${arg}`)
  }

  if (bump === null) {
    throw new CliError('Missing required --bump patch|minor|major')
  }

  return { bump, dryRun }
}

export const runReleaseCli = (args: string[], deps: ReleaseCliDeps = defaultDeps): number => {
  try {
    const parsed = parseReleaseArgs(args)

    if (parsed === 'help') {
      console.log(usage)
      return 0
    }

    const plan = createReleasePlan(parsed.bump, deps)

    if (parsed.dryRun) {
      printDryRun(plan)
    } else {
      executeRelease(plan, deps)
    }

    return 0
  } catch (error: unknown) {
    if (error instanceof ReleaseCommandError) {
      printReleaseCommandFailure(error, deps)
      return 1
    }

    const message = error instanceof Error ? error.message : String(error)
    console.error(`Error: ${message}`)
    return 1
  }
}

const createReleasePlan = (bump: VersionBump, deps: ReleaseCliDeps): ReleasePlan => {
  ensureOriginRemote(deps)
  runRequired(deps, 'git', ['fetch', '--tags', 'origin'], 'git fetch --tags origin')
  ensureCurrentBranchMain(deps)
  ensureMainUpToDate(deps)
  ensureCleanWorktree(deps)

  if (deps.run('gh', ['auth', 'status']).exitCode !== 0) {
    throw new CliError('gh auth status failed')
  }

  const latestTag = findLatestValidTag(listLocalTags(deps))

  if (latestTag === null) {
    throw new CliError('No conduit-v* tags found; initial release path is not implemented.')
  }

  const latestVersion = parseConduitTag(latestTag)?.version

  if (latestVersion === undefined) {
    throw new CliError(`Latest tag ${latestTag} is not a valid conduit release tag`)
  }

  const nextVersion = bumpVersion(latestVersion, bump)
  const nextTag = `conduit-v${nextVersion}`

  ensureTargetTagAbsent(deps, nextTag)
  ensureWorkflow(deps)

  const commits = readCommitsSince(deps, latestTag)
  const groups = groupChangelogCommits(filterConduitCommits(commits, latestTag))
  const changelogEntry = generateChangelogEntry(nextVersion, deps.today(), groups)

  return {
    changelogEntry,
    latestTag,
    nextTag,
    nextVersion,
    plannedFileChanges: planVersionFileUpdates(nextVersion).map((update) => update.path),
    signingKeyPresent: typeof deps.env.TAURI_SIGNING_PRIVATE_KEY === 'string' && deps.env.TAURI_SIGNING_PRIVATE_KEY.length > 0,
  }
}

const executeRelease = (plan: ReleasePlan, deps: ReleaseCliDeps): void => {
  applyVersionFileUpdates(plan.nextVersion, deps)
  deps.writeText('conduit/CHANGELOG.md', insertChangelogEntry(deps.readText('conduit/CHANGELOG.md'), plan.changelogEntry))

  runReleaseCommand(deps, 'pnpm', ['exec', 'vp', 'fmt', 'conduit/CHANGELOG.md'], 'pnpm exec vp fmt conduit/CHANGELOG.md')
  runReleaseCommand(deps, 'cargo', ['update', '-w'], 'cargo update -w', { cwd: 'conduit/src-tauri' })

  runReleaseCommand(deps, 'cargo', ['check'], 'cargo check', { cwd: 'conduit/src-tauri' })
  runCargoTests(deps)

  runReleaseCommand(
    deps,
    'git',
    [
      'add',
      'conduit/src-tauri/Cargo.toml',
      'conduit/CHANGELOG.md',
      'conduit/src-tauri/Cargo.lock',
    ],
    'git add release files',
  )
  runReleaseCommand(deps, 'git', ['commit', '-m', `chore(conduit): release v${plan.nextVersion}`], `git commit -m "chore(conduit): release v${plan.nextVersion}"`)
  runReleaseCommand(deps, 'git', ['tag', '-a', plan.nextTag, '-m', `Conduit v${plan.nextVersion}`], `git tag -a ${plan.nextTag} -m "Conduit v${plan.nextVersion}"`)
  runReleaseCommand(deps, 'git', ['push', 'origin', 'main'], 'git push origin main')
  runReleaseCommand(deps, 'git', ['push', 'origin', plan.nextTag], `git push origin ${plan.nextTag}`)
  verifyRelease(plan.nextTag, deps)
}

export const verifyRelease = (tag: string, deps: ReleaseCliDeps): void => {
  const version = parseConduitTag(tag)?.version

  if (version === undefined) {
    throw new CliError(`Release tag ${tag} is not a valid conduit release tag`)
  }

  const run = findReleaseRun(tag, deps)

  waitForReleaseJobs(run.databaseId, releaseJobsOf(version), deps)
  verifyReleaseAssets(tag, version, deps)
}

const findReleaseRun = (tag: string, deps: ReleaseCliDeps): GitHubRunSummary => {
  const sha = runRequired(
    deps,
    'git',
    ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`],
    `git rev-parse --verify refs/tags/${tag}^{commit}`,
  ).stdout.trim()

  for (let attempt = 1; attempt <= 12; attempt += 1) {
    const result = runRequired(
      deps,
      'gh',
      [
        'run',
        'list',
        '--repo',
        releaseRepo,
        '--workflow',
        'conduit.yml',
        '--event',
        'push',
        '--branch',
        tag,
        '--commit',
        sha,
        '--json',
        'databaseId,headBranch,headSha,event,status,conclusion,displayTitle,createdAt',
      ],
      'gh run list --workflow conduit.yml',
    )
    const runs = parseGitHubRunSummaries(result.stdout)
    const matching = runs.filter((entry) => {
      return entry.event === 'push' && entry.headBranch === tag && entry.headSha === sha
    })

    if (matching.length > 1) {
      throw new CliError(`More than one conduit.yml run for ${tag}: ${matching.map((entry) => entry.databaseId).join(', ')}`)
    }

    const run = matching.at(0)

    if (run !== undefined) {
      console.log(`Found GitHub Actions run ${run.databaseId} for ${tag}`)
      return run
    }

    if (attempt < 12) {
      console.log(`Waiting for GitHub Actions run to appear... (${attempt}/12)`)
      sleep(releaseJobPollDelayMs)
    }
  }

  throw new CliError(`Could not find tag-triggered conduit.yml run for ${tag} at ${sha}`)
}

const waitForReleaseJobs = (runId: number, releaseJobs: string[], deps: ReleaseCliDeps): void => {
  for (let attempt = 1; attempt <= releaseJobPollMaxAttempts; attempt += 1) {
    const { jobs, status } = readReleaseJobs(runId, deps)
    const requiredJobs = selectRequiredReleaseJobs(jobs, releaseJobs)
    const failedJobs = requiredJobs.filter((job) => {
      return job.conclusion !== null && job.conclusion !== 'success'
    })

    if (failedJobs.length > 0) {
      const names = failedJobs.map((job) => {
        return job.name
      })

      throw new CliError(
        `GitHub Actions release run ${runId} failed: ${names.join(', ')}\nhttps://github.com/${releaseRepo}/actions/runs/${runId}`,
      )
    }

    const unfinished = releaseJobs.filter((name) => {
      return !requiredJobs.some((job) => {
        return job.name === name && job.status === 'completed' && job.conclusion === 'success'
      })
    })

    if (unfinished.length === 0) {
      console.log(`GitHub Actions release jobs passed for run ${runId}`)
      return
    }

    // The run is read before its jobs, so no more are coming
    if (status === 'completed') {
      throw new CliError(`GitHub Actions release run ${runId} ended without: ${unfinished.join(', ')}`)
    }

    if (attempt < releaseJobPollMaxAttempts) {
      sleep(releaseJobPollDelayMs)
    }
  }

  throw new CliError(`Timed out waiting for GitHub Actions release jobs to complete`)
}

const sleep = (milliseconds: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

const readReleaseJobs = (runId: number, deps: ReleaseCliDeps): { jobs: GitHubJobSummary[]; status: string } => {
  const result = runRequired(
    deps,
    'gh',
    ['run', 'view', String(runId), '--repo', releaseRepo, '--json', 'jobs,status'],
    `gh run view ${runId} --json jobs,status`,
  )
  const parsed: unknown = JSON.parse(result.stdout)

  if (!isRecord(parsed) || !Array.isArray(parsed.jobs)) {
    throw new CliError(`gh run view ${runId} returned malformed jobs JSON`)
  }

  return { jobs: parsed.jobs.map(parseGitHubJobSummary), status: readString(parsed, 'status') }
}

/** Those there are so far: GitHub may take a while to list them all */
const selectRequiredReleaseJobs = (jobs: GitHubJobSummary[], releaseJobs: string[]): GitHubJobSummary[] => {
  return releaseJobs.flatMap((name) => {
    const matching = jobs.filter((job) => {
      return job.name === name
    })

    if (matching.length > 1) {
      throw new CliError(`GitHub Actions run must have exactly one job called "${name}"; found ${matching.length}`)
    }

    return matching
  })
}

const verifyReleaseAssets = (tag: string, version: string, deps: ReleaseCliDeps): void => {
  const result = runRequired(
    deps,
    'gh',
    ['release', 'view', tag, '--repo', releaseRepo, '--json', 'tagName,isDraft,isPrerelease,assets,url,body'],
    `gh release view ${tag}` ,
  )
  const release = parseGitHubReleaseSummary(JSON.parse(result.stdout))

  if (release.tagName !== tag) {
    throw new CliError(`GitHub release tagName must be ${tag}`)
  }

  if (release.isDraft) {
    throw new CliError(`GitHub release ${tag} must not be a draft`)
  }

  if (release.isPrerelease) {
    throw new CliError(`GitHub release ${tag} must not be a prerelease`)
  }

  const noticeErrors = findNoticeErrors(release.body, version, 'its notes')

  if (noticeErrors.length > 0) {
    throw new CliError(`GitHub release ${tag}: ${noticeErrors.join('; ')}`)
  }

  const { errors, packages } = findUpdaterPackages(
    release.assets.map((asset) => {
      return asset.name
    }),
    version,
  )

  if (errors.length > 0) {
    throw new CliError(`GitHub release ${tag} doesn't have the required assets: ${errors.join('; ')}`)
  }

  // To its output, so that no file is left in the way of the next time
  const download = (name: string): string => {
    return runReleaseCommand(
      deps,
      'gh',
      ['release', 'download', tag, '--repo', releaseRepo, '--pattern', name, '--output', '-'],
      `gh release download ${tag} --pattern ${name}`,
    ).stdout
  }

  const latestJson: unknown = JSON.parse(download('latest.json'))
  const signatures = {
    macos: download(`${packages.macos}.sig`).trim(),
    windows: download(`${packages.windows}.sig`).trim(),
  }
  const validation = validateLatestJson(latestJson, { packages, signatures, tag, version })

  if (!validation.ok) {
    throw new CliError(`latest.json validation failed: ${validation.errors.join('; ')}`)
  }

  console.log(`Verified GitHub release assets and latest.json for ${tag}: ${release.url}`)
}

const parseGitHubRunSummaries = (value: string): GitHubRunSummary[] => {
  const parsed: unknown = JSON.parse(value)

  if (!Array.isArray(parsed)) {
    throw new CliError('gh run list returned malformed JSON')
  }

  return parsed.map(parseGitHubRunSummary)
}

const parseGitHubRunSummary = (value: unknown): GitHubRunSummary => {
  if (!isRecord(value)) {
    throw new CliError('gh run list entry must be an object')
  }

  return {
    conclusion: readNullableString(value, 'conclusion'),
    createdAt: readString(value, 'createdAt'),
    databaseId: readNumber(value, 'databaseId'),
    displayTitle: readString(value, 'displayTitle'),
    event: readString(value, 'event'),
    headBranch: readNullableString(value, 'headBranch'),
    headSha: readString(value, 'headSha'),
    status: readString(value, 'status'),
  }
}

const parseGitHubJobSummary = (value: unknown): GitHubJobSummary => {
  if (!isRecord(value)) {
    throw new CliError('gh run view job entry must be an object')
  }

  return {
    conclusion: readNullableString(value, 'conclusion'),
    name: readString(value, 'name'),
    status: readString(value, 'status'),
  }
}

const parseGitHubReleaseSummary = (value: unknown): GitHubReleaseSummary => {
  if (!isRecord(value) || !Array.isArray(value.assets)) {
    throw new CliError('gh release view returned malformed JSON')
  }

  return {
    assets: value.assets.map(parseGitHubReleaseAsset),
    body: value.body,
    isDraft: readBoolean(value, 'isDraft'),
    isPrerelease: readBoolean(value, 'isPrerelease'),
    tagName: readString(value, 'tagName'),
    url: readString(value, 'url'),
  }
}

const parseGitHubReleaseAsset = (value: unknown): GitHubReleaseAsset => {
  if (!isRecord(value)) {
    throw new CliError('gh release asset entry must be an object')
  }

  return { name: readString(value, 'name') }
}

const readString = (record: Record<string, unknown>, key: string): string => {
  const value = record[key]

  if (typeof value !== 'string') {
    throw new CliError(`${key} must be a string`)
  }

  return value
}

const readNullableString = (record: Record<string, unknown>, key: string): string | null => {
  const value = record[key]

  if (value === null || value === '') {
    return null
  }

  if (typeof value !== 'string') {
    throw new CliError(`${key} must be a string or null`)
  }

  return value
}

const readNumber = (record: Record<string, unknown>, key: string): number => {
  const value = record[key]

  if (typeof value !== 'number') {
    throw new CliError(`${key} must be a number`)
  }

  return value
}

const readBoolean = (record: Record<string, unknown>, key: string): boolean => {
  const value = record[key]

  if (typeof value !== 'boolean') {
    throw new CliError(`${key} must be a boolean`)
  }

  return value
}

const applyVersionFileUpdates = (version: string, deps: ReleaseCliDeps): void => {
  for (const update of planVersionFileUpdates(version)) {
    deps.writeText(update.path, update.update(deps.readText(update.path)))
  }
}

const runCargoTests = (deps: ReleaseCliDeps): void => {
  const args = ['test']
  const { env } = deps

  if (deps.platform === 'darwin') {
    // As in conduit.yml, leave the two osascript tests to a guest.
    args.push(
      '--',
      '--skip',
      'an_app_that_changes_while_the_user_is_asked_stays',
      '--skip',
      'the_administrators_command_does_the_same',
    )
  }

  using profile = mkdtempDisposableSync(join(tmpdir(), 'conduit-tests-'))

  runReleaseCommand(deps, 'cargo', args, 'cargo test', {
    cwd: 'conduit/src-tauri',
    env: {
      CARGO_HOME: env.CARGO_HOME ?? join(homedir(), '.cargo'),
      CARGO_NET_OFFLINE: env.CARGO_NET_OFFLINE,
      HOME: profile.path,
      PATH: env.PATH,
      RUSTUP_AUTO_INSTALL: env.RUSTUP_AUTO_INSTALL,
      RUSTUP_HOME: env.RUSTUP_HOME ?? join(homedir(), '.rustup'),
      SystemRoot: env.SystemRoot,
      TEMP: env.TEMP,
      TMP: env.TMP,
      TMPDIR: env.TMPDIR,
      USERPROFILE: profile.path,
    },
  })
}

const runReleaseCommand = (
  deps: ReleaseCliDeps,
  command: string,
  args: string[],
  label: string,
  options?: RunOptions,
): CommandResult => {
  const result = deps.run(command, args, options)

  if (result.exitCode !== 0) {
    throw new ReleaseCommandError(label, result)
  }

  return result
}

const printReleaseCommandFailure = (error: ReleaseCommandError, deps: ReleaseCliDeps): void => {
  console.error(`Error: ${error.commandLabel} failed with exit code ${error.exitCode}`)
  console.error(`stdout excerpt:\n${formatExcerpt(error.stdout)}`)
  console.error(`stderr excerpt:\n${formatExcerpt(error.stderr)}`)

  const status = deps.run('git', ['status', '--short'])
  const statusOutput = [status.stdout.trim(), status.stderr.trim()].filter((line) => line.length > 0).join('\n')
  console.error(`git status --short:\n${statusOutput.length > 0 ? statusOutput : '(clean)'}`)
}

const formatExcerpt = (output: string): string => {
  const trimmed = output.trim()

  if (trimmed.length === 0) {
    return '(empty)'
  }

  return trimmed.slice(0, 4000)
}

const runRequired = (deps: ReleaseCliDeps, command: string, args: string[], label: string, options?: RunOptions): CommandResult => {
  const result = deps.run(command, args, options)

  if (result.exitCode !== 0) {
    const details = [
      `command: ${label}`,
      `exit code: ${result.exitCode}`,
      result.stderr.trim().length > 0 ? `stderr:\n${result.stderr.trim()}` : '',
      result.stdout.trim().length > 0 ? `stdout:\n${result.stdout.trim()}` : '',
    ].filter((line) => line.length > 0).join('\n')

    throw new CliError(details)
  }

  return result
}

const ensureCurrentBranchMain = (deps: ReleaseCliDeps): void => {
  const branch = runRequired(deps, 'git', ['branch', '--show-current'], 'git branch --show-current').stdout.trim()

  if (branch !== 'main') {
    throw new CliError(`Current branch must be main; found ${branch || '(detached HEAD)'}`)
  }
}

/** Where git would really fetch from and push to, with its `pushurl` and `insteadOf`. Doesn't show them: they may have a token. */
const ensureOriginRemote = (deps: ReleaseCliDeps): void => {
  for (const options of [[], ['--push', '--all']]) {
    const args = ['remote', 'get-url', ...options, 'origin']
    const { stdout } = runRequired(deps, 'git', args, `git ${args.join(' ')}`)
    const urls = stdout.trim().split('\n')

    if (urls.length !== 1 || !releaseRepoUrlPattern.test(urls[0])) {
      throw new CliError(
        `origin must ${options.length > 0 ? 'push to' : 'fetch from'} github.com/${releaseRepo} and nowhere else, by SSH or by HTTPS without credentials`,
      )
    }
  }
}

const ensureMainUpToDate = (deps: ReleaseCliDeps): void => {
  const localMain = runRequired(deps, 'git', ['rev-parse', 'main'], 'git rev-parse main').stdout.trim()
  const originMain = runRequired(deps, 'git', ['rev-parse', 'origin/main'], 'git rev-parse origin/main').stdout.trim()

  if (localMain !== originMain) {
    throw new CliError(`Local main is not up to date with origin/main (${localMain} != ${originMain})`)
  }
}

const ensureCleanWorktree = (deps: ReleaseCliDeps): void => {
  const status = runRequired(deps, 'git', ['status', '--porcelain=v1'], 'git status --porcelain=v1').stdout.trim()

  if (status.length > 0) {
    throw new CliError(`Worktree must be clean before release:\n${status}`)
  }
}

const listLocalTags = (deps: ReleaseCliDeps): string[] =>
  runRequired(deps, 'git', ['tag', '--list', 'conduit-v*'], 'git tag --list conduit-v*')
    .stdout.split('\n')
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0)

const ensureTargetTagAbsent = (deps: ReleaseCliDeps, tag: string): void => {
  const localTag = deps.run('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`])

  if (localTag.exitCode === 0) {
    throw new CliError(`Target tag ${tag} already exists locally`)
  }

  const remoteTag = deps.run('git', ['ls-remote', '--exit-code', '--tags', 'origin', `refs/tags/${tag}`])

  if (remoteTag.exitCode === 0) {
    throw new CliError(`Target tag ${tag} already exists on origin`)
  }
}

const ensureWorkflow = (deps: ReleaseCliDeps): void => {
  const paths = ['.github/workflows/conduit.yml', '.github/workflows/conduit-packages.yml']
  const [workflow, build] = paths.map((path): unknown => {
    if (!deps.exists(path)) {
      throw new CliError(`${path} is required`)
    }

    return Bun.YAML.parse(deps.readText(path))
  })
  const tags = readPath(workflow, ['on', 'push', 'tags'])

  if (!Array.isArray(tags) || !tags.includes('conduit-v*')) {
    throw new CliError(`${paths[0]} must trigger on conduit-v* tags`)
  }

  const packages = readPath(workflow, ['jobs', 'packages'])
  const publish = readPath(workflow, ['jobs', 'publish'])

  // `name` or a matrix would change the name it's found by. With another condition it could go on without the packages.
  if (
    !isRecord(packages) ||
    packages.uses !== `./${paths[1]}` ||
    packages.if !== tagCondition ||
    !isRecord(publish) ||
    publish.needs !== 'packages' ||
    publish.if !== tagCondition ||
    publish.name !== undefined ||
    publish.strategy !== undefined
  ) {
    throw new CliError(`Conduit's \`publish\` must run once, on its tags, after the \`packages\` of ${paths[1]}`)
  }

  if (!Bun.deepEquals(publish.concurrency, publishConcurrency, true)) {
    throw new CliError("Conduit's `publish` must wait for any other one, of any tag, without canceling it")
  }

  const making = readPath(build, ['jobs', 'packages'])
  const matrix = readPath(making, ['strategy', 'matrix'])
  const include = readPath(matrix, ['include'])

  // As JSON, a list or a text with both isn't taken for one of them
  if (
    readPath(making, ['runs-on']) !== `\${{ matrix.platform }}` ||
    !isRecord(matrix) ||
    Object.keys(matrix).length !== 1 ||
    !Array.isArray(include) ||
    include.length !== releaseBuilds.length ||
    !Bun.deepEquals(
      new Set(
        include.map((entry) => {
          return JSON.stringify(entry)
        }),
      ),
      new Set(releaseBuilds),
    )
  ) {
    throw new CliError('Conduit release matrix must be exactly macOS arm64 plus Windows x64')
  }
}

const readPath = (value: unknown, keys: string[]): unknown => {
  return keys.reduce((current, key) => {
    return isRecord(current) ? current[key] : undefined
  }, value)
}

const readCommitsSince = (deps: ReleaseCliDeps, latestTag: string): CommitInfo[] => {
  const log = runRequired(
    deps,
    'git',
    ['log', `${latestTag}..HEAD`, '--format=%x1e%H%x1f%s%x1f%b', '--name-only'],
    `git log ${latestTag}..HEAD`,
  ).stdout
  const commits = log
    .split('\x1e')
    .map((record) => record.trim())
    .filter((record) => record.length > 0)
    .map(parseCommitRecord)

  if (commits.length === 0) {
    throw new EmptyChangelogError()
  }

  return commits
}

const parseCommitRecord = (record: string): CommitInfo => {
  const [header = '', ...rest] = record.split('\n')
  const [sha = '', subject = '', body = ''] = header.split('\x1f')
  const files = rest.map((line) => line.trim()).filter((line) => line.length > 0)

  return { body, files, sha, subject }
}

const printDryRun = (plan: ReleasePlan): void => {
  console.log(`Conduit release dry-run: ${plan.nextTag}`)
  console.log('')
  console.log('Version')
  console.log(`- Latest tag: ${plan.latestTag}`)
  console.log(`- Calculated version: ${plan.nextVersion}`)
  console.log(`- Target tag: ${plan.nextTag}`)
  console.log('')
  console.log('Changelog preview')
  console.log(plan.changelogEntry)
  console.log('')
  console.log('Planned file changes')
  for (const path of plan.plannedFileChanges) {
    console.log(`- ${path}: set version to ${plan.nextVersion}`)
  }
  console.log('- conduit/CHANGELOG.md: insert generated changelog entry')
  console.log('- conduit/src-tauri/Cargo.lock: update via cargo update -w during real release')
  console.log('')
  console.log('Local checks')
  for (const check of localChecks) {
    console.log(`- ${check}`)
  }
  console.log('')
  console.log('Signing')
  console.log(`- TAURI_SIGNING_PRIVATE_KEY: ${plan.signingKeyPresent ? 'present (value redacted)' : 'absent'}`)
  console.log('')
  console.log('Exact release steps')
  for (const step of releaseSteps(plan.nextVersion)) {
    console.log(`- ${step}`)
  }
  console.log('')
  console.log('Dry-run mode: no files edited, no cargo update, no commit, no tag, no push, no release created.')
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

if (import.meta.main) {
  process.exitCode = runReleaseCli(process.argv.slice(2))
}
