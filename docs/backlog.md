# Backlog

Active product roadmap and deferred technical debt for Sho'ma. Ordered by priority within each section.
Updated: 2026-12-31.

## Product / Next Milestones

### 1. Expand multi-language catalogs (`landing/`, `loom/`, `conduit/`)

The extensible multi-locale infrastructure is live across all three apps (`docs/i18n.md`), with English and Spanish complete and Loom game data decoupled from LCU locale. Pending: add the next wave of translations (e.g. `pt-BR`, `fr`, `de`, `ko`, `ja`) following the checklist in `docs/i18n.md`.

### 2. Lobby avatar frames (`loom/`)

Re-evaluate how to display prestige and ranked frames (`prestigeCrestBorderLevel` / regalia) in `loom/src/screens/lobby/components/lobby-party.tsx` without overlapping neighboring carousel avatars or pushing summoner names down.

## Validation & Technical Debt

### 3. Champ-select post-rewrite validation

Validate remaining real-client flows in Loom:

- Champion Cards choice flow (`subset-champion-list` read path is wired; verify the card CHOICE mutation on a live client).
- Skin / summoner spell `my-selection` PATCH.
- ARAM bench swap.

Capture with `pnpm run sim:capture` if anything misbehaves.

### 4. Remaining minor dependency hygiene

- Track upstream updates for remaining open Dependabot advisories (`rustls-webpki` in `conduit/Cargo.lock`, plus transitive dev/build advisories in `pnpm-lock.yaml`).
- Audit and remove the unused `irelia` dependency warning in `conduit/Cargo.toml` if no longer referenced on any target.

### 5. De-slop tier medium-risk (needs caller analysis per case)

- **Leyline service shapes** (single-implementation interfaces):
  `DatabaseServiceShape` (`leyline/src/core/database/database-service.ts`),
  `RealtimeServiceShape` / `RealtimeStateServiceShape` (`leyline/src/core/realtime/`),
  `LoggerServiceShape` (`leyline/src/core/logger/logger-utils.ts`),
  `ConfigServiceShape` (`leyline/src/core/config/config-types.ts`).
  These are `Context.Service` type params — verify Effect typing still works before removal.
- **session-store composition** (`loom/src/core/state/session-store.ts`): custom
  `ConnectionSessionStore` / `RuntimeSessionStore` wrapper (~30–70 LOC). Persisted-store behavior is pinned by `persisted-store-behavior-test.ts`.
- **Loom hook memos**: `use-lobby.ts` (descriptor/viewModel memos), `use-social-lcu.ts`,
  `use-chat-lcu.ts`, `social-panel` derivations. Each needs reference-identity analysis before removal.

### 6. RelayClient class remains 380 LOC (accepted, documented)

`loom/src/core/relay/relay-client.ts` after satellite extraction. Splitting the handshake (`#sendIdentity`, `#handleSecretResponse`, `#handleRelayPayload`) requires extracting `#sharedKey` / `#isEncrypted` from instance state — only attempt with characterization tests first; otherwise accept as cohesive.

### 7. Oversized test files (optional)

`loom/src/features/lobby/view-model/lobby-view-model-test.ts` and
`loom/src/features/lobby/components/lobby-creation-content-utils-test.ts`. Split by `describe` block if they keep growing.

### 8. Local Git cleanup

- Review and drop old local branches if no longer needed: `prototype/landing`, `pc/stash-prototype-sheets`.
- Review and drop 2 old stashes (`cb07c83`, `5fcfce0`).
