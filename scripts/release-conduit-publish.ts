/**
 * Publishes a version of Conduit with the packages its jobs made, once they're signed. Only the job that signs them runs
 * it, in GitHub Actions: `bun scripts/release-conduit-publish.ts <tag> <directory>`, with the outputs of those jobs in
 * `MACOS` and `WINDOWS`, `GITHUB_TOKEN`, and `release_preflight` already built.
 *
 * Nothing is in GitHub until everything is right here, and it isn't the latest version, which is what the clients look
 * for, until everything is right there. It never replaces, deletes or undoes anything: what fails is left as it is. Nor
 * does it take the clients back: the latest has to be an older one, before there's anything and right before it's replaced.
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { check, checkSame, checkValues } from './release-conduit-packages-utils.ts'
import { checkDigests, headCommit, type System } from './release-conduit-packages.ts'
import {
  assetUrl,
  createLatestJson,
  isNativeVersion,
  isNewerVersion,
  parseConduitTag,
  publishedNames,
  releaseNotes,
  releaseRepo,
  validateLatestJson,
} from './release-conduit-utils.ts'

export interface PublishDeps {
  readonly changelog: string
  readonly commit: string
  readonly date: Date
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>
  /** The directory with the packages and their signatures */
  readonly files: {
    readonly list: () => string[]
    readonly read: (name: string) => Buffer<ArrayBuffer>
    readonly write: (name: string, text: string) => void
  }
  /** Fails unless Conduit's own updater would take what's in the directory */
  readonly preflight: (tag: string) => void
  /** What each job said of its packages */
  readonly said: Record<System, string>
  readonly sleep: (milliseconds: number) => Promise<void>
  readonly token: string
}

type File = [name: string, bytes: Buffer<ArrayBuffer>]

const api = `https://api.github.com/repos/${releaseRepo}`
/** Where the clients look for a new version */
const latestJsonUrl = `https://github.com/${releaseRepo}/releases/latest/download/latest.json`
const root = join(import.meta.dir, '..')
const downloadAttempts = 5

export async function publish(tag: string, deps: PublishDeps): Promise<void> {
  const { files, notes, version } = prepare(tag, deps)
  const names = files.map(([name]) => {
    return name
  })

  const checkTag = async (): Promise<void> => {
    // The full name, as one parameter: GitHub answers 422 to `tags%2F…`
    const ref = encodeURIComponent(`refs/tags/${tag}`)

    checkValues(await request(deps, `${api}/commits/${ref}`), { sha: deps.commit }, `${tag} in GitHub`)
  }

  await checkTag()
  // Any other answer than that there's none, such as one from before, stops it
  await request(deps, `${api}/releases/tags/${tag}`, { status: 404 })

  const previous = await findOlderLatest(version, deps)

  // Without `target_commitish`: GitHub refuses an older commit than main's if a workflow has changed since
  const release: unknown = JSON.parse(
    await request(deps, `${api}/releases`, {
      body: JSON.stringify({
        body: notes,
        draft: false,
        make_latest: 'false',
        name: `Conduit v${version}`,
        prerelease: false,
        tag_name: tag,
      }),
      method: 'POST',
      status: 201,
    }),
  )
  const id = read(release, 'id')

  check(typeof id === 'number' && Number.isSafeInteger(id) && id > 0, `the new release has no valid id: ${String(id)}`)

  const url = `${api}/releases/${id}`
  const uploads = `https://uploads.github.com/repos/${releaseRepo}/releases/${id}/assets`

  // It gets the token
  checkValues(JSON.stringify(release), { upload_url: `${uploads}{?name,label}` }, 'the new release')

  console.log(`${tag}: its release is there, but not as the latest`)

  // One after another, with `latest.json` the last
  for (const [name, bytes] of files) {
    const uploaded = await request(deps, `${uploads}?name=${encodeURIComponent(name)}`, {
      body: bytes,
      method: 'POST',
      status: 201,
    })

    checkValues(uploaded, { name, state: 'uploaded' }, `the uploaded ${name}`)
    console.log(`${tag}: ${name} is uploaded`)
  }

  const published = await request(deps, url)
  const assets = read(JSON.parse(published), 'assets')

  checkValues(published, { draft: false, prerelease: false, tag_name: tag }, 'the published release')

  check(
    String(read(JSON.parse(published), 'body'))
      .replaceAll('\r', '')
      .trim() === notes,
    'the published notes are others',
  )

  checkSame(
    (Array.isArray(assets) ? assets : []).map((asset: unknown) => {
      return String(read(asset, 'name'))
    }),
    names,
    'the published files',
  )

  for (const [name, bytes] of files) {
    check(bytes.equals(await download(deps, assetUrl(tag, name))), `the published ${name} is another`)
  }

  await checkTag()

  const current = await findOlderLatest(version, deps)

  check(current === previous, `the latest release was ${previous}, and now it's ${current}`)

  try {
    await request(deps, url, { body: JSON.stringify({ make_latest: 'true' }), method: 'PATCH' })
    checkValues(await request(deps, `${api}/releases/latest`), { tag_name: tag }, 'the latest release')

    const [, latestJson] = files.at(-1) ?? []

    // GitHub may take a while to answer with the new one
    await download(deps, latestJsonUrl, (bytes) => {
      return latestJson?.equals(bytes) === true
    })
  } catch (error) {
    throw new Error(
      `${tag} may be the latest or not: it was asked for, and then this failed. Nothing was undone or asked again: ${String(error)}`,
      { cause: error },
    )
  }
}

/** The version the clients are offered now, if it's one before this. Without knowing it, nothing is published. */
async function findOlderLatest(version: string, deps: PublishDeps): Promise<string> {
  const answer = await request(deps, `${api}/releases/latest`)
  const tag = String(read(JSON.parse(answer), 'tag_name'))
  const latest = parseConduitTag(tag)?.version

  checkValues(answer, { draft: false, prerelease: false }, 'the latest release')
  check(latest !== undefined, `the latest release, ${tag}, isn't one of Conduit`)
  check(isNewerVersion(version, latest), `Conduit ${version} isn't newer than the latest, ${latest}`)

  return latest
}

/** The six files, `latest.json` the last, if both this and Conduit's updater take them */
function prepare(
  tag: string,
  { changelog, date, files, preflight, said }: PublishDeps,
): { files: File[]; notes: string; version: string } {
  const version = parseConduitTag(tag)?.version

  check(version !== undefined && isNativeVersion(version), `${tag} isn't the tag of a native Conduit`)

  const { dmg, ...packages } = publishedNames(version)
  const load = (name: string): File => {
    return [name, files.read(name)]
  }
  const names = [dmg, packages.macos, packages.windows, `${packages.macos}.sig`, `${packages.windows}.sig`]

  checkSame(files.list(), names, 'the signed packages')

  const loaded = names.map(load)

  checkDigests('macos', said.macos, loaded.slice(0, 2))
  checkDigests('windows', said.windows, loaded.slice(2, 3))

  const [macos = '', windows = ''] = loaded.slice(3).map(([, signature]) => {
    return signature.toString().trim()
  })
  const release = { packages, signatures: { macos, windows }, tag, version }
  const notes = releaseNotes(changelog, version)
  const latestJson = JSON.stringify(createLatestJson(release, notes, date), null, 2)
  const { errors } = validateLatestJson(JSON.parse(latestJson), release)

  check(errors.length === 0, `latest.json: ${errors.join('; ')}`)
  loaded.push(['latest.json', Buffer.from(latestJson)])
  files.write('latest.json', latestJson)
  preflight(tag)

  // It read them by itself: they have to be the ones that are uploaded
  checkSame(files.list(), [...names, 'latest.json'], 'the files to publish')

  for (const [name, bytes] of loaded) {
    check(bytes.equals(files.read(name)), `${name} changed as it was checked`)
  }

  return { files: loaded, notes, version }
}

async function request(
  { fetch, token }: PublishDeps,
  url: string,
  { body, method = 'GET', status = 200 }: { body?: Buffer<ArrayBuffer> | string; method?: string; status?: number } = {},
): Promise<string> {
  const response = await fetch(url, {
    body,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': typeof body === 'string' ? 'application/json' : 'application/octet-stream',
      'X-GitHub-Api-Version': '2026-03-10',
    },
    method,
    // The token goes nowhere else
    redirect: 'manual',
  })
  const text = await response.text()

  check(response.status === status, `${method} ${url} answered ${response.status}, not ${status}: ${text.slice(0, 500)}`)

  return text
}

/** As a client does, without the token. It's the only thing that's tried again, since it changes nothing. */
async function download(
  { fetch, sleep }: PublishDeps,
  url: string,
  accepts: (bytes: Buffer) => boolean = () => {
    return true
  },
): Promise<Buffer> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url)
    const bytes = Buffer.from(await response.arrayBuffer())

    if (response.ok && accepts(bytes)) {
      return bytes
    }

    check(attempt < downloadAttempts, `${url} answered ${response.status}${response.ok ? ' with another file' : ''}`)
    await sleep(2000)
  }
}

function read(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
}

/** Without the token, and with a profile of its own */
function runPreflight(tag: string, directory: string): void {
  const { exitCode, stderr } = Bun.spawnSync(
    [join(root, 'conduit/src-tauri/target/debug/examples/release_preflight'), tag, directory],
    { env: { HOME: mkdtempSync(join(tmpdir(), 'conduit-preflight-')) } },
  )

  check(exitCode === 0, stderr.toString())
}

if (import.meta.main) {
  const [tag, directory, ...rest] = Bun.argv.slice(2)
  const { GITHUB_ACTIONS, GITHUB_REF, GITHUB_TOKEN: token = '', MACOS: macos = '', WINDOWS: windows = '' } = process.env

  if (tag === undefined || directory === undefined || rest.length > 0) {
    console.error('usage: release-conduit-publish.ts <tag> <directory>')
    process.exit(2)
  }

  check(GITHUB_ACTIONS === 'true' && GITHUB_REF === `refs/tags/${tag}`, 'only GitHub Actions publishes, from its tag')
  check(token !== '' && macos !== '' && windows !== '', 'GITHUB_TOKEN, MACOS and WINDOWS are needed')

  await publish(tag, {
    changelog: readFileSync(join(root, 'conduit/CHANGELOG.md'), 'utf8'),
    commit: headCommit(),
    date: new Date(),
    fetch,
    files: {
      list: () => {
        return readdirSync(directory)
      },
      read: (name) => {
        return readFileSync(join(directory, name))
      },
      write: (name, text) => {
        writeFileSync(join(directory, name), text, { flag: 'wx' })
      },
    },
    preflight: () => {
      runPreflight(tag, directory)
    },
    said: { macos, windows },
    sleep: Bun.sleep,
    token,
  })

  console.log(`${tag} is published, and it's the latest`)
}
