const GITHUB_REPO = 'https://github.com/JosueGalRe/shoma'

export const RELEASES_LATEST_URL = `${GITHUB_REPO}/releases/latest`
export const LATEST_MANIFEST_URL = `${GITHUB_REPO}/releases/latest/download/latest.json`

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const RELEASE_DOWNLOAD_PREFIX = `${GITHUB_REPO}/releases/download/`
const EDGE_CACHE_TTL_SECONDS = 300

const SECURITY_HEADERS: Record<string, string> = {
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
}

export type DownloadPlatform = 'macos' | 'windows'

interface CloudflareRequestInit extends RequestInit {
  readonly cf?: {
    readonly cacheEverything?: boolean
    readonly cacheTtl?: number
  }
}

export type FetchLike = (input: string, init?: CloudflareRequestInit) => Promise<Response>

interface LatestReleaseInfo {
  readonly version: string
  readonly windowsUrl: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function normalizePathname(pathname: string): string {
  const lower = pathname.toLowerCase()

  if (lower.length > 1 && lower.endsWith('/')) {
    return lower.slice(0, -1)
  }

  return lower
}

export function detectPlatform(headers: Headers): DownloadPlatform | null {
  const clientHint = (headers.get('sec-ch-ua-platform') ?? '').replace(/^"|"$/g, '').trim().toLowerCase()

  if (clientHint === 'windows') {
    return 'windows'
  }

  if (clientHint === 'macos') {
    return 'macos'
  }

  if (clientHint === 'android' || clientHint === 'ios' || clientHint === 'linux' || clientHint === 'chrome os') {
    return null
  }

  const userAgent = (headers.get('user-agent') ?? '').toLowerCase()

  if (userAgent.includes('windows') && !userAgent.includes('windows phone')) {
    return 'windows'
  }

  const isAppleMobile =
    userAgent.includes('iphone') || userAgent.includes('ipad') || userAgent.includes('ipod') || userAgent.includes('mobile')

  if ((userAgent.includes('macintosh') || userAgent.includes('mac os x')) && !isAppleMobile) {
    return 'macos'
  }

  return null
}

function extractWindowsUrl(manifest: Record<string, unknown>, version: string): string {
  const fallback = `${RELEASE_DOWNLOAD_PREFIX}conduit-v${version}/Shoma.Conduit_${version}_x64-setup.exe`
  const { platforms } = manifest

  if (!isRecord(platforms)) {
    return fallback
  }

  const windowsEntry = platforms['windows-x86_64']

  if (!isRecord(windowsEntry) || typeof windowsEntry.url !== 'string') {
    return fallback
  }

  if (windowsEntry.url.startsWith(RELEASE_DOWNLOAD_PREFIX) && windowsEntry.url.endsWith('.exe')) {
    return windowsEntry.url
  }

  return fallback
}

function parseLatestManifest(payload: unknown): LatestReleaseInfo | null {
  if (!isRecord(payload) || typeof payload.version !== 'string') {
    return null
  }

  const version = payload.version.trim()

  if (!SEMVER_PATTERN.test(version)) {
    return null
  }

  return {
    version,
    windowsUrl: extractWindowsUrl(payload, version),
  }
}

export function buildInstallerUrl(info: LatestReleaseInfo, platform: DownloadPlatform): string {
  if (platform === 'windows') {
    return info.windowsUrl
  }

  return `${RELEASE_DOWNLOAD_PREFIX}conduit-v${info.version}/Shoma.Conduit_${info.version}_aarch64.dmg`
}

async function resolveLatestRelease(fetchImpl: FetchLike): Promise<LatestReleaseInfo | null> {
  try {
    const response = await fetchImpl(LATEST_MANIFEST_URL, {
      cf: { cacheEverything: true, cacheTtl: EDGE_CACHE_TTL_SECONDS },
      headers: {
        Accept: 'application/json',
        'User-Agent': 'shoma-landing',
      },
      redirect: 'follow',
    })

    if (!response.ok) {
      return null
    }

    const payload: unknown = await response.json()

    return parseLatestManifest(payload)
  } catch {
    return null
  }
}

function redirectResponse(location: string, extraHeaders: Record<string, string>): Response {
  return new Response(null, {
    headers: {
      ...SECURITY_HEADERS,
      Location: location,
      ...extraHeaders,
    },
    status: 302,
  })
}

function routePlatform(pathname: string): 'auto' | DownloadPlatform | null {
  if (pathname === '/download') {
    return 'auto'
  }

  if (pathname === '/download/windows') {
    return 'windows'
  }

  if (pathname === '/download/macos' || pathname === '/download/mac') {
    return 'macos'
  }

  return null
}

export async function handleDownloadRequest(request: Request, fetchImpl: FetchLike = fetch): Promise<Response> {
  const url = new URL(request.url)
  const pathname = normalizePathname(url.pathname)
  const target = routePlatform(pathname)

  if (!target) {
    return new Response('Not Found', {
      headers: {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
      },
      status: 404,
    })
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      headers: {
        ...SECURITY_HEADERS,
        Allow: 'GET, HEAD',
        'Content-Type': 'text/plain; charset=utf-8',
      },
      status: 405,
    })
  }

  const isAuto = target === 'auto'
  const platform = isAuto ? detectPlatform(request.headers) : target

  if (!platform) {
    return redirectResponse(new URL('/#download', url).toString(), {
      'Cache-Control': 'private, no-store',
      Vary: 'User-Agent, Sec-CH-UA-Platform',
    })
  }

  const latest = await resolveLatestRelease(fetchImpl)

  if (!latest) {
    return redirectResponse(RELEASES_LATEST_URL, {
      'Cache-Control': 'no-store',
      ...(isAuto ? { Vary: 'User-Agent, Sec-CH-UA-Platform' } : {}),
    })
  }

  const location = buildInstallerUrl(latest, platform)

  if (isAuto) {
    return redirectResponse(location, {
      'Cache-Control': 'private, no-store',
      Vary: 'User-Agent, Sec-CH-UA-Platform',
    })
  }

  return redirectResponse(location, {
    'Cache-Control': `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
  })
}

const downloadWorker = {
  fetch(request: Request): Promise<Response> {
    return handleDownloadRequest(request)
  },
}

export default downloadWorker
