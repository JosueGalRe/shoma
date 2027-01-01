# Sho'ma Project Context

## Overview

Sho'ma is a remote-control platform for the League of Legends client. It consists of a mobile-first web UI (**Loom**), a desktop bridge (**Conduit**), and a relay server (**Leyline**).

## Architecture & Monorepo Structure

The project is a pnpm monorepo with the following structure:

- `loom/`: Next-gen mobile web UI (SolidJS 2 + internal navigation state machine + StyleX).
- `leyline/`: Next-gen relay server (Elysia + Bun + Effect-TS).
- `conduit/`: Native Rust desktop bridge (NSH + Tao). The crate root is `conduit/`, with code in `conduit/src/` and integration tests in `conduit/tests/`.
- `packages/`:
  - `protocol-contract/`: Shared protocol types and constants.
  - `ui/`: The redesign's design system (`@shoma/ui`, SolidJS 2 + Kobalte 2 + StyleX).
- `legacy/`: Stale versions of the web UI, relay server, and desktop bridge.

## Loom (Next-gen UI)

Loom has undergone a significant structural refactor to a domain-driven architecture.

### Directory Structure

- `src/features/`: Domain-driven feature folders (e.g., `lobby`, `champ-select`, `social`).
  - Each feature folder typically contains `components/`, `hooks/`, `utils/`, and `types/`.
- `src/core/`: Cross-cutting runtime modules (`relay`, `lcu`, `navigation`, `state`, `http`, `query`).
- `src/screens/`: Lazy screen entrypoints and the connected shell, rendered by `src/app.tsx` using `src/core/navigation/`.
  - Screen-local helpers and components live in `components/` and `hooks/` folders beside each screen.
- `src/components/`: The app shell (layout), logo and PWA update prompt; UI primitives come from `@shoma/ui`.
- `src/lib/`: Shared utilities (asset-resolver, fuzzy-search, normalizers).

In champ select, Loom shows incoming position, pick order and champion swaps in a persistent snackbar so the player can keep picking. The modal confirms outgoing champion requests. Keep the swap kind with the id through the response; see `loom/AGENTS.md`.

### File Conventions

- **Suffixes:** Supporting files use explicit suffixes:
  - `-types.ts`: TypeScript interfaces and types.
  - `-utils.ts`: Pure utility functions.
- **Naming:** All files and directories use `kebab-case`.

## Tooling & Conventions

### Package Management

- **pnpm:** The project uses `pnpm@12.29.0`.

### Build & Linting

- **Vite+ (vite-plus):** A unified toolchain for build, lint, and format.
- **Linter:** `vp lint` uses the root `vite.lint.ts` for Loom, Leyline and shared packages.
- **Formatter:** `vp fmt` uses the root `vite.fmt.ts`.

### Testing

- **Vitest:** The primary test runner for `loom` and `packages/ui`.
- **Bun Test:** Used for `leyline`, `packages/protocol-contract` and `scripts/`. `conduit` uses `cargo test`.
- **Playwright:** Used for E2E testing in `loom` (`*.pw.ts`).
- **LCU schema contracts:** loom parsers declare `*SchemaContract` types against the generated `LCUTypes` (@hasagi/types); `tsrs` fails when a client patch renames or retypes a field we read.

### Key Lint Rules

- `typescript/no-explicit-any`: Disallows `any` (use `unknown` or specific types).
- `typescript/consistent-type-assertions: never`: Disallows `as Type` assertions.
- `unicorn/filename-case`: Enforces `kebab-case` for all files.
- `curly: all`: Requires curly braces for all control flow blocks.
- `no-nested-ternary`: Disallows nested ternary expressions.
- `typescript/consistent-type-imports`: Enforces `import type` for type-only imports.

## Development Commands

- `pnpm run dev:loom`: Start Loom dev server.
- `pnpm run dev:leyline`: Start Leyline dev server.
- `pnpm run lint`: Lint Loom, Leyline and shared packages with zero warnings allowed.
- `pnpm run fmt`: Format code across all workspaces.
- `pnpm run test`: Run tests across all workspaces.
