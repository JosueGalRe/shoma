# Loom

Loom is Sho'ma's mobile web app. It lets you control the League of Legends client from the lobby through champ select.

## Technology Stack

- **Framework:** SolidJS 2 (`solid-js` + `@solidjs/web`)
- **Navigation:** Internal history-backed state machine (`src/core/navigation/`)
- **Styling:** StyleX + `@shoma/ui` (Kobalte 2)
- **Build Tool:** Vite (via `vite-plus`)
- **State Management:** Solid signal stores (`createSolidStore` / `createPersistedStore`)
- **Data Fetching:** TanStack Query (non-suspending Solid 2 adapter in `src/core/query.ts`)
- **Validation:** Valibot
- **Type Checking:** `tsrs`

## Directory Structure

- `src/features/` — Domain-driven feature modules (e.g., lobby, champ-select)
- `src/components/` — Shared UI components and primitives
- `src/core/` — Cross-cutting runtime logic (relay, LCU parsers, navigation, query adapter, stores)
- `src/screens/` — Lazy screen entrypoints and the connected shell
- `src/lib/` — Shared utilities and helper functions
- `src/sim/` — Simulated League client for local development
- `src/ui-kit/` — Component catalog for `@shoma/ui`

## Development Commands

Run these commands from the `loom/` directory:

- `pnpm dev --host localhost --port 5176 --strictPort` — Start the dev server at the URL Conduit expects
- `pnpm build` — Create a production build
- `pnpm typecheck` — Check app and test types with `tsrs`
- `pnpm lint` — Lint the source code
- `pnpm test` — Run Vitest unit and integration tests
- `pnpm fmt` — Check code formatting

Open [the simulator](http://localhost:5176/?sim) to work without the relay or [the UI catalog](http://localhost:5176/ui-kit.html) to inspect components. See [simulator setup](../README.md#simulate-a-league-client) for game data.

## Testing Conventions

- **Suffix:** Use `-test.ts` or `-test.tsx` for Vitest and `*.pw.ts` for Playwright browser tests in `tests/e2e/`.
- **Colocation:** Pure libraries and utilities should have tests colocated with the source.
- **Broader Tests:** Use `tests/unit/` and `tests/integration/` for tests that span multiple modules or require complex setup.

## Documentation

- [Architecture Details](./context.md) — Deep dive into Loom's design and patterns.
- [Test layout](./tests/README.md) — Where to put unit, integration and browser tests.
- [Agent Rules](./AGENTS.md) — Guidelines and context for AI agents working on this package.

For information about the overall Sho'ma project, see the [root README](../README.md).
