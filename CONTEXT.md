# Sho'ma Project Context

## Overview

Sho'ma is a remote-control platform for the League of Legends client. It consists of a mobile-first web UI (**Loom**), a desktop bridge (**Conduit**), and a relay server (**Leyline**).

## Architecture & Monorepo Structure

The project is a pnpm monorepo with the following structure:

- `loom/`: Next-gen mobile web UI (React 19 + TanStack Router + StyleX).
- `leyline/`: Next-gen relay server (Elysia + Bun + Effect-TS).
- `conduit/`: Next-gen desktop bridge (native Rust: NSH + Tao).
- `packages/`:
  - `protocol-contract/`: Shared protocol types and constants.
  - `ui/`: The redesign's design system (`@shoma/ui`, StyleX on Base UI).
  - `design-system/`: Legacy UI primitives and tokens (Tailwind), without users since conduit is native.
- `legacy/`: Stale versions of the web UI, relay server, and desktop bridge.

## Loom (Next-gen UI)

Loom has undergone a significant structural refactor to a domain-driven architecture.

### Directory Structure

- `src/features/`: Domain-driven feature folders (e.g., `lobby`, `champ-select`, `social`).
  - Each feature folder typically contains `components/`, `hooks/`, `utils/`, and `types/`.
- `src/core/`: Cross-cutting runtime modules (e.g., `relay`, `lcu`, `state`, `http`).
- `src/routes/`: TanStack Router file-based routes.
  - Private route helpers and components are prefixed with `-`.
- `src/components/`: The app shell (layout), logo and PWA update prompt; UI primitives come from `@shoma/ui`.
- `src/lib/`: Shared utilities (asset-resolver, fuzzy-search, normalizers).

### File Conventions

- **Suffixes:** Supporting files use explicit suffixes:
  - `-types.ts`: TypeScript interfaces and types.
  - `-utils.ts`: Pure utility functions.
- **Naming:** All files and directories use `kebab-case` (except for specific router files like `__root.tsx`).

## Tooling & Conventions

### Package Management

- **pnpm:** The project uses `pnpm@12.29.0`.

### Build & Linting

- **Vite+ (vite-plus):** A unified toolchain for build, lint, and format.
- **Linter:** `oxlint` via vite-plus, with ESLint-compatible JS plugins (no ESLint).
- **Formatter:** `oxfmt` (via `vite-plus fmt`).

### Testing

- **Vitest:** The primary test runner for `loom`.
- **Bun Test:** Used for `leyline`, `packages/*` and `scripts/`. `conduit` uses `cargo test`.
- **Playwright:** Used for E2E testing in `loom` (`*.pw.ts`).
- **LCU schema contracts:** loom parsers declare `*SchemaContract` types against the generated `LCUTypes` (@hasagi/types); `tsc` fails when a client patch renames or retypes a field we read.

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
- `pnpm run lint`: Run linter across all workspaces.
- `pnpm run fmt`: Format code across all workspaces.
- `pnpm run test`: Run tests across all workspaces.
