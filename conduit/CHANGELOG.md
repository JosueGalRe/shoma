# Changelog

All notable changes to Sho'ma Conduit are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] — 2027-01-02

- macOS 14 or later is required. If you use macOS 13 or earlier, stay on Conduit 0.3.0.

### Added

- feat(conduit): add ko, ja, zh-TW, ru locales and full latin-ext/cyrillic fonts (4625fa2)
- feat(conduit): add pt-BR, fr, de, it, pl, and tr locales (92a57a3)

### Maintenance

- chore(conduit): update legacy Rift log messages to Leyline (08ef92a)
- docs: remove obsolete migration docs and update references (d691012)
- chore(conduit): remove unused irelia dependency (0b28470)

## [0.4.3] — 2026-12-31

- macOS 14 or later is required. If you use macOS 13 or earlier, stay on Conduit 0.3.0.

### Maintenance

- chore(conduit-deps): bump tray-icon from 0.27.0 to 0.29.0 in /conduit (#23) (bd12825)
- chore(conduit-deps): bump rqrr from 0.9.3 to 0.11.0 in /conduit (#24) (af746de)
- chore(conduit): upgrade nsh crates from 0.10.1 to 0.12.0 (7b58a8c)
- chore(conduit-deps): bump the cargo-updates group (#14) (53037b3)
- chore(ci): bump the github-actions group with 3 updates (#13) (fd0a6ed)

## [0.4.2] — 2026-12-31

- macOS 14 or later is required. If you use macOS 13 or earlier, stay on Conduit 0.3.0.

### Fixed

- fix(conduit): include conduit packaging scripts and workflows in release changelog filter (7d2fa09)
- fix(conduit): read tray quit labels from Fluent catalogs in Windows packaging test (b18daa4)

## [0.4.1] — 2026-12-31

- macOS 14 or later is required. If you use macOS 13 or earlier, stay on Conduit 0.3.0.

### Added

- feat(i18n): prepare extensible multi-locale infrastructure across landing, loom, and conduit (5342a0d)
- feat(conduit): embed English and Spanish UI copy in Fluent catalogs (b498740)

### Changed

- refactor(conduit): move the Rust crate to the package root and trim obsolete packaging assets (23a61b8)

### Maintenance

- docs: refresh project setup and package guides (e5d7617)

## [0.4.0] — 2026-12-29

- macOS 14 or later is required. If you use macOS 13 or earlier, stay on Conduit 0.3.0.

### Added

- feat(conduit): make and sign the packages without Tauri's CLI (55400b4)
- feat(conduit): replace Tauri and the web frontend with the native window (b707776)
- feat(conduit): refuse a Windows older than 10 1809 in the native installer (a30dd9b)
- feat(conduit): check the finished packages with the updater itself before a release is published `release_preflight` takes a tag and the directory with the two packages and `latest.json`, and fails unless Conduit's own updater would take both: same `latest.json`, same signature check, and the key and the version built in. There's no way around the key. (d848ec4)
- feat(conduit): run --nsh without Tauri or a webview (f72165c)
- feat(conduit): run without Tauri or a webview with --tao, only in QA's builds (72dfbd4)
- feat(conduit): find, verify and install updates with --nsh without Tauri's updater (96ffee9)
- feat(conduit): keep the language and the dismissed update in preferences.json (67c0f8f)
- feat(conduit): find, install and restart for updates in the native window with --nsh (10d0de6)
- feat(conduit): show the settings and the linked devices in the native window with --nsh (46daf2e)
- feat(conduit): ask to approve a device in the native window with --nsh (fb0b062)
- feat(conduit): add an opt-in NSH main window for macOS and Windows (69efbd6)

### Fixed

- fix(conduit): isolate release tests and link to failed runs (6ab8ffa)
- fix(conduit): hide what a dialog covers from macOS's accessibility tree (c129b75)
- fix(conduit): refuse a release matrix whose values aren't text (48d62aa)
- fix(conduit): follow only the jobs that publish a release (4195875)
- fix(conduit): check a release against the packages the updater installs (3e493df)
- fix(conduit): take a closed socket for a Conduit that has ended when macOS answers EINVAL (224ef0b)
- fix(conduit): keep the QA fixtures out of the user's data and of signed builds (c29a2a6)
- fix(conduit): install an update only over Conduit's own app, checked again after the download (d08726f)
- fix(conduit): replace the devices file whole and end the session of a device revoked while it pairs (86be5cd)
- fix(conduit): refresh the open device list when a phone is approved (2e76fad)
- fix(conduit): end a device approval as soon as its phone leaves or the relay closes (3c1e78a)
- fix(conduit): expire approvals on disconnect and queue requests until the webview listens (c3839c8)
- fix(conduit): keep the pairing code and retries tied to the current relay connection (892745f)

### Changed

- perf(conduit): optimize the release across crates and strip its symbols (14d517f)
- refactor(conduit): write the resources of the Windows executable without tauri-winres (57ce8ba)
- refactor(conduit): run the fixtures in the window and event loop of --nsh (d18b84b)
- refactor(conduit): run the native window without Tauri's types, behind the traits App and Window (f227d51)
- refactor(conduit): run the connection without Tauri, behind a small host interface (a1c3a1b)

### Maintenance

- docs(conduit): note where Windows updates are installed (4eb98f5)
- ci(conduit): try in `main` the Windows installer made without Tauri's CLI (6cfbeb2)
- ci(conduit): try in `main` the macOS packages made without Tauri's CLI (830dbb2)
- ci(conduit): make the native packages on main and check them (83d6e6f)
- ci(conduit): build and test the native window on macOS and Windows (52e88e3)
- docs(conduit): document the host without Tauri, its single instance and which tests need a guest (1414cc9)
- docs(conduit): document the native updates and what may be replaced by one (5bb07e5)
- docs(conduit): document the native settings and linked devices and where the AppKit tests run (ebee499)
- test(conduit): cover the native dialogs' focus with AppKit, only on request in a macOS guest (9c74c3d)
- docs(conduit): document device approvals in the native window (fd07fde)
- docs(conduit): document the native window, pairing URLs and test isolation (842c00c)
- chore(conduit): update Rust dependencies and bump windows-sys to 0.101 (d7e5bf0)
- chore(deps): update npm dependencies, pnpm and bun runtime (bdf4ec9)
- chore(lint): turn on the React Compiler rules and control-has-associated-label; effects that only mirrored props into state now derive in render (relay client, connect code, champ select overrides), the countdown expires from its tick, and the tests read their hooks from an effect (0fbc3fc)

### Other

- style(conduit): wrap the imports of the fixtures as rustfmt does (c17d41b)

### Updating

- On Windows, Conduit updates in the folder where you installed it.

## [0.3.0] — 2026-11-17

### Added

- feat(loom): connection lost from the Figma, a session that stays and comes back by itself (d477d0b)

### Fixed

- fix(scripts): require the macOS updater's .app.tar.gz.sig, not a .dmg.sig Tauri never makes (2923bac)

## [0.2.2] — 2026-11-15

### Fixed

- fix(conduit): find the League process natively instead of through a hidden PowerShell (79f1a77)
- fix(scripts): treat empty job conclusion as pending in release watch (a05e60f)

### Maintenance

- docs(conduit): note what gets Conduit flagged by Defender and where to look (7366a2e)
- build: integrate StyleX in loom and conduit (826f431)
- chore(conduit): update rsa to 0.10, rand to 0.10 and sha1 to 0.11 (3125b0d)
- chore(conduit): update dirs to 7 (027d851)
- chore(conduit): cargo update (bb4107c)
- chore(deps): update npm dependencies (02ae03e)
- chore(lint): drop react-doctor for oxlint-native rules, remove dead deps (4d810f7)
- build(ts): migrate to TypeScript 7 with @effect/tsgo (a966a9a)
- build(deps): update dependencies across the workspace (1b4a29c)
- ci(conduit): run frontend and rust tests in ci job (f9e7405)

### Other

- style(loom,conduit): type-only re-exports and sorted style keys (c6790e9)

## [0.2.1] — 2026-08-01

### Fixed

- fix(conduit): use design-system ScrollArea in settings panel (24e57b3)
- fix(conduit): restore bright text color on previously-broken muted refs (0c2b638)
- fix(conduit): restore mono and display fonts via design-system utilities (65e9772)

### Other

- style(conduit): format release changelog with oxfmt (53cfb9b)

## [0.2.0] — 2026-08-01

### Added

- feat(conduit): internationalize update prompt, error toast, and title bar (d36b0a3)

### Fixed

- fix(conduit): point muted color refs at defined design token (3f09f26)
- fix(conduit): restore settings back button sizing with utilities (e6396bb)
- fix(conduit): drop undefined class from error-toast styles (d20ca84)
- fix(conduit): satisfy updated lint rules in ui components (e4c557a)
- fix(conduit): poll for GitHub Actions run after tag push (070cd82)

### Changed

- refactor(conduit): split use-i18n into hook, types, and utils modules (728f1ab)
- refactor(conduit): group components by domain into subdirectories (831c996)
- refactor(conduit): extract use-i18n and group hooks under hooks directory (b826928)
- refactor(conduit): extract connection event wiring into use-connection-events hook (6f9e4a8)
- refactor(conduit): extract device approval flow into use-device-approval hook (48ac053)
- refactor(conduit): extract updater logic from app into use-updater hook (5ef1667)
- refactor(conduit): extract component prop types to dedicated types files (401dc8d)
- refactor(conduit): remove migrated classes from style.css (686800f)
- refactor(conduit): migrate app shell to tailwind utilities (e3ba4d3)
- refactor(conduit): migrate settings-panel to tailwind utilities (0d08266)
- refactor(conduit): remove migrated classes from style.css (223a35f)
- refactor(conduit): migrate error-toast to tailwind utilities (a82e63e)
- refactor(conduit): migrate device-approval-modal to tailwind utilities (b9cdf03)
- refactor(conduit): migrate title-bar to tailwind utilities (aca8056)
- refactor(conduit): remove migrated access-code classes from style.css (7855667)
- refactor(conduit): migrate access-code-section to tailwind utilities (a005a76)
- refactor(conduit): migrate access-code-display to tailwind utilities (9a4639e)
- refactor(conduit): migrate generating-state to tailwind utilities (ca9bdbf)
- refactor(conduit): migrate pill-status to tailwind utilities (e447f26)
- refactor(conduit): migrate retry-button to tailwind utilities (e1be1a1)
- refactor(conduit): drop unnecessary memo hooks in prompt, retry, settings components (a2e7866)

### Maintenance

- docs(conduit): sync AGENTS.md with new frontend structure (0d7bc52)
- chore(conduit): bump rust majors and drop unused pkcs8/pem deps (540d4e5)
- chore(conduit): bump rust dependencies within semver ranges (1af19dc)
- chore(deps): bump workspace dependencies and pin vite-plus to 0.2.6 (c9b5979)

### Other

- style(conduit): clean orphaned type imports after extraction (77550f3)
- style(conduit): fix oxfmt violations failing CI vp check (f29d829)

## [0.1.17] — 2026-05-30

### Added

- feat(conduit): add release automation skill and tooling (3538a30)

### Fixed

- fix(conduit): stricter AGENTS.md filter and regression test (051e7c5)
- fix(conduit): enforce updater URL suffixes, fix AGENTS.md filter, add poll delay (cdca183)

## [0.1.16] — 2026-05-30

### Added

- **Configurable Loom web URL for QR codes** — Conduit now supports a `LOOM_WEB_URL` environment variable (and `--loom-web-url` CLI flag) to specify the URL encoded in access-code QR codes. This allows the QR code to point to the web deployment (`https://app.shoma.lol`) while the API connection continues to use the relay URL (`https://api.shoma.lol`). The variable uses the same resolution chain as hub URLs: CLI arg → env → `.env` file → compile-time → default (`http://localhost:5176`).

## [0.1.15] — 2026-05-29

### Added

- **Exponential backoff reconnect** — Instead of retrying every 5 seconds, Conduit now uses exponential backoff with jitter after connection failures: 5s, 10s, 20s, 40s, then capped at 60s. This reduces unnecessary load on both the relay and the League Client.
- **Debounced retry button** — A "Retry Now" button appears when Conduit encounters a connection error or is actively retrying. It is debounced (3s cooldown) to prevent accidental spam-clicking. The current retry attempt count is shown as a badge.
- **Window focus on device approval** — When a mobile device requests connection approval, the Conduit window automatically shows and focuses so the user doesn't miss the prompt.
- **Reconnect now command** — Added a `reconnect_now` Tauri command that bypasses the backoff delay and resets the attempt counter to zero, used by the retry button.

### Fixed

- **Invalid Date in update prompt** — The update prompt now validates the release date before formatting. If the date is missing or unparseable, the field is hidden instead of displaying "Invalid Date".

## [0.1.14] — 2025-04-02

### Added

- Cross-platform desktop bridge with Tauri v2.
- League Client lockfile detection and LCU proxy.
- Encrypted mobile session relay through Leyline.
- Device approval flow with custom modal dialog.
- System tray integration with show/quit actions.
- Auto-startup support (macOS LaunchAgent).
- QR code and access code display for mobile pairing.
- Settings panel with language switcher and device revocation.
- Daily background update checks.
