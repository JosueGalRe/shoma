import { expect, it, vi } from 'vitest'

import { detectPlatform, handleDownloadRequest, LATEST_MANIFEST_URL, RELEASES_LATEST_URL } from '../src/download-worker'

const sampleManifest = {
  platforms: {
    'darwin-aarch64': {
      url: 'https://github.com/JosueGalRe/shoma/releases/download/conduit-v0.5.0/Shoma.Conduit_aarch64.app.tar.gz',
    },
    'windows-x86_64': {
      url: 'https://github.com/JosueGalRe/shoma/releases/download/conduit-v0.5.0/Shoma.Conduit_0.5.0_x64-setup.exe',
    },
  },
  version: '0.5.0',
}

function mockManifestFetch(payload: unknown = sampleManifest, status = 200) {
  return vi.fn(async () => {
    return Response.json(payload, { status })
  })
}

it('redirects /download/windows to the latest Windows installer with edge caching', async () => {
  const fetchMock = mockManifestFetch()
  const response = await handleDownloadRequest(new Request('https://shoma.lol/download/windows'), fetchMock)
  const expectedUrl = 'https://github.com/JosueGalRe/shoma/releases/download/conduit-v0.5.0/Shoma.Conduit_0.5.0_x64-setup.exe'

  expect(fetchMock).toHaveBeenCalledWith(LATEST_MANIFEST_URL, expect.objectContaining({ redirect: 'follow' }))
  expect(response.status).toBe(302)
  expect(response.headers.get('Location')).toBe(expectedUrl)
  expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
  expect(response.headers.get('X-Frame-Options')).toBe('DENY')
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
})

it('redirects /download/macos and /download/mac/ to the latest Apple Silicon DMG', async () => {
  const fetchMock = mockManifestFetch()
  const expectedUrl = 'https://github.com/JosueGalRe/shoma/releases/download/conduit-v0.5.0/Shoma.Conduit_0.5.0_aarch64.dmg'

  for (const path of ['/download/macos', '/download/macos/', '/download/mac/']) {
    const response = await handleDownloadRequest(new Request(`https://shoma.lol${path}`), fetchMock)

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(expectedUrl)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
  }
})

it('detects Windows and macOS on /download and never caches per-OS redirects publicly', async () => {
  const fetchMock = mockManifestFetch()

  const winResponse = await handleDownloadRequest(
    new Request('https://shoma.lol/download', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    }),
    fetchMock,
  )

  expect(winResponse.status).toBe(302)
  expect(winResponse.headers.get('Location')).toContain('Shoma.Conduit_0.5.0_x64-setup.exe')
  expect(winResponse.headers.get('Cache-Control')).toBe('private, no-store')
  expect(winResponse.headers.get('Vary')).toBe('User-Agent, Sec-CH-UA-Platform')

  const macResponse = await handleDownloadRequest(
    new Request('https://shoma.lol/download/', {
      headers: { 'Sec-CH-UA-Platform': '"macOS"' },
    }),
    fetchMock,
  )

  expect(macResponse.status).toBe(302)
  expect(macResponse.headers.get('Location')).toContain('Shoma.Conduit_0.5.0_aarch64.dmg')
  expect(macResponse.headers.get('Cache-Control')).toBe('private, no-store')
  expect(macResponse.headers.get('Vary')).toBe('User-Agent, Sec-CH-UA-Platform')
})

it('redirects mobile, Linux and unknown user agents on /download to /#download without fetching GitHub', async () => {
  const fetchMock = mockManifestFetch()
  const headerSets: Record<string, string>[] = [
    { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' },
    { 'User-Agent': 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' },
    { 'Sec-CH-UA-Platform': '"Linux"' },
    {},
  ]

  for (const headers of headerSets) {
    const response = await handleDownloadRequest(new Request('https://shoma.lol/download', { headers }), fetchMock)

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe('https://shoma.lol/#download')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  }

  expect(fetchMock).not.toHaveBeenCalled()
})

it('falls back to GitHub releases/latest when latest.json fails or is malformed', async () => {
  const networkError = vi.fn(async () => {
    throw new Error('network down')
  })
  const badStatus = mockManifestFetch({}, 502)
  const badVersion = mockManifestFetch({ version: '../bad' }, 200)

  for (const fetchMock of [networkError, badStatus, badVersion]) {
    const response = await handleDownloadRequest(new Request('https://shoma.lol/download/windows'), fetchMock)

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(RELEASES_LATEST_URL)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  }
})

it('rejects untrusted Windows URLs in latest.json and builds the canonical release URL', async () => {
  const fetchMock = mockManifestFetch({
    platforms: {
      'windows-x86_64': { url: 'https://evil.example/payload.exe' },
    },
    version: '0.6.1',
  })
  const expectedUrl = 'https://github.com/JosueGalRe/shoma/releases/download/conduit-v0.6.1/Shoma.Conduit_0.6.1_x64-setup.exe'
  const response = await handleDownloadRequest(new Request('https://shoma.lol/download/windows'), fetchMock)

  expect(response.status).toBe(302)
  expect(response.headers.get('Location')).toBe(expectedUrl)
})

it('supports HEAD, rejects POST with 405, and returns 404 for unknown paths', async () => {
  const fetchMock = mockManifestFetch()
  const head = await handleDownloadRequest(new Request('https://shoma.lol/download/macos', { method: 'HEAD' }), fetchMock)

  expect(head.status).toBe(302)
  expect(head.headers.get('Location')).toContain('Shoma.Conduit_0.5.0_aarch64.dmg')

  const post = await handleDownloadRequest(new Request('https://shoma.lol/download/macos', { method: 'POST' }), fetchMock)

  expect(post.status).toBe(405)
  expect(post.headers.get('Allow')).toBe('GET, HEAD')

  const missing = await handleDownloadRequest(new Request('https://shoma.lol/does-not-exist'), fetchMock)

  expect(missing.status).toBe(404)
})

it('distinguishes iPadOS and desktop macOS user agents cleanly', () => {
  const desktopMacUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15'
  const ipadUa = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'

  expect(detectPlatform(new Headers({ 'Sec-CH-UA-Platform': '"Windows"' }))).toBe('windows')
  expect(detectPlatform(new Headers({ 'Sec-CH-UA-Platform': '"Android"' }))).toBeNull()
  expect(detectPlatform(new Headers({ 'User-Agent': desktopMacUa }))).toBe('macos')
  expect(detectPlatform(new Headers({ 'User-Agent': ipadUa }))).toBeNull()
})
