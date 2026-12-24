import { createHash } from 'node:crypto'

import { describe, expect, spyOn, test } from 'bun:test'

import { publish } from './release-conduit-publish.ts'
import {
  bumpVersion,
  findUpdaterPackages,
  lastClassicVersion,
  macosNotice,
  validateLatestJson,
} from './release-conduit-utils.ts'

const version = bumpVersion(lastClassicVersion, 'minor')
const tag = `conduit-v${version}`
const commit = 'a'.repeat(40)
const token = 'synthetic-token'
const dmg = `Shoma.Conduit_${version}_aarch64.dmg`
const macos = 'Shoma.Conduit_aarch64.app.tar.gz'
const windows = `Shoma.Conduit_${version}_x64-setup.exe`
const signed = [dmg, macos, windows, `${macos}.sig`, `${windows}.sig`]
const six = [...signed, 'latest.json']
const notes = `${macosNotice}\n### Added\n- feat(conduit): synthetic (abcdef1)`
const changelog = `# Changelog\n\n## [Unreleased]\n\n## [${version}] — 2026-12-24\n\n${notes}\n\n## [${lastClassicVersion}]\n\n- older\n`
const api = 'https://api.github.com/repos/JosueGalRe/shoma'
const uploads = 'https://uploads.github.com/repos/JosueGalRe/shoma/releases/7/assets'
const downloads = `https://github.com/JosueGalRe/shoma/releases/download/${tag}`
const latestJsonUrl = 'https://github.com/JosueGalRe/shoma/releases/latest/download/latest.json'

interface Setup {
  readonly changelog?: string
  /** Before anything is done */
  readonly files?: (files: Map<string, Buffer>) => void
  /** What GitHub answers to one of its requests instead of doing it */
  readonly answers?: Record<string, (() => Response) | undefined>
  /** What's wrong in GitHub, right before the request */
  readonly github?: Record<string, (github: GitHub) => void>
  /** The tag of the latest release before this */
  readonly latest?: string
  readonly preflight?: (files: Map<string, Buffer>) => void
  readonly said?: { macos?: string; windows?: string }
  readonly tag?: string
  /** One to publish instead of `version`, as everything else says too */
  readonly version?: string
}

interface GitHub {
  assets: Map<string, Buffer>
  latest: string
  release: Record<string, unknown> | null
  sha: string
}

interface Outcome {
  /** What was done, in order: the preflight, and each request without its host */
  readonly did: string[]
  readonly error: string
  readonly files: Map<string, Buffer>
  readonly github: GitHub
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status })
}

function answering(value: unknown, status = 200): () => Response {
  return () => {
    return json(value, status)
  }
}

function saidOf(...packages: string[]): string {
  const digests = packages.map((name) => {
    return createHash('sha256').update(name).digest('hex')
  })

  return JSON.stringify({ digests })
}

/** Publishes with everything in memory. Each file has its own name in it. */
async function run(setup: Setup = {}): Promise<Outcome> {
  const did: string[] = []
  const rename = (text: string): string => {
    return text.replaceAll(version, setup.version ?? version)
  }
  const [ownTag, ownDownloads] = [rename(tag), rename(downloads)]
  const github: GitHub = {
    assets: new Map(),
    latest: setup.latest ?? `conduit-v${lastClassicVersion}`,
    release: null,
    sha: commit,
  }
  const files = new Map(
    signed.map((name) => {
      return [rename(name), Buffer.from(rename(name))]
    }),
  )

  setup.files?.(files)

  const answer = (method: string, url: string, body: unknown): Response => {
    const assets = [...github.assets].map(([name, bytes]) => {
      return { name, size: bytes.length, state: 'uploaded' }
    })

    if (method === 'GET' && (url.startsWith(ownDownloads) || url === latestJsonUrl)) {
      // The latest of another version has its own
      const isOwn = url !== latestJsonUrl || github.latest === ownTag
      const bytes = isOwn ? github.assets.get(decodeURIComponent(url.split('/').at(-1) ?? '')) : Buffer.from('older')

      return bytes === undefined ? json({}, 404) : new Response(new Uint8Array(bytes))
    }

    if (method === 'POST' && url.startsWith(`${uploads}?name=`) && Buffer.isBuffer(body)) {
      const name = decodeURIComponent(url.slice(uploads.length + 6))

      if (github.assets.has(name)) {
        return json({ message: 'already_exists' }, 422)
      }

      github.assets.set(name, Buffer.from(body))

      return json({ name, state: 'uploaded' }, 201)
    }

    switch (`${method} ${url.replace(api, '')}`) {
      case `GET /commits/refs%2Ftags%2F${ownTag}`: {
        return json({ sha: github.sha })
      }

      case `GET /releases/tags/${ownTag}`: {
        return github.release === null ? json({ message: 'Not Found' }, 404) : json(github.release)
      }

      case 'POST /releases': {
        if (github.release !== null) {
          return json({ message: 'already_exists' }, 422)
        }

        const { make_latest: latest, ...release } = JSON.parse(String(body))

        github.release = release
        github.latest = latest === 'false' ? github.latest : ownTag

        return json({ ...release, id: 7, upload_url: `${uploads}{?name,label}` }, 201)
      }

      case 'GET /releases/7': {
        return json({ ...github.release, assets })
      }

      case 'PATCH /releases/7': {
        expect(JSON.parse(String(body))).toEqual({ make_latest: 'true' })
        github.latest = ownTag

        return json(github.release)
      }

      case 'GET /releases/latest': {
        return json({ draft: false, prerelease: false, tag_name: github.latest })
      }

      default: {
        throw new Error(`Unexpected request: ${method} ${url}`)
      }
    }
  }

  const log = spyOn(console, 'log').mockImplementation(() => {})

  try {
    await publish(setup.tag ?? ownTag, {
      changelog: setup.changelog ?? rename(changelog),
      commit,
      date: new Date('2026-12-24T00:00:00.000Z'),
      fetch: (url, { body, headers, method = 'GET', redirect } = {}): Promise<Response> => {
        const name = `${method} ${url
          .replace(api, '')
          .replace(uploads, 'upload')
          .replace(ownDownloads, 'download')
          .replace(latestJsonUrl, 'latest.json')}`
        const isApi = url.startsWith(`${api}/`) || url.startsWith(`${uploads}?`)

        // Only GitHub's API gets the token, which goes nowhere else from there
        expect(new Headers(headers).get('authorization')).toBe(isApi ? `Bearer ${token}` : null)
        expect(redirect).toBe(isApi ? 'manual' : undefined)
        expect(['GET', 'POST', 'PATCH']).toContain(method)
        did.push(name)
        setup.github?.[name]?.(github)

        const instead = setup.answers?.[name]

        return Promise.resolve(instead === undefined ? answer(method, url, body) : instead())
      },
      files: {
        list: () => {
          return [...files.keys()]
        },
        read: (file) => {
          return files.get(file) ?? Buffer.from('missing')
        },
        write: (file, text) => {
          expect(files.has(file)).toBe(false)
          files.set(file, Buffer.from(text))
        },
      },
      preflight: () => {
        did.push('preflight')
        setup.preflight?.(files)
      },
      said: { macos: saidOf(rename(dmg), macos), windows: saidOf(rename(windows)), ...setup.said },
      sleep: () => {
        did.push('sleep')

        return Promise.resolve()
      },
      token,
    })

    return { did, error: '', files, github }
  } catch (error) {
    return { did, error: String(error), files, github }
  } finally {
    log.mockRestore()
  }
}

const latest = 'GET /releases/latest'
const checks = ['preflight', `GET /commits/refs%2Ftags%2F${tag}`, `GET /releases/tags/${tag}`, latest]
const uploading = six.map((name) => {
  return `POST upload?name=${name}`
})
const downloading = six.map((name) => {
  return `GET download/${name}`
})
const right = [
  ...checks,
  'POST /releases',
  ...uploading,
  'GET /releases/7',
  ...downloading,
  `GET /commits/refs%2Ftags%2F${tag}`,
  latest,
  'PATCH /releases/7',
  latest,
  'GET latest.json',
]

/** It stops right there, with `last` as the last thing it did, and never becomes the latest */
async function stops(error: string, last: string | undefined, setup: Setup): Promise<Outcome> {
  const outcome = await run(setup)

  expect(outcome.error).toContain(error)
  expect(outcome.did.at(-1)).toBe(last)
  expect(outcome.did).not.toContain('PATCH /releases/7')
  expect(outcome.github.latest).toBe(`conduit-v${lastClassicVersion}`)

  return outcome
}

describe('a release', () => {
  test('is only the latest once its six files are there, `latest.json` the last', async () => {
    const { did, error, github } = await run()

    expect(error).toBe('')
    expect(did).toEqual(right)
    expect(github.latest).toBe(tag)
    expect(github.release).toEqual({ body: notes, draft: false, name: `Conduit v${version}`, prerelease: false, tag_name: tag })
    expect([...github.assets.keys()]).toEqual(six)
    expect(findUpdaterPackages(six, version).errors).toEqual([])

    const latestJson = JSON.parse(String(github.assets.get('latest.json')))

    expect(latestJson.notes).toBe(notes)
    expect(latestJson.pub_date).toBe('2026-12-24T00:00:00.000Z')

    expect(Object.keys(latestJson.platforms)).toEqual([
      'darwin-aarch64',
      'darwin-aarch64-app',
      'windows-x86_64',
      'windows-x86_64-nsis',
    ])

    expect(
      validateLatestJson(latestJson, {
        packages: { macos, windows },
        signatures: { macos: `${macos}.sig`, windows: `${windows}.sig` },
        tag,
        version,
      }).errors,
    ).toEqual([])
  })

  test("isn't made unless everything is right here first", async () => {
    const cases: [string, Setup][] = [
      ...[`conduit-v${lastClassicVersion}`, `${tag}-beta.1`, `v${version}`, 'main', ''].map((wrong): [string, Setup] => {
        return ["isn't the tag of a native Conduit", { tag: wrong }]
      }),
      ...signed.map((name): [string, Setup] => {
        return [
          'the signed packages',
          {
            files: (files): void => {
              files.delete(name)
            },
          },
        ]
      }),
      ...['latest.json', `${dmg}.sig`, 'other'].map((name): [string, Setup] => {
        return [
          'the signed packages',
          {
            files: (files): void => {
              files.set(name, Buffer.from(''))
            },
          },
        ]
      }),
      // After the transfer
      ...[dmg, macos, windows].map((name): [string, Setup] => {
        return [
          'job made',
          {
            files: (files): void => {
              files.set(name, Buffer.from('another'))
            },
          },
        ]
      }),
      ['the macos job made', { said: { macos: saidOf(macos, dmg) } }],
      ['the windows job made', { said: { windows: '{}' } }],
      ...[`${macos}.sig`, `${windows}.sig`].map((name): [string, Setup] => {
        return [
          '.signature is required',
          {
            files: (files): void => {
              files.set(name, Buffer.from('\n'))
            },
          },
        ]
      }),
      ...[
        changelog.replace(macosNotice, ''),
        changelog.replace(`${macosNotice}\n`, `### Changed\n${macosNotice}\n`),
        changelog.replace(macosNotice, `${macosNotice}\n${macosNotice}`),
        changelog.replace(`[${version}]`, '[9.9.9]'),
        '',
      ].map((wrong): [string, Setup] => {
        return ['notes must have this as its first line', { changelog: wrong }]
      }),
    ]

    for (const [error, setup] of cases) {
      const { files, github } = await stops(error, undefined, setup)

      expect(github.release).toBeNull()
      expect(files.get('latest.json')?.length ?? 0).toBe(0)
    }
  })

  test("isn't made if Conduit's updater doesn't take it, or something changes meanwhile", async () => {
    for (const [error, preflight] of [
      [
        'the updater says no',
        (): void => {
          throw new Error('the updater says no')
        },
      ],
      ...six.map((name) => {
        return [
          `${name} changed as it was checked`,
          (files: Map<string, Buffer>): void => {
            files.set(name, Buffer.from('another'))
          },
        ] as const
      }),
      [
        'the files to publish',
        (files: Map<string, Buffer>): void => {
          files.set('other', Buffer.from(''))
        },
      ],
    ] as const) {
      const { github } = await stops(error, 'preflight', { preflight })

      expect(github.release).toBeNull()
    }
  })

  test("isn't made for another commit, over one there is, or without knowing", async () => {
    const [, commits = '', existing = ''] = checks
    const cases: [string, string, Setup][] = [
      [`sha is ${'b'.repeat(40)}`, commits, { answers: { [commits]: answering({ sha: 'b'.repeat(40) }) } }],
      ['answered 422', commits, { answers: { [commits]: answering({}, 422) } }],
      ['answered 200, not 404', existing, { answers: { [existing]: answering({ tag_name: tag }) } }],
      ['answered 403, not 404', existing, { answers: { [existing]: answering({}, 403) } }],
      ['answered 500, not 404', existing, { answers: { [existing]: answering({}, 500) } }],
    ]

    for (const [error, last, setup] of cases) {
      const { github } = await stops(error, last, setup)

      expect(github.release).toBeNull()
    }

    // Another version is there, or none, or GitHub doesn't say
    for (const [error, answer] of [
      ['answered 404, not 200', answering({}, 404)],
      ['answered 302, not 200', answering({}, 302)],
      ['answered 500, not 200', answering({}, 500)],
      [
        'JSON',
        (): Response => {
          return new Response('<html>')
        },
      ],
      ['draft is undefined', answering({ tag_name: `conduit-v${lastClassicVersion}` })],
      ['draft is true', answering({ draft: true, prerelease: false, tag_name: `conduit-v${lastClassicVersion}` })],
      ['prerelease is true', answering({ draft: false, prerelease: true, tag_name: `conduit-v${lastClassicVersion}` })],
      ...[undefined, null, '', 'v0.3.0', 'conduit-v0.3', 'conduit-v0.3.0-beta.1', 'conduit-v0.3.0\n', 'loom-v0.3.0'].map(
        (name) => {
          return ["isn't one of Conduit", answering({ draft: false, prerelease: false, tag_name: name })] as const
        },
      ),
    ] as const) {
      const { github } = await stops(error, latest, { answers: { [latest]: answer } })

      expect(github.release).toBeNull()
    }

    // Made by someone else since it was looked for
    const before = { body: 'theirs', tag_name: tag }
    const { github } = await stops('answered 422, not 201', 'POST /releases', {
      github: {
        'POST /releases': (server): void => {
          server.release = before
        },
      },
    })

    expect(github.release).toEqual(before)
    expect(github.assets.size).toBe(0)
  })

  test("sends the token only to its own release, if that's what GitHub made", async () => {
    const own = { id: 7, upload_url: `${uploads}{?name,label}` }

    for (const [error, change] of [
      ...[undefined, null, '7', 0, -7, 7.5, 2 ** 53, '7/../8'].map((id) => {
        return ['the new release has no valid id', { id }] as const
      }),
      ...[
        undefined,
        uploads,
        own.upload_url.replace('https:', 'http:'),
        own.upload_url.replace('github.com', 'github.com.example.com'),
        own.upload_url.replace('uploads.github.com', 'uploads.github.com@example.com'),
        own.upload_url.replace('JosueGalRe', 'Someone'),
        own.upload_url.replace('/7/', '/8/'),
        `${own.upload_url}/other`,
      ].map((url) => {
        return ['the new release: upload_url is', { upload_url: url }] as const
      }),
    ] as const) {
      const { github } = await stops(error, 'POST /releases', {
        answers: { 'POST /releases': answering({ ...own, ...change }, 201) },
      })

      expect(github.assets.size).toBe(0)
    }
  })

  test('stops at the first file that fails, and leaves those there are', async () => {
    for (const [index, upload] of uploading.entries()) {
      for (const [error, answer] of [
        ['answered 502, not 201', answering({}, 502)],
        ['state is starter', answering({ name: six[index], state: 'starter' }, 201)],
        ['name is renamed', answering({ name: 'renamed', state: 'uploaded' }, 201)],
      ] as const) {
        const { github } = await stops(error, upload, { answers: { [upload]: answer } })

        expect(github.release).not.toBeNull()
        expect([...github.assets.keys()]).toEqual(six.slice(0, index))
      }
    }
  })

  test("isn't the latest if what's published isn't what was checked", async () => {
    const view = 'GET /releases/7'
    const change = (does: (github: GitHub) => void): Setup => {
      return { github: { [view]: does } }
    }
    const cases: [string, string, Setup][] = [
      ...(
        [
          [{ draft: true }, 'draft is true'],
          [{ prerelease: true }, 'prerelease is true'],
          [{ tag_name: 'other' }, 'tag_name is other'],
          [{ body: null }, 'the published notes are others'],
          [{ body: notes.replace(macosNotice, '') }, 'the published notes are others'],
          [{ body: `${notes}\nmore` }, 'the published notes are others'],
        ] as const
      ).map(([wrong, error]): [string, string, Setup] => {
        return [
          error,
          view,
          change((github) => {
            github.release = { ...github.release, ...wrong }
          }),
        ]
      }),
      ...six.map((name): [string, string, Setup] => {
        return [
          'the published files',
          view,
          change((github) => {
            github.assets.delete(name)
          }),
        ]
      }),
      [
        'the published files',
        view,
        change((github) => {
          github.assets.set('other', Buffer.from(''))
        }),
      ],
      ...six.map((name): [string, string, Setup] => {
        return [
          `the published ${name} is another`,
          `GET download/${name}`,
          change((github) => {
            github.assets.set(name, Buffer.concat([github.assets.get(name) ?? Buffer.from(''), Buffer.from(' ')]))
          }),
        ]
      }),
      [
        'sha is another',
        `GET /commits/refs%2Ftags%2F${tag}`,
        change((github) => {
          github.sha = 'another'
        }),
      ],
    ]

    for (const [error, last, setup] of cases) {
      const { did } = await stops(error, last, setup)

      expect(did.slice(0, 12)).toEqual(right.slice(0, 12))
    }
  })

  test('takes the notes with the line ends of Windows', async () => {
    const { error, github } = await run({
      github: {
        'GET /releases/7': (server): void => {
          server.release = { ...server.release, body: `${notes.replaceAll('\n', '\r\n')}\r\n` }
        },
      },
    })

    expect(error).toBe('')
    expect(github.latest).toBe(tag)
  })

  test('only tries again to download', async () => {
    const [, second = ''] = downloading
    let left = 2
    const late = await run({
      answers: {
        [second]: (): Response => {
          left -= 1

          return left < 0 ? new Response(macos) : json({}, 404)
        },
      },
    })

    expect(late.error).toBe('')

    expect(
      late.did.filter((what) => {
        return what === 'sleep' || what === second
      }),
    ).toEqual([second, 'sleep', second, 'sleep', second])

    const { did } = await stops(`${macos} answered 503`, second, { answers: { [second]: answering({}, 503) } })

    expect(
      did.filter((what) => {
        return what === second
      }),
    ).toHaveLength(5)
  })

  test('never takes the clients back', async () => {
    const [older, newer] = [bumpVersion(lastClassicVersion, 'minor'), bumpVersion(version, 'patch')]

    // The later one was first, whether the other one waited for it or came long after
    const first = await run({ version: newer })
    const second = await run({ latest: first.github.latest, version: older })

    expect(first.error).toBe('')
    expect(second.error).toContain(`Conduit ${older} isn't newer than the latest, ${newer}`)
    expect(second.github).toMatchObject({ latest: `conduit-v${newer}`, release: null })

    // Neither the same, nor one that's only older as text
    for (const [published, next, isRight] of [
      ['0.4.0', '0.4.0', false],
      ['0.10.0', '0.9.0', false],
      ['0.9.0', '0.10.0', true],
      ['0.4.10', '0.4.9', false],
      ['0.4.9', '0.4.10', true],
      ['1.0.0', '0.99.99', false],
    ] as const) {
      const { did, error, github } = await run({ latest: `conduit-v${published}`, version: next })

      expect(error).toBe(isRight ? '' : `Error: Conduit ${next} isn't newer than the latest, ${published}`)
      expect(github.latest).toBe(`conduit-v${isRight ? next : published}`)

      expect(
        did.some((what) => {
          return !what.startsWith('GET') && what !== 'preflight'
        }),
      ).toBe(isRight)
    }
  })

  test("isn't the latest if another one is by then", async () => {
    for (const [now, error] of [
      [`conduit-v${bumpVersion(version, 'patch')}`, "isn't newer than the latest"],
      [tag, "isn't newer than the latest"],
      // Older than this one too, but nobody expected it
      [`conduit-v${bumpVersion(lastClassicVersion, 'patch')}`, 'the latest release was 0.3.0, and now it'],
      ['conduit-v0.2.2', 'the latest release was 0.3.0, and now it'],
      ['loom-v1.0.0', "isn't one of Conduit"],
    ] as const) {
      const outcome = await run({
        github: {
          'GET download/latest.json': (server): void => {
            server.latest = now
          },
        },
      })

      expect(outcome.error).toContain(error)
      expect(outcome.error).not.toContain('may be the latest')
      expect(outcome.did).toEqual(right.slice(0, right.indexOf('PATCH /releases/7')))
      expect(outcome.github.latest).toBe(now)
    }
  })

  test("says that it isn't known once it asked to be the latest, with nothing undone", async () => {
    const patch = 'PATCH /releases/7'
    const again = Array.from({ length: 4 }, () => {
      return ['sleep', 'GET latest.json']
    }).flat()

    for (const [error, setup, did] of [
      ['answered 500', { answers: { [patch]: answering({}, 500) } }, right.slice(0, -2)],
      ['answered 307', { answers: { [patch]: answering({}, 307) } }, right.slice(0, -2)],
      [
        'the connection was lost',
        {
          answers: {
            [patch]: (): Response => {
              throw new Error('the connection was lost')
            },
          },
        },
        right.slice(0, -2),
      ],
      // It said yes, and did nothing
      ['the latest release: tag_name is', { answers: { [patch]: answering({}) } }, right.slice(0, -1)],
      ['answered 200 with another file', { answers: { 'GET latest.json': answering({}) } }, [...right, ...again]],
      ['answered 404', { answers: { 'GET latest.json': answering({}, 404) } }, [...right, ...again]],
    ] as const) {
      const outcome = await run(setup)

      expect(outcome.error).toContain(`${tag} may be the latest or not`)
      expect(outcome.error).toContain(error)
      expect(outcome.did).toEqual([...did])
      expect([...outcome.github.assets.keys()]).toEqual(six)
    }
  })

  test('waits for the clients to be given the new `latest.json`', async () => {
    let left = 2
    const { did, error } = await run({
      github: {
        'GET latest.json': (server): void => {
          left -= 1
          server.latest = left < 0 ? tag : `conduit-v${lastClassicVersion}`
        },
      },
    })

    expect(error).toBe('')
    expect(did).toEqual([...right, 'sleep', 'GET latest.json', 'sleep', 'GET latest.json'])
  })
})
