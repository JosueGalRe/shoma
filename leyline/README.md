# Leyline

Leyline registers Conduit and routes WebSocket messages between Conduit (`/conduit`) and Loom (`/mobile`). The two clients encrypt game data end to end, so Leyline never sees it in plaintext.

## Technology Stack

- **Runtime:** Bun
- **Framework:** Elysia (HTTP & WebSockets)
- **Logic & Error Handling:** Effect-TS
- **Database:** SQLite (via `bun:sqlite`)
- **Authentication:** JWT (via `jsonwebtoken`)
- **Logging:** Pino

## Directory Structure

- `src/index.ts` — Entry point: Elysia app setup and Effect runtime bootstrap
- `src/core/` — Core business logic and infrastructure
  - `auth.ts` — JWT signing and verification
  - `runtime.ts` — Service initialization and server lifecycle
  - `config/` — Environment variable handling
  - `database/` — SQLite storage and service layers
  - `http/` — HTTP route handlers and error mapping
  - `realtime/` — WebSocket relay logic and message schemas
  - `logger/` — Pino logger configuration
- `tests/` — Bun-native test suite
  - `unit/` — Isolated logic tests
  - `integration/` — End-to-end flow and WebSocket tests

## Development Commands

From `leyline/`, copy [`.env.example`](./.env.example) to `.env` and set `LEYLINE_JWT_SECRET` to a random secret. The relay defaults to port `51001` and stores registrations in `database.db`. Override them with `PORT` and `LEYLINE_DB_PATH`.

Run these commands from `leyline/`:

- `pnpm run dev` — Start the server with `bun --watch`
- `pnpm run start` — Run `src/index.ts` directly with Bun
- `pnpm run build` — Run `tsrs` with `tsconfig.json` (`noEmit` is inherited from the workspace)
- `pnpm run typecheck` — Run the fast `tsrs` type check
- `pnpm run test` — Run Bun unit and integration tests
- `pnpm run lint` — Check `src/` and `tests/` with the root `vp lint` configuration
- `pnpm run fmt` — Format `src/` and `tests/` with the root `vp fmt` configuration; append `--check` to avoid writing files

## Documentation

- [Deployment Guide](./DEPLOY.md) — Docker Compose and nginx on a self-hosted VPS.
- [Agent Rules](./AGENTS.md) — Guidelines and context for AI agents working on this package.

For information about the overall Sho'ma project, see the [root README](../README.md).
