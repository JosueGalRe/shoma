# Conduit

Conduit is Sho'ma's native desktop bridge for Windows and macOS. It watches the League client's lockfile, asks you to approve new devices and forwards requests from Loom to the local League Client Update (LCU) API.

## First install

Windows and macOS may warn you that they can't verify the publisher. We don't yet sign the installers with paid code-signing certificates. Only proceed if you trust the [official release](https://github.com/JosueGalRe/shoma/releases/latest).

- **Windows (SmartScreen):** Select **More info → Run anyway**.
- **macOS 14+ (Gatekeeper):** Move Shoma Conduit to Applications and try opening it once. Go to **System Settings → Privacy & Security → Open Anyway**. Alternatively, remove the quarantine flag for this app in Terminal: `xattr -dr com.apple.quarantine "/Applications/Shoma Conduit.app"`

The [updater](src/updater/) verifies each automatic update's Minisign signature before installation. You can [review the MIT-licensed source](src/) and [build the packages](#building-packages) from the release tag.

## Technology Stack

- **Desktop:** Rust, with an NSH window on Tao's event loop. No webview.
- **LCU:** Conduit lists [Irelia](https://github.com/AlsoSylv/Irelia) as a desktop dependency. Its own `LcuHttpClient` and `LcuWebSocketClient` handle live traffic using `reqwest` and `tokio-tungstenite`.
- **Relay:** The WebSocket client connects to Leyline. Each approved device has an end-to-end encrypted session with Conduit.

## Directory Structure

- `Cargo.toml` — Crate version, dependencies and features
- `src/` — Connection lifecycle (`manager.rs`), LCU clients (`lcu/`), relay (`rift/`) and encrypted sessions (`mobile/`)
- `src/native/` and `src/desktop/` — Window, event loop and system tray
- `tests/` — Integration, desktop and updater tests
- `nsis/` — Windows installer scripts
- `icons/` — App and tray icons

## Development Commands

Run these from the repository root. Use an isolated VM for the app and full test suite: the app uses the current user's stored data, and some tests open windows or launch system processes.

| Command                                  | Equivalent from `conduit/`           |
| ---------------------------------------- | ------------------------------------ |
| `pnpm --filter @shoma/conduit dev`       | `cargo run --`                       |
| `pnpm --filter @shoma/conduit typecheck` | `cargo check --locked --all-targets` |
| `pnpm --filter @shoma/conduit test`      | `cargo test --locked`                |

### Local pairing

For a single-machine setup, use the [root quick start](../README.md#quick-start). If Loom points to another relay, set these values in `loom/.env.local` before starting it:

```dotenv
VITE_LEYLINE_HTTP_BASE_URL=http://localhost:51001
VITE_LEYLINE_WS_BASE_URL=ws://localhost:51001
```

To override Conduit's URLs explicitly, run this from `conduit/`:

```bash
cargo run -- --leyline-http-url http://localhost:51001 --leyline-ws-url ws://localhost:51001/conduit --loom-web-url http://localhost:5176
```

The QR code opens Loom on the phone, where `localhost` points to the phone itself. Use a reachable HTTPS URL for Loom and HTTPS/WSS for Leyline, or see [Pairing URLs](./AGENTS.md#pairing-urls) for Android port forwarding.

### Building packages

From `conduit/`, `cargo build --release --locked` compiles the executable. From the repository root, `pnpm --filter @shoma/conduit build` also creates unsigned packages under `conduit/target/release/bundle/` on supported systems.

- **macOS arm64:** Install Xcode or its command line tools.
- **Windows x64:** Install Visual C++ build tools, `7z` and PowerShell 7. Follow the [NSIS setup instructions](./AGENTS.md#native-window-nsh) before packaging.
- **Linux:** Only the core builds. Ubuntu needs `libssl-dev` and `pkg-config`.

## Documentation

- [Development and testing rules](./AGENTS.md)
- [Updater smoke test](./UPDATER_SMOKE_TEST.md)
- [Sho'ma README](../README.md)
