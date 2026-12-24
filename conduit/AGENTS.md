# conduit KNOWLEDGE BASE

**Generated:** 2026-05-13

## OVERVIEW

Next-gen desktop bridge for Sho'ma. Tauri/Rust application that watches the League Client lockfile, connects to the LCU, and tunnels encrypted mobile sessions through `leyline`. Legacy version lives in `legacy/conduit/`.

## STRUCTURE

```
conduit/
├── src-tauri/
│   ├── src/
│   │   ├── main.rs           # Entry: Tauri builder + plugin registration
│   │   ├── lib.rs            # App library exports
│   │   ├── manager.rs        # Connection lifecycle orchestrator
│   │   ├── host.rs           # What the manager needs from the app, and Tauri's
│   │   ├── crypto.rs         # RSA keypair generation
│   │   ├── protocol.rs       # Mobile frame protocol
│   │   ├── persistence.rs    # Keys, token + approved-devices storage
│   │   ├── preferences.rs    # Language + dismissed update, in preferences.json
│   │   ├── tray.rs           # System tray + menu
│   │   ├── approvals.rs      # Device approvals waiting for an answer
│   │   ├── installation.rs   # Whether an update may replace what's running
│   │   ├── updates.rs        # Which update is on offer and how it goes, with --nsh
│   │   ├── updater/          # Finds, downloads, verifies and installs it, without Tauri
│   │   ├── registration.rs   # Relay credentials, one caller at a time
│   │   ├── webview_window.rs # Requests to the webview window, kept until it listens
│   │   ├── native/           # Main window in NSH (feature `nsh`, opt-in)
│   │   ├── lcu/
│   │   │   ├── lockfile.rs   # League client detection
│   │   │   ├── http.rs       # LCU HTTP proxy client
│   │   │   └── websocket.rs  # LCU WebSocket proxy client
│   │   ├── mobile/
│   │   │   ├── session.rs    # Per-device encrypted session
│   │   │   └── approval.rs   # Device approval dialog logic
│   │   └── rift/
│   │       ├── hub.rs        # Rift hub WebSocket client
│   │       └── mod.rs        # Rift module exports
│   ├── tests/
│   │   ├── close_menu.rs     # Menu bar of `--nsh` on macOS (AppKit, only in a macOS guest)
│   │   ├── keyboard_focus.rs # Keyboard focus of the native dialogs (AppKit, only in a macOS guest)
│   │   ├── integration.rs    # Rust integration tests
│   │   ├── native_window.rs  # NSH window, headless (feature `nsh-fixtures`)
│   │   └── signed_packages.rs # The updater's tests without Tauri, also for Windows (feature `nsh`)
│   └── Cargo.toml            # Rust deps + Tauri features
├── src/                      # Frontend (React + Vite + Tailwind v4)
│   ├── main.tsx              # Entry: the window, or only its preferences with --nsh
│   ├── native-settings.tsx   # What the hidden webview mounts with --nsh
│   ├── preferences.ts        # The webview's copy of the preferences, shared with the app
│   ├── app.tsx               # Composition root (reducer + hooks + JSX)
│   ├── app-utils.ts          # Reducer + connection-state helpers
│   ├── app-types.ts          # Shared app types
│   ├── hooks/                # use-i18n, use-updater, use-device-approval, use-connection-events
│   ├── components/           # access-code/, status/, overlays/, title-bar
│   └── i18n/                 # en.json, es.json
└── vite.config.ts
```

## WHERE TO LOOK

| Task                    | Location                          | Notes                                                               |
| ----------------------- | --------------------------------- | ------------------------------------------------------------------- |
| Connection lifecycle    | `src-tauri/src/manager.rs`        | Lockfile events create LCU HTTP/WebSocket clients and Rift sessions |
| LCU HTTP client         | `src-tauri/src/lcu/http.rs`       | Manual reqwest client using lockfile credentials                    |
| LCU WebSocket client    | `src-tauri/src/lcu/websocket.rs`  | Manual tungstenite client using lockfile credentials                |
| Lockfile watcher        | `src-tauri/src/lcu/lockfile.rs`   | Drives connect/reconnect lifecycle                                  |
| Mobile protocol session | `src-tauri/src/mobile/session.rs` | Encrypts/decrypts frames and proxies LCU requests                   |
| Crypto                  | `src-tauri/src/crypto.rs`         | RSA keypair generation for handshake                                |
| Tray                    | `src-tauri/src/tray.rs`           | System tray icon + context menu                                     |
| Frontend                | `src/app.tsx` + `src/hooks/`      | Composition root; Tauri events live in the hooks                    |
| Build config            | `src-tauri/tauri.conf.json`       | Window, bundle, and dev server settings                             |

## CONVENTIONS

- **LCU runtime:** use `LcuHttpClient` and `LcuWebSocketClient` from `lcu/http.rs` and `lcu/websocket.rs` for production LCU traffic. These use lockfile credentials directly.
- **Lockfile watcher:** `lcu/lockfile.rs` is active and drives the connect/reconnect lifecycle.
- **The connection knows no Tauri:** `manager.rs`, `approvals.rs` and what they use reach the app only through `host::Host` (events, notifications, the approval's window) and get their `Approvals` as an argument; `TauriHost` is the only implementation outside the tests. It's how Conduit leaves Tauri for a host of its own, so keep it that way. Commands and `native/` still take the manager from Tauri's state.
- **Verification:** run `cargo test` from `conduit/src-tauri` after Rust changes.
- **Tests and storage:** in unit tests `persistence` panics unless the test sets its own directory (`set_config_dir_override`). `tests/` links the library without that guard, so nothing there may store: it would write to the user's own `Shoma` directory (`dirs` ignores `XDG_CONFIG_HOME` on macOS and Windows).
- **Antivirus:** Conduit is unsigned, autostarts and takes remote commands, so Defender's ML watches it closely. Never spawn processes (PowerShell, `cmd`, `wmic`) from the lockfile poll: a hidden PowerShell every 2s got 0.2.1 quarantined as `Behavior:Win32/DefenseEvasion.A!ml`. Don't use `sysinfo` on Windows either: it opens every process, LSASS included, with `PROCESS_VM_READ`. `running_process_exe` in `lcu/lockfile.rs` uses a Toolhelp32 snapshot instead. To see what Defender saw, check the `Microsoft-Windows-Windows Defender/Operational` events (1116/1117) and `C:\ProgramData\Microsoft\Windows Defender\Support\MPLog-*.log` (UTF-16, timestamps in UTC; look for `tainted` and `DETECTIONEVENT`).
- **Windows-only code** isn't compiled by CI on `main` (Ubuntu only; Windows builds only on `conduit-v*` tags). Check it on a Windows machine before tagging.

## PREFERENCES

- `preferences.rs` has the language and the dismissed version in `preferences.json`, next to the other files of `persistence.rs`. Only what the user chose is there: without a value it's the system's language, and no version. The native window reads only this file.
- **The newest choice counts.** Each one has the moment it was made (`chosenAt` in the file), always later than the one it replaces, whatever the clock says. A tie goes to the file. Taking a choice from the other side keeps its moment, so being up to date never passes for choosing.
- The newest ones are also in memory (`PreferencesFile`), and count until Conduit ends even if they couldn't be stored. The next change or import that can be stored takes them along.
- The webview still has its own copy in `localStorage` (`conduit-language`, `conduit-dismissed-version`), which is never deleted, and next to each value its moment (`…-chosen`, with the value again, which tells what an older Conduit changed). `import_preferences` gives the app the whole copy, at the start and after each change, and answers with what counts, which the copy takes. So what fails to arrive goes with the next one. Without `--nsh` that happens before anything is mounted.
- Any use of `localStorage` may throw: go through `preferences.ts`, which keeps the choices in memory too.
- A file that can't be read is an error, and nothing is written over it. A damaged one is kept as `preferences.damaged-<uuid>` and counts as empty. A wrong value counts as none, and what this Conduit doesn't know stays.
- **When the webview goes** (decided 2026-12-24): who updates straight from 0.3.0 starts with the system's language and no dismissed version. Nothing has to read the old `localStorage`, neither a bridge version nor a webview. Who went through a version with this file keeps what it has. Delete `import`, its command and `native::preferences_imported` then.

## NATIVE WINDOW (NSH, OPT-IN)

The webview window is still the default. A build with the `nsh` feature also has the main window drawn with NSH, which opens with `--nsh`:

```bash
# from conduit/ (build the frontend first: the hidden webview still uses it)
pnpm exec vp build
cd src-tauri
cargo build --release --features custom-protocol,nsh
target/release/conduit --nsh
```

In development, against a local relay (`pnpm run dev:leyline`) and loom:

```bash
# from conduit/src-tauri/
cargo tauri dev --features nsh -- -- --nsh --leyline-http-url http://localhost:51001 --leyline-ws-url ws://localhost:51001/conduit --loom-web-url http://localhost:5176
```

`loom/.env` points loom at the production relay, so start it with `VITE_LEYLINE_HTTP_BASE_URL=http://localhost:51001 VITE_LEYLINE_WS_BASE_URL=ws://localhost:51001`. Either way Conduit uses the user's own stored data.

- `src-tauri/src/native/mod.rs` puts NSH's `AppView` in a Tauri window and forwards `ConnectionManager`'s events over a `HostChannel`; `state.rs` derives the screen from them. The view knows nothing of Tauri.
- The webview window stays loaded and never shows. It mounts `native-settings.tsx` instead of `app.tsx`, so it has neither the code nor the QR: it only gives the app its copy of the preferences (see above), and nothing waits for it. Without `--nsh`, Rust sends it requests through `webview_window::send`, which keeps them until React calls `webview_listening`; a plain `emit` before that is lost.
- Settings (`native/settings.rs`): the language goes to `preferences.rs` and comes back in `language` (`native::send_language`), even if it couldn't be stored: it counts until Conduit ends. "Check for updates" is Rust's (`updates.rs`), and `update-checked` always answers its attempt. Starting with the system is Rust's, with the same plugin as the webview: `autostart` always sends the state read after the change, which on Windows may not be the one asked for, without an error. Its entry has only `--autostart`, so what it starts is the webview window.
- Updates: `updates.rs` decides and holds the state; `updater/` finds, downloads, verifies and installs; `native/update.rs` only draws the `update` it's sent. What `updates.rs` needs from outside is the `System` trait, so the tests and the fixtures run the same logic without an installer. Its `App` is the only part with Tauri: the main thread, the window, the preferences, the approvals and the restart. Without `--nsh` the webview still does all of it on its own, with Tauri's updater.
  - `updater/` knows no Tauri; keep it that way. It's adapted from tauri-plugin-updater 2.14.1 (`updater/LICENSE_MIT`), only for what Conduit publishes: the `.app` in a `.app.tar.gz` and the NSIS installer. It takes the endpoint, the key and the version from `tauri.conf.json`, built in: there's no flag or variable to change them.
  - It reads the same `latest.json` as the plugin: `darwin-aarch64-app` or `windows-x86_64-nsis` first, then the name without the suffix. The tests `both_…` in `updates.rs` run both on the same manifests, answers and packages. It differs on purpose in three things: only HTTPS, for the package and any redirection too; no manifest without `platforms` (the plugin's dynamic format, which Conduit doesn't publish); and the signature must say the version it's for (`version:` in its trusted comment, which `tauri build` writes). A release signed without it can't be installed from `--nsh`.
  - The notes are the version's entry in `CHANGELOG.md`, which the release workflow leaves without empty lines. `native/update.rs` draws only the marks it has: `### ` headings, `- ` items, a `**title**` at the start of an item and `` `code` ``. Links, HTML and anything else stay as plain text, and nothing opens.
  - One found by itself (at the start and every 24 h, release builds only) is offered unless that exact version was dismissed, and only if no other check started since. A manual check always offers it. "Later" stores the version. The webview's copy may come after the first check: if it had that version dismissed, the offer goes, unless the user asked for it (`Updates::dismissal_changed`). One that takes the place of an accepted version counts as asked for.
  - A check has 30 s. Accepting checks again: if another version came out meanwhile it's offered instead, and what any check from before accepting finds no longer counts. A download has no limit but 60 s without receiving anything.
  - The dialog needs the window open by the user (`code-visible`), not only up for a request, and gives way to any request. The installation waits in `Approvals::close` for every device that asks, until its approval is stored and its answer queued (`Approvals::pair`). From there to the end of the process, or to a failure, new ones are refused without asking the user. Restarting is automatic and keeps the arguments, `--nsh` too; on Windows the installer ends the process and opens the new version.
  - `installation.rs` accepts nothing to replace but Conduit's own `.app` (its place in it, its identifier and its executable in `Info.plist`, and no symbolic link in its path). The plugin would replace the folder it takes for the app: for an executable outside a bundle, such as `target/release/conduit`, the whole folder it's in. It's asked before downloading, and again once the new app is unpacked, right before it takes the place of the old one. The webview asks it too (`can_install_update`), before downloading and before installing (`installUpdate`), so it uses the plugin's `download` and `install` apart, and closes the update itself. Looking for updates works anywhere. To try an installation, use an `.app` in a guest.
  - macOS: the package must have one `.app` and nothing else, Conduit's, with a file in `Contents/MacOS` that can be executed and no link on the way to it. Links among its resources are fine.
  - macOS: the two apps are swapped in one step (`RENAME_SWAP`), or moved where the file system can't (`RENAME_EXCL`, as on HFS+), and never in another way: a plain rename or `mv` could replace what's there or put the app inside it. Where neither works there's no update. Which app is in place in the end decides whether it worked (`replace`), not what a step said. Without permission, and only with the old app still in place, it asks for an administrator with an AppleScript, on the main thread. That command does the same steps once it sees that both apps are the ones from before asking, and deletes nothing.
  - macOS, the old app: only `discard` deletes one, the new app or the old one with the new one in place, after giving it a name that nothing else uses and seeing that it's still the same. Everything else in the working directory is only deleted if it's empty, or if neither rename works there and the old app is seen in place: nothing has moved. If the old app can't go back it's kept next to its place, in the home folder or in that directory, and the error says where. The system empties its temporary directories after some days, so that last one isn't for ever. An app installed by another user may leave its old copy there too, since Conduit can't delete it.
  - Windows: `ShellExecuteW` opens the installer with `/P /UPDATE /R /ARGS` and Conduit's own arguments, and only then does the process end (`System::restart`). If it doesn't open, Conduit goes on as it was and the dialog says it failed. The webview's own update still has the plugin's `on_before_exit`, which hides every window before it opens the installer.
  - The tests' packages are text, built in `updater/testing.rs`, so there's no binary in the repo. The key that signed them was thrown away. To change one, write `app()` and `SETUP` to a temporary directory from a throwaway test, make a new key there with `cargo tauri signer generate`, sign both (`--app-version 9.9.9`, and `SETUP` also without it), copy the public key and the three signatures decoded from base64, and delete the directory.
  - Neither the updater nor the plugin uses a proxy in the tests, so they only talk to their own server.
  - On Windows run the updater's tests alone: `cargo test --features nsh --test signed_packages`. Keep that name: as `updater` it ended with error 740 (it needs elevation) in the Windows x64 guest, and as `signed_packages` it runs there as a standard user. They have neither Tauri nor NSH in them, need no network and install nothing.
- Keys that aren't Return, Space or Tab: `on_key_with` with `for_focus`, bound while the element has the focus. NSH's `on_key_down` compiles, but its headless driver sends it only as Linux.
- `build.rs` sets `cfg(native_window)` when `nsh` is on and the target is macOS or Windows. Use it instead of `feature = "nsh"`, so `--all-features` builds on Linux.
- The window grows as a whole with the system's text size (`Native::fit`), so every text goes through `design_text`, which doesn't scale on its own. It also turns off macOS's font smoothing, which makes Playfair look bold.
- Focus in the native dialogs: macOS's Tab follows where the views are, among siblings, so a layer over the whole window goes before a dialog's "Close"; put controls straight into the panel, or in a box that starts below the heading. macOS also leaves the focus on what a dialog covers, so every control goes through `controls::button` (`dialog::yields_focus`), and `dialog::shell` is called before what goes in it. `focus()` does nothing before the element is laid out (`on_layout`). NSH's headless driver shows neither of the first two; `tests/keyboard_focus.rs` does, with AppKit.
- Device approvals (`approvals::request`) go to one window only: the native dialog (`native/approval.rs`) with `--nsh`, the webview's modal without it. Closing the window answers nothing; the request expires after 60 s. The dialog's panel needs its `.key(approval_id)`: NSH's `dynamic` reuses views by position, so the next request would get the button that still has the keyboard's focus.
- `approved-devices-changed` tells the device lists, the webview's and the native one, to read again: `mobile/session.rs` has stored a device, or `ConnectionManager::revoke_device` has removed one.
- Linked devices (`native/devices.rs`) opens from the main window's link. The question before revoking closes with the app's answer to its attempt (`revoke-ended`, with the number the view gave it), or when the device leaves the list; a late answer to a question that was closed does nothing. While a request waits the question is unmounted, and it comes back unarmed, so the second click on "Authorize" or "Reject" (at the same places) neither confirms nor cancels it. Closing the window drops both. Devices that may look the same in either language, or once a long name is cut, get a number (`Tags`) that each keeps until the list opens again; never show any of their identity. `native/dialog.rs` has what the dialogs share.
- The devices file (`persistence.rs`) is replaced whole through `devices.tmp`. What is neither the JSON list nor the old Conduit's UUIDs, one per line, is an error: nothing is approved or revoked over it. A session takes its identity in the same `hold_revocations` as its permission, so a revocation either comes first or finds the session to disconnect.
- The hub (`rift/hub.rs`) handles frames one at a time, in order, but reads up to 256 ahead while one waits. A message gets a `Wait` that ends its wait for the user: `Left` when its peer's close is among them or the connection ends (nothing is answered or stored), `Crowded` when they are 256, since a later close would go unseen (rejected, as when it expires; the frames behind it are still handled). Only closes the relay or the socket report count: there's no heartbeat.
- `native/presence.rs` tracks whether the user has the native window open, by what they do (tray, Dock, close, minimize), not by asking the window. A request may show it without that, and after the last one it hides or minimizes again (`native::request_over`). The code and the QR are drawn only while the user has it open (`code-visible`), so a window shown for a request has none behind the dialog. It comes up only once the view says it has mounted everything it was sent (`present` → `presentable`, with a revision that a later change makes stale) and if that request still waits (another one may be registered but not drawn yet): right after closing, the old frame still has the code. On Windows `present` cloaks a window that comes back until it has drawn, since DWM first shows its last frame.
- macOS hides the whole app with ⌘H, and minimizes a window, and Tauri tells neither: `native/app_hiding.rs` follows AppKit's notifications. A request that takes the user from another app gives them back to it after the last one (only its process id is kept, in memory), unless they left, used the window or went to another one of the app (About) meanwhile. A request brings the app back and hides it again after the last one.
- Without `--nsh` the order is `bring_to_front`, notification, request. The first two only queue (Tauri's main thread, a Tokio task), so it's likely, not guaranteed. Windows may still refuse the focus to a background app.
- `native/close_menu.rs` (macOS): AppKit's `performClose:` ignores windows without a title bar, so with `--nsh` the default menu's "Close Window" items close the focused window with `window.close()`, as its button does. Only File's has ⌘W.
- `AppView` belongs to the main thread and is released in `native::shutdown`, on `RunEvent::Exit`. The host handlers must not hold their own `HostChannel`.
- Nothing says a phone has a session: `PeerOpened` comes before the phone is approved.
- `nsh-fixtures` adds `--fixture <state>` (`--language en|es`): the native window alone on synthetic data, without the manager, network, tray or stored data. States in `native/fixtures.rs`. It logs only to stderr. Without a known state it ends with an error, before touching the user's data. `build.rs` refuses it when `TAURI_SIGNING_PRIVATE_KEY` is set, as in a release.
- Tests: `cargo test --features nsh-fixtures`. They run on NSH's headless driver and open no window.
- AppKit tests: `tests/keyboard_focus.rs` and `tests/close_menu.rs` both create an `NSApplication`, and `keyboard_focus` also an `NSWindow`, though it's never shown. Run them only in a macOS guest. On the host, compile them with `cargo test --features nsh-fixtures --test keyboard_focus --test close_menu --no-run`, copy the two binaries to the guest and run each there with `--in-macos-guest`. `test = false` keeps them out of `cargo test`; if something still starts them, they skip without that argument. Count them apart from the rest.
- `native/fonts/` are static instances of `packages/ui`'s variable Playfair (`opsz` 18, 400 and 500), under the OFL license next to them; Marcellus and its license are in `packages/ui/src/fonts/`.

### Pairing URLs

The QR opens `<loom web URL>/?code=<code>` on the phone, so the default `http://localhost:5176` only works on the computer itself. Each URL comes from its flag, else the environment (or a `.env` file), else the value set at build time:

| What             | Flag                                    | Variable                                                 | Who has to reach it |
| ---------------- | --------------------------------------- | -------------------------------------------------------- | ------------------- |
| Loom             | `--loom-web-url`                        | `LOOM_WEB_URL`                                           | the phone           |
| Relay, HTTP      | `--leyline-http-url`                    | `LEYLINE_HUB_HTTP_URL`                                   | Conduit             |
| Relay, WebSocket | `--leyline-ws-url` (ends in `/conduit`) | `LEYLINE_HUB_WS_URL`                                     | Conduit             |
| Relay, from loom |                                         | `VITE_LEYLINE_HTTP_BASE_URL`, `VITE_LEYLINE_WS_BASE_URL` | the phone           |

Conduit and loom must use the same relay. A LAN address over plain `http://` isn't enough: loom encrypts with `crypto.subtle`, which browsers only give to HTTPS pages and `localhost`, and an HTTPS page needs an `https://`/`wss://` relay. Either serve both over HTTPS (a tunnel), or, on Android, keep `localhost` in all of them and run `adb reverse tcp:5176 tcp:5176 && adb reverse tcp:51001 tcp:51001`.
