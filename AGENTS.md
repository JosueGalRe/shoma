# PROJECT KNOWLEDGE BASE

**Generated:** 2026-05-25
**Commit:** 0b2abc87
**Branch:** main

## OVERVIEW

Sho'ma is a remote-control platform for the League of Legends client. This monorepo contains active next-gen packages (`loom`, `leyline`, `conduit`) alongside legacy copies (`legacy/web`, `legacy/rift`, `legacy/conduit`) plus shared packages (`protocol-contract`, `ui`).

## STRUCTURE

```
.
├── loom/                # Next-gen mobile web UI (SolidJS 2 + Vite+ + StyleX)
├── leyline/             # Next-gen relay server (Elysia + Bun + Effect-TS)
├── conduit/             # Next-gen desktop bridge (native Rust: NSH + Tao)
├── packages/
│   ├── protocol-contract/  # Shared protocol types/constants
│   └── ui/                 # Design system: SolidJS 2 + Kobalte 2 + StyleX tokens from the Figma
├── legacy/
│   ├── web/             # Legacy Vue 2 mobile UI
│   ├── rift/            # Legacy Node/Express relay server
│   └── conduit/         # C# .NET Framework WPF desktop bridge
└── docs/                # Migration docs and guides
```

## WHERE TO LOOK

| Task                     | Location                          | Notes                                                |
| ------------------------ | --------------------------------- | ---------------------------------------------------- |
| Mobile UI (current)      | `loom/src/`                       | SolidJS 2, internal navigation state machine, StyleX |
| Mobile UI (legacy)       | `legacy/web/src/`                 | Vue 2 + Stylus, still functional                     |
| Relay server (current)   | `leyline/src/`                    | Elysia, Bun native test runner                       |
| Relay server (legacy)    | `legacy/rift/src/`                | Express + ws + SQLite                                |
| Desktop bridge (current) | `conduit/src-tauri/src/`          | Native Rust: NSH window on Tao, no webview           |
| Desktop bridge (legacy)  | `legacy/conduit/`                 | C# .NET Framework 4.6.1 WPF                          |
| Shared protocol          | `packages/protocol-contract/src/` | Referenced via `@shoma/protocol-contract`            |
| Design system            | `packages/ui/src/`                | `@shoma/ui` (Solid 2 + Kobalte 2); `tokens/*.stylex` |
| Figma reference          | `design/figma/`                   | Local only, not in git; read its README first        |
| Build scripts            | Root `package.json`               | pnpm workspace filters                               |
| End-to-end flow docs     | `CODEBASE_SUMMARY.md`             | 274-line architecture reference                      |

## TOOLCHAIN

### vite-plus (`vp`)

This repo uses `vite-plus` (aliased as `vp`), a unified toolchain that wraps Vite, Oxlint, Oxfmt, and Rolldown. `pnpm-workspace.yaml` overrides `vite@*` to the matching `@voidzero-dev/vite-plus-core` and pins `vitest@*` to the version Vite+ bundles; bump both together with `vite-plus`.

- `vp dev` — start dev server
- `vp build` — production build
- `vp check` — typecheck + lint + format check
- `vp lint` — run oxlint
- `vp fmt` — run oxfmt (or `vp fmt --check`)

These commands are used in `loom/`; `conduit/` only uses `vp fmt`, for its JSON and Markdown. `leyline/` does not use `vp`; it runs `bun` directly.

### Package Manager

- **pnpm:** `pnpm@12.29.0` (from `packageManager`) is required.
- **Workspace catalog:** Shared dependency versions are pinned in `pnpm-workspace.yaml` under the `catalog:` field.

## CONVENTIONS

- **Formatter:** `oxfmt` (no Prettier). Config lives in `vite.fmt.ts`.
  - No semicolons, single quotes, printWidth 128, arrowParens always, trailingComma all.
- **Linter:** Oxlint through vite-plus. Config lives in `vite.lint.ts`; ESLint-compatible plugins load via `jsPlugins` (no ESLint), including `@stylexjs/eslint-plugin` and `eslint-plugin-solid` (Solid reactivity/JSX rules). A11y rules are oxlint-native (`jsx-a11y`).
- **TS baseline:** `strict`, `moduleResolution: Bundler`, `target: ES2022`, `isolatedModules`, `noEmit`
- **Legacy code:** `legacy/web/` and `legacy/rift/` are excluded from modern lint/format configs
- **Component structure:** 1 component per file. Exception: design-system compound components (shadcn-style, e.g. `card.tsx`, `alert.tsx`) keep their related sub-components in one file.
- **File suffixes:** Use `-types.ts`, `-utils.ts`, and `-styles.ts` for supporting files that accompany a primary module. Primary modules that _are_ the types/utils module keep plain names (e.g. `core/types/branded.ts`, `http-decoders.ts`).
- **Styling:** StyleX with `@shoma/ui` (loom). Conduit is native on Windows and macOS with NSH (https://nsh.dev), without web code (see `conduit/AGENTS.md`).
- **Imports:** Always use `import type` for type-only imports.
- **Control flow:** Curly braces are required for all blocks (if, while, etc.).

## ANTI-PATTERNS (THIS PROJECT)

- **Type safety:** No `any` (use `unknown` or specific types). No `as SomeType` assertions (`as const` is fine).
- **Complexity:** No nested ternaries.
- `unicorn/filename-case`: kebab-case required (except `vite-env` and screen-local files prefixed with `-`, e.g. `-route-component.tsx`, `-utils.ts`)
- Solid reactivity lint rules (`solid/*`) are enforced: never destructure component `props`, never pass raw functions to `createSignal`, and wrap untracked reads in effect callbacks with `untrack(...)` (or move them into the effect's compute function)

## COMMANDS

```bash
# Dev
pnpm run dev:loom    # :5176
pnpm run dev:leyline # :51001
pnpm run dev:conduit # cargo run

# Build all workspaces
pnpm run build

# Test all workspaces
pnpm run test

# Lint / format
pnpm run lint       # oxlint (vp lint)
pnpm run fmt        # oxfmt
pnpm run fmt:check

# Type check
pnpm run typecheck

# Simulated League client for loom (see loom/AGENTS.md)
pnpm run sim:capture -- [ssh options] user@host  # captures → loom/.sim/captures.json
# then http://localhost:5176/?sim

# Agent knowledge base update
pnpm run agents:update  # NOTE: currently a placeholder script
```

### Per-Package Commands

**loom:**

```bash
pnpm --filter @shoma/loom dev        # vp dev
pnpm --filter @shoma/loom build      # tsrs + vp build
pnpm --filter @shoma/loom typecheck  # tsrs -p tsconfig.build.json --noEmit --fast
pnpm --filter @shoma/loom lint       # vp lint --max-warnings=0
pnpm --filter @shoma/loom test       # vitest run
pnpm --filter @shoma/loom fmt        # vp fmt --check
```

**leyline:**

```bash
pnpm --filter @shoma/leyline dev       # bun --watch src/index.ts
pnpm --filter @shoma/leyline start     # bun src/index.ts
pnpm --filter @shoma/leyline build     # tsrs -p tsconfig.json
pnpm --filter @shoma/leyline typecheck # tsrs --noEmit --fast -p tsconfig.json
pnpm --filter @shoma/leyline test      # bun test
```

**conduit:**

```bash
pnpm --filter @shoma/conduit dev        # cargo run
pnpm --filter @shoma/conduit build      # compiles it and makes this computer's packages, unsigned (see conduit/AGENTS.md)
pnpm --filter @shoma/conduit build:windows-x64
pnpm --filter @shoma/conduit build:mac-arm64
pnpm --filter @shoma/conduit typecheck  # cargo check
pnpm --filter @shoma/conduit test       # cargo test; on Windows it opens windows, so only in a guest
```

## TESTING

| Package                      | Runner     | Config                         | Notes                                                                                                                                             |
| ---------------------------- | ---------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loom`                       | Vitest     | `loom/vitest.config.ts`        | `jsdom` env; `-test.ts` colocated next to source for pure helpers/hooks, `tests/unit\|integration/` for cross-module (see `loom/tests/README.md`) |
| `loom`                       | Playwright | `loom/playwright.config.ts`    | E2E tests in `tests/e2e/` with `*.pw.ts` suffix; viewport presets for mobile/tablet/desktop                                                       |
| `leyline`                    | Bun        | native `bun test`              | Tests in `tests/unit/`, `tests/integration/`                                                                                                      |
| `conduit`                    | Cargo      | `cargo test`                   | In `src-tauri/`: unit tests in `src/`, the rest in `tests/` (see `conduit/AGENTS.md`)                                                             |
| `packages/ui`                | Vitest     | `packages/ui/vitest.config.ts` | Solid 2 component tests in `tests/` (`*-test.tsx`)                                                                                                |
| `packages/protocol-contract` | Bun        | native `bun test`              | Flat `tests/` dir at package root (`*.test.ts`)                                                                                                   |

## CI / RELEASE

- **Conduit CI:** `.github/workflows/conduit.yml` builds on PR/push to `main`, releases on `conduit-v*` tags.
  - Release targets: `aarch64-apple-darwin` (macOS) and `x86_64-pc-windows-msvc` (Windows NSIS).
  - On Ubuntu it only has the core, which needs `libssl-dev`.
- **Loom on Vercel:** project `shoma` (root `loom`, https://app.shoma.lol). Production tracks the `prod` branch, so pushes to `main` only deploy Preview; promote with `git push origin main:prod`.
- **Legacy Travis CI:** `.travis.yml` is for the old web app only; ignore for modern packages.

## NOTES

- Root README is stale: it references the old monorepo layout.
- `packages/protocol-contract` exports TS source directly (`main`/`types` → `./src/index.ts`).
- StyleX: loom compiles it with `@stylexjs/unplugin`, first in the Vite plugin list (before `vite-plugin-solid`). Import with names (`import { attrs, create } from '@stylexjs/stylex'`); `import/no-namespace` stays on. Use `attrs(...)` (not `props(...)`) in Solid JSX so StyleX emits `class` rather than `className`. Dynamic styles must be `(x) => ({ ... })` (a block body fails the build), so `arrow-body-style` is off in `packages/ui` and `*-styles.ts`. The `stylex/*` lint rules come from `@stylexjs/eslint-plugin`.
- `packages/ui` also exports TS source; each app compiles it with its own StyleX + Solid plugins. Style components against the semantic `color` vars, not `palette`. StyleX only accepts `defineVars`/`defineConsts` as named exports of `.stylex.ts` files, so import tokens as `@shoma/ui/tokens/<name>.stylex`.
- StyleX in `vp dev`: a lazy screen chunk's new rules only reach the page after a reload once that chunk has been loaded, so reload before judging a layout that looks unstyled.
- `@shoma/ui` components: one per file in `packages/ui/src/components/<name>.tsx`, imported as `@shoma/ui/<name>`, built on Kobalte 2 (`@kobalte/core/<part>`) and SolidJS 2 (`solid-js` + `@solidjs/web`). `create` lives in the component file, not a `-styles.ts`: `stylex/no-unused` skips exported styles. Variant and size names follow the Figma component properties. Consumers override with a `style` prop typed `StyleXStyles`, never `class`/`className`. Hooks/helpers go in their own `packages/ui/src/<name>.ts` with an explicit `exports` entry (e.g. `@shoma/ui/use-toast`); the Vite dev server only picks up a new `exports` entry after a restart. Style Kobalte state attributes (`[data-selected]`, `[data-checked]`, `[data-disabled]`, `[data-pressed]`, `[data-expanded]`, `[data-closed]`) with StyleX `:is([data-...])` pseudo-selectors, or `when.ancestor('[data-...]')` / `when.descendant('[data-...]')` plus `defaultMarker()`. Kobalte's `Drawer.Content` omits `onCloseAutoFocus`, so `BottomSheet` captures `opener` via `createRenderEffect` outside `Drawer.Portal` and restores `finalFocus` (or `opener`) after Kobalte's double-rAF `afterPaint`.
- `ScrollArea` content is at least as wide as its min-content, so unbreakable text (`white-space: nowrap`, even with an ellipsis) widens the whole screen: let it break (`overflowWrap: 'anywhere'`).
- Art that loads (champion, spell, rune, skin icons) goes through `FadeImage` (`@shoma/ui/fade-image`), which fades it in once loaded; `Tile` and `RoundTile` already use it.
- Toasts (Figma "Snackbar"): the `ToastProvider` lives in the connected layout (`loom/src/routes/connected/-route-component.tsx`), 16px over the screens' bottom action (24px over Social's list), which each screen reports with `ref={screenFoot()}` from `loom/src/components/layout/toast-feet.ts`: give it to a new screen's footer, or the toasts cover it; screens call `useToast()` from `@shoma/ui/use-toast`. Its `image` replaces the type's icon and `buttons` (icon buttons that answer it) replace the close, which keeps the toast until answered (no timeout, no swipe): received invites (`ReceivedInvites`) are such toasts, one at a time, under any passing toast. A full-height sheet covers the screen's foot, so the toasts go down to the sheet's (`--toast-screen`, `coverScreenFoot`). While one shows, `--toast-height` is its height, and full-height sheets and every `ScrollArea` scroll that much further, so their last row ends above it; a screen that scrolls without one gives its content `marginBlockEnd: toast.room` (`@shoma/ui/tokens/toast.stylex`). The toasts move with a footer that grows or animates its height, and glide only to where it leaves them (`toast-foot.ts`).
- `@shoma/ui` overlays (`Modal`, `BottomSheet`, `ToastProvider`) portal into the nearest `OverlayContainer` (`@shoma/ui/overlay-container`), the body when there's none; give it a box that contains its fixed children (`contain: paint`) to keep them over one column. Bottom sheet titles are Heading 2 (23px), as every Figma sheet draws them.
- Icons: `<Icon name size />` from `@shoma/ui/icon`, the Figma UI KIT "Icons" frame (98:2949) plus `crown` and `search` as paths in `packages/ui/src/icon-paths.ts`, drawn in `currentColor` (zero lucide dependency). New icons: export the frame as SVG (Figma MCP `download_assets` with `svg`, one read) and add the paths moved to a `0 0 24 24` box.
- Dev catalog of `@shoma/ui`: `loom/ui-kit.html` (`pnpm run dev:loom`, then `/ui-kit.html`; the build only bundles `index.html`). One `*-showcase.tsx` per component (or per group the screens use together, like the form controls) in `loom/src/ui-kit/`, laid out like its Figma UI KIT frame (`design/figma/png/ui-kit/`).
- Client art in CommunityDragon's layout comes from netcup (`COMMUNITY_DRAGON_BASE_URL` = `https://api.shoma.lol/cdragon`): after each patch, with the client updated on pheonix, run `scripts/sync-client-assets.sh` (pulls the WADs, extracts them with CDTB, rsyncs to `/srv/shoma-assets`). nginx proxies misses to raw.communitydragon.org. Data Dragon stays direct. Challenge tokens (`assets/challenges/`) are excluded from the sync, so they always come through the proxy.
- How the client drives an LCU feature (which endpoint, body, button states) is in its plugin JS on CommunityDragon: `https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-<plugin>/global/default/rcp-fe-lol-<plugin>.js` (minified Ember; grep the path or a `tra.` key), with copy in `.../global/en_us/trans.json`. The party ready of Swift Play was found this way in `rcp-fe-lol-parties`.
- `pnpm run agents:update` is currently a placeholder; manual edits to `AGENTS.md` files are the source of truth.
- TypeScript typechecking uses `tsrs` (`@effect/tsgo` stays patched in `prepare` for Effect diagnostics).
- `leyline` tsconfig extends `tsconfig.base.json` but sets `rootDir: "../.."` and `outDir: "dist"`.

## Agent Skills

The following skills are available for this project. Agents should load relevant skills via `skill(name="...")` when working in the corresponding domain.

### Frontend (`loom`)

| Skill                            | When to Use                                                |
| -------------------------------- | ---------------------------------------------------------- |
| `react-patterns`                 | React 19 code, hooks, Server Components, Suspense, Actions |
| `tanstack-query-best-practices`  | Data fetching, caching, mutations, server state            |
| `tanstack-router-best-practices` | Routing, navigation, data loading                          |
| `zustand`                        | Store code, state management, slices                       |
| `vercel-react-best-practices`    | Performance optimization, bundle size, rendering           |
| `vercel-composition-patterns`    | Component design, compound components, render props        |
| `web-design-guidelines`          | UI/UX review, accessibility audit                          |

### Backend (`leyline`)

| Skill       | When to Use                                   |
| ----------- | --------------------------------------------- |
| `effect-ts` | Effect code, services, layers, error handling |

### General

| Skill                       | When to Use                                         |
| --------------------------- | --------------------------------------------------- |
| `diagnose`                  | Debugging bugs or performance regressions           |
| `tdd`                       | Test-first development, red-green-refactor          |
| `typescript-advanced-types` | Complex type logic, generics, mapped types          |
| `playwright`                | E2E testing, browser automation                     |
| `conduit-release`           | Conduit release automation and updater verification |

### Browser Automation

Use `agent-browser` for web automation. Run `agent-browser --help` for all commands.

Core workflow:

1. `agent-browser open <url>` - Navigate to page
2. `agent-browser snapshot -i` - Get interactive elements with refs (@e1, @e2)
3. `agent-browser click @e1` / `fill @e2 "text"` - Interact using refs
4. Re-snapshot after page changes

<!-- effect-solutions:start -->

## Effect Best Practices

**IMPORTANT:** Always consult effect-solutions before writing Effect code.

1. Run `effect-solutions list` to see available guides
2. Run `effect-solutions show <topic>...` for relevant patterns (supports multiple topics)
3. Search `~/.local/share/effect-solutions/effect` for real implementations

Topics: quick-start, project-setup, tsconfig, basics, services-and-layers, data-modeling, error-handling, config, testing, cli.

Never guess at Effect patterns - check the guide first.

## Local Effect Source

The Effect v4 repository is cloned to `~/.local/share/effect-solutions/effect` for reference.
Use this to explore APIs, find usage examples, and understand implementation
details when the documentation isn't enough.

<!-- effect-solutions:end -->
