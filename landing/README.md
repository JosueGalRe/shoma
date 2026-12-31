# Sho’ma landing page

`@shoma/landing` serves [shoma.lol](https://shoma.lol). The Conduit and Loom previews use local sample data. The QR codes open [Loom](https://app.shoma.lol); the example pairing code grants no access.

## Technology Stack

SolidJS 2, StyleX and `@shoma/ui`, built with Vite+ and checked with `tsrs`.

## Directory Structure

- `src/components/` — Page sections and interactive previews. See [DESIGN.md](DESIGN.md) for the responsive layout.
- `src/landing-data.ts` — Release version, links and sample champions. When updating Conduit, verify both installer filenames against the published release.
- `src/i18n/` — Page and preview copy. `?lang=en` or `?lang=es` overrides the saved choice (`shoma.landing.locale`), then browser preferences apply. Add locales to `SUPPORTED_LOCALES` and the loader registry; `LandingMessages` checks their keys and tuple lengths against English.
- `tests/` — Vitest component tests using `@solidjs/testing-library`.

## Development Commands

Run `pnpm run dev:landing` from the repository root and open [localhost:5177](http://localhost:5177).
From `landing/`, use `pnpm test`, `pnpm lint`, `pnpm typecheck` and `pnpm fmt` to check changes. `pnpm build` writes the production site to `dist/`, and `pnpm deploy` publishes it to Cloudflare Workers Static Assets via `cf` (`cloudflare.config.ts`).
