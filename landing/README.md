# Sho’ma landing page

`@shoma/landing` serves [shoma.lol](https://shoma.lol). The Conduit and Loom previews use local sample data. The QR codes open [Loom](https://app.shoma.lol); the example pairing code grants no access.

## Technology Stack

SolidJS 2, StyleX and `@shoma/ui`, built with Vite+ and checked with `tsrs`.

## Directory Structure

- `src/components/` — Page sections and interactive previews. See [DESIGN.md](DESIGN.md) for the responsive layout.
- `src/landing-data.ts` — Release links and sample champions. `CONDUIT_VERSION` is injected from `../conduit/Cargo.toml` at build time.
- `src/download-worker.ts` — Cloudflare Worker handling `/download`, `/download/windows` and `/download/macos` by resolving the latest GitHub Release `latest.json` (edge-cached 5 minutes, falling back to `releases/latest` on error and `/#download` for non-desktop clients on `/download`).
- `src/document.tsx` — Shared Solid document for prerendering and hydration, including localized social metadata.
- `src/i18n/` — Page and preview copy. The path selects English (`/`) or Spanish (`/es/`) even if the browser or a saved preference differs. The switcher updates the path and saves `shoma.landing.locale`. After hydration, legacy `?lang=en` and `?lang=es` links switch to the corresponding path while keeping other parameters and the fragment.
- `tests/` — Vitest component tests using `@solidjs/testing-library`.

## Development Commands

Run `pnpm run dev:landing` from the repository root and open [localhost:5177](http://localhost:5177).
From `landing/`, use `pnpm test`, `pnpm lint`, `pnpm typecheck` and `pnpm fmt` to check changes. Both `pnpm test` and `pnpm build` prerender the two routes using the generated `dist/server/server.js` handler; `pnpm build` also packages the static assets and `src/download-worker.ts` into `.cloudflare/output/v1/`. `pnpm preview` serves the static site from `dist/client/`. `pnpm deploy` builds and publishes `.cloudflare/output/v1/` to Cloudflare Workers via `cf deploy --prebuilt` (`cloudflare.config.ts`).
