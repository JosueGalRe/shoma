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
│   │   ├── native/           # Main window in NSH (feature `nsh`, with --nsh)
│   │   ├── desktop/          # The app of `--nsh`, on Tao: no Tauri, no webview (feature `nsh`)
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
│   ├── examples/
│   │   └── release_preflight/ # Checks the finished packages and `latest.json` before publishing them (feature `nsh`)
│   ├── tests/
│   │   ├── close_menu.rs     # Menu bar of `--nsh` on macOS (AppKit, only in a macOS guest)
│   │   ├── desktop.rs        # `--nsh`'s window, requests and end, with a window that isn't there
│   │   ├── double_click.rs   # What a click on the native title bars does (AppKit, only in a macOS guest)
│   │   ├── event_loop.rs     # That Tao's loop leaves AppKit its turn (AppKit, only in a macOS guest)
│   │   ├── fixtures.rs       # What each `--fixture` does, with a window that isn't there (feature `nsh-fixtures`)
│   │   ├── keyboard_focus.rs # Keyboard focus of the native dialogs (AppKit, only in a macOS guest)
│   │   ├── in_tauri.rs       # What only the app in Tauri does (macOS): it goes with it
│   │   ├── integration.rs    # Rust integration tests
│   │   ├── native_window.rs  # NSH window, headless (feature `nsh-fixtures`)
│   │   ├── single_instance.rs # Only one Conduit at a time, without the rest of it (on Windows it creates windows: only in a guest)
│   │   └── signed_packages.rs # The updater's tests without Tauri, also for Windows (feature `nsh`)
│   └── Cargo.toml            # Rust deps + Tauri features
├── src/                      # Frontend (React + Vite + Tailwind v4)
│   ├── main.tsx              # Entry: the window, once its preferences are shared with the app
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
- **The connection knows no Tauri:** `manager.rs`, `approvals.rs` and what they use reach the app only through `host::Host` (events, notifications, the approval's window) and get their `Approvals` as an argument; `TauriHost` and `desktop::Desktop` are its implementations. It's how Conduit leaves Tauri for a host of its own, so keep it that way.
- **Verification:** run `cargo test` from `conduit/src-tauri` after Rust changes.
- **Tests and storage:** in unit tests `persistence` panics unless the test sets its own directory (`set_config_dir_override`). `tests/` links the library without that guard, so nothing there may store: it would write to the user's own `Shoma` directory (`dirs` ignores `XDG_CONFIG_HOME` on macOS and Windows).
- **Antivirus:** Conduit is unsigned, autostarts and takes remote commands, so Defender's ML watches it closely. Never spawn processes (PowerShell, `cmd`, `wmic`) from the lockfile poll: a hidden PowerShell every 2s got 0.2.1 quarantined as `Behavior:Win32/DefenseEvasion.A!ml`. Don't use `sysinfo` on Windows either: it opens every process, LSASS included, with `PROCESS_VM_READ`. `running_process_exe` in `lcu/lockfile.rs` uses a Toolhelp32 snapshot instead. To see what Defender saw, check the `Microsoft-Windows-Windows Defender/Operational` events (1116/1117) and `C:\ProgramData\Microsoft\Windows Defender\Support\MPLog-*.log` (UTF-16, timestamps in UTC; look for `tainted` and `DETECTIONEVENT`).
- **CI** (`.github/workflows/conduit.yml`), on pull requests and pushes to `main`:
  - `ci` (Ubuntu): the core and the frontend, without `nsh`, and the tests of `scripts/release-conduit.ts`.
  - `native` (macOS arm64 and Windows x64): links Conduit with `nsh`, in debug and without the frontend in it, compiles every test of the native window, and runs only those with no window, process, installation or user's data. The ones that open windows or start AppKit are compiled there and run in a guest. A new test with none of that has to be added to its list, by module: never the whole library, which opens windows on Windows.
  - Neither publishes anything: only `release` does, on a `conduit-v*` tag, and it doesn't wait for them.
  - The optimized build and the packages are only made there and in `conduit-packages.yml`, on `main` when that workflow, its check or `build.rs` changes. It compiles once with `nsh` and `CONDUIT_NATIVE_PACKAGE=1`, bundles that executable apart with no signature, and `scripts/release-conduit-packages.ts` compares it with the one in each package. It keeps nothing. It's what the tag will call, instead of `release` compiling.

## PREFERENCES

- `preferences.rs` has the language and the dismissed version in `preferences.json`, next to the other files of `persistence.rs`. Only what the user chose is there: without a value it's the system's language, and no version. The native window reads only this file.
- **The newest choice counts.** Each one has the moment it was made (`chosenAt` in the file), always later than the one it replaces, whatever the clock says. A tie goes to the file. Taking a choice from the other side keeps its moment, so being up to date never passes for choosing.
- The newest ones are also in memory (`PreferencesFile`), and count until Conduit ends even if they couldn't be stored. The next change or import that can be stored takes them along.
- The webview still has its own copy in `localStorage` (`conduit-language`, `conduit-dismissed-version`), which is never deleted, and next to each value its moment (`…-chosen`, with the value again, which tells what an older Conduit changed). `import_preferences` gives the app the whole copy, at the start and after each change, and answers with what counts, which the copy takes. So what fails to arrive goes with the next one. It happens before anything is mounted.
- Any use of `localStorage` may throw: go through `preferences.ts`, which keeps the choices in memory too.
- A file that can't be read is an error, and nothing is written over it. A damaged one is kept as `preferences.damaged-<uuid>` and counts as empty. A wrong value counts as none, and what this Conduit doesn't know stays.
- **When the webview goes** (decided 2026-12-24): who updates straight from 0.3.0 starts with the system's language and no dismissed version. Nothing has to read the old `localStorage`, neither a bridge version nor a webview. Who went through a version with this file keeps what it has. It's already so with `--nsh`, which has no webview. Delete `import` and its command then.

## NATIVE WINDOW (NSH, OPT-IN)

Tauri's app with the webview is still the default. A build with the `nsh` feature also has Conduit without Tauri or a webview (`desktop/`), with its window drawn with NSH, which `--nsh` starts:

```bash
# from conduit/ (the build still has Tauri's app, which needs the frontend)
pnpm exec vp build
cd src-tauri
cargo build --release --features custom-protocol,nsh
target/release/conduit --nsh
```

In development, against a local relay (`pnpm run dev:leyline`) and loom:

```bash
# from conduit/src-tauri/
cargo run --features nsh -- --nsh --leyline-http-url http://localhost:51001 --leyline-ws-url ws://localhost:51001/conduit --loom-web-url http://localhost:5176
```

`loom/.env` points loom at the production relay, so start it with `VITE_LEYLINE_HTTP_BASE_URL=http://localhost:51001 VITE_LEYLINE_WS_BASE_URL=ws://localhost:51001`. Either way Conduit uses the user's own stored data.

- `src-tauri/src/native/mod.rs` knows its app only as the traits `App` and `Window` (`native/app.rs`): Conduit's own are in `desktop/`, which the fixtures and the tests use too. Keep Tauri out of it. It puts NSH's `AppView` in the app's window and forwards `ConnectionManager`'s events over a `HostChannel`; `state.rs` derives the screen from them. The view knows nothing of Tauri.
- The webview window is only in Tauri's app. Rust sends it requests through `webview_window::send`, which keeps them until React calls `webview_listening`; a plain `emit` before that is lost.
- The view tells which language it speaks (`host::SPEAKS`), chosen or the system's, as it starts and on each change. The tray and the menu bar follow it (`Main::Speaks`): don't let them decide on their own. The environment's (`detect_language`) is only for the instant before, and for Tauri's tray.
- Settings (`native/settings.rs`): the language goes to `preferences.rs` and comes back in `language` (`native::send_language`), even if it couldn't be stored: it counts until Conduit ends. "Check for updates" is Rust's (`updates.rs`), and `update-checked` always answers its attempt. Starting with the system is Rust's (`desktop/system.rs`), and it's only read when the settings open: `autostart` always sends the state read after the change, which on Windows may not be the one asked for, without an error. Its entry has only `--autostart`, so what it starts is Tauri's app.
- Updates: `updates.rs` decides and holds the state; `updater/` finds, downloads, verifies and installs; `native/update.rs` only draws the `update` it's sent. What `updates.rs` needs from outside is the `System` trait, so the tests and the fixtures run the same logic without an installer. Its `App` gets the main thread, the window, the preferences, the approvals and the restart from `native::app::App`. Without `--nsh` the webview still does all of it on its own, with Tauri's updater.
  - `updater/` knows no Tauri; keep it that way. It's adapted from tauri-plugin-updater 2.14.1 (`updater/LICENSE_MIT`), only for what Conduit publishes: the `.app` in a `.app.tar.gz` and the NSIS installer. It takes the endpoint, the key and the version from `tauri.conf.json`, built in: there's no flag or variable to change them.
  - It reads the same `latest.json` as the plugin: `darwin-aarch64-app` or `windows-x86_64-nsis` first, then the name without the suffix. The tests `both_…` in `updates.rs` run both on the same manifests, answers and packages. It differs on purpose in three things: only HTTPS, for the package and any redirection too; no manifest without `platforms` (the plugin's dynamic format, which Conduit doesn't publish); and the signature must say the version it's for (`version:` in its trusted comment, which `tauri build` writes). A release signed without it can't be installed from `--nsh`.
  - The notes are the version's entry in `CHANGELOG.md`, which the release workflow leaves without empty lines. `native/update.rs` draws only the marks it has: `### ` headings, `- ` items, a `**title**` at the start of an item and `` `code` ``. Links, HTML and anything else stay as plain text, and nothing opens.
  - One found by itself (at the start and every 24 h, release builds only) is offered unless that exact version was dismissed, and only if no other check started since. A manual check always offers it. "Later" stores the version.
  - A check has 30 s. Accepting checks again: if another version came out meanwhile it's offered instead, and what any check from before accepting finds no longer counts. A download has no limit but 60 s without receiving anything.
  - The dialog needs the window open by the user (`code-visible`), not only up for a request, and gives way to any request. The installation waits in `Approvals::close` for every device that asks, until its approval is stored and its answer queued (`Approvals::pair`). From there to the end of the process, or to a failure, new ones are refused without asking the user. Restarting is automatic and keeps the arguments, `--nsh` too; on Windows the installer ends the process and opens the new version.
  - `installation.rs` accepts nothing to replace but Conduit's own `.app` (its place in it, its identifier and its executable in `Info.plist`, and no symbolic link in its path). The plugin would replace the folder it takes for the app: for an executable outside a bundle, such as `target/release/conduit`, the whole folder it's in. It's asked before downloading, and again once the new app is unpacked, right before it takes the place of the old one. The webview asks it too (`can_install_update`), before downloading and before installing (`installUpdate`), so it uses the plugin's `download` and `install` apart, and closes the update itself. Looking for updates works anywhere. To try an installation, use an `.app` in a guest.
  - macOS: the package must have one `.app` and nothing else, Conduit's, with a file in `Contents/MacOS` that can be executed and no link on the way to it. Links among its resources are fine.
  - macOS: the two apps are swapped in one step (`RENAME_SWAP`), or moved where the file system can't (`RENAME_EXCL`, as on HFS+), and never in another way: a plain rename or `mv` could replace what's there or put the app inside it. Where neither works there's no update. Which app is in place in the end decides whether it worked (`replace`), not what a step said. Without permission, and only with the old app still in place, it asks for an administrator with an AppleScript, on the main thread. That command does the same steps once it sees that both apps are the ones from before asking, and deletes nothing.
  - macOS, the old app: only `discard` deletes one, the new app or the old one with the new one in place, after giving it a name that nothing else uses and seeing that it's still the same. Everything else in the working directory is only deleted if it's empty, or if neither rename works there and the old app is seen in place: nothing has moved. If the old app can't go back it's kept next to its place, in the home folder or in that directory, and the error says where. The system empties its temporary directories after some days, so that last one isn't for ever. An app installed by another user may leave its old copy there too, since Conduit can't delete it.
  - Windows: `ShellExecuteW` opens the installer with `/P /UPDATE /R /ARGS` and Conduit's own arguments, and only then does the process end (`System::restart`). If it doesn't open, Conduit goes on as it was and the dialog says it failed. The webview's update still has the plugin's `on_before_exit`, which hides every window before it opens the installer.
  - The tests' packages are text, built in `updater/testing.rs`, so there's no binary in the repo. The key that signed them was thrown away. To change one, write `app()` and `SETUP` to a temporary directory from a throwaway test, make a new key there with `cargo tauri signer generate`, sign both (`--app-version 9.9.9`, and `SETUP` also without it), copy the public key and the three signatures decoded from base64, and delete the directory.
  - Before publishing: `cargo run --locked --features nsh --example release_preflight -- <tag> <directory>`, with the two packages and `latest.json` under their published names. It fails unless the updater itself would take both: same `Manifest`, same `verify`, and the key and the version of `tauri.conf.json`, built in. It's an example so that the app doesn't have it, and it has no way around the key: don't give it one. The names, addresses and `.sig` files are for `scripts/release-conduit-utils.ts`. Its tests run in `signed_packages`, on macOS.
  - Neither the updater nor the plugin uses a proxy in the tests, so they only talk to their own server.
  - On Windows run the updater's tests alone: `cargo test --features nsh --test signed_packages`. Keep that name: as `updater` it ended with error 740 (it needs elevation) in the Windows x64 guest, and as `signed_packages` it runs there as a standard user. They have neither Tauri nor NSH in them, need no network and install nothing.
- Keys that aren't Return, Space or Tab: `on_key_with` with `for_focus`, bound while the element has the focus. NSH's `on_key_down` compiles, but its headless driver sends it only as Linux.
- `build.rs` sets `cfg(native_window)` when `nsh` is on and the target is macOS or Windows. Use it instead of `feature = "nsh"`, so `--all-features` builds on Linux.
- The window grows as a whole with the system's text size (`Native::fit`), so every text goes through `design_text`, which doesn't scale on its own. It also turns off macOS's font smoothing, which makes Playfair look bold.
- Focus in the native dialogs: macOS's Tab follows where the views are, among siblings, so a layer over the whole window goes before a dialog's "Close"; put controls straight into the panel, or in a box that starts below the heading. macOS also leaves the focus on what a dialog covers, so every control goes through `controls::button` (`dialog::yields_focus`), and `dialog::shell` is called before what goes in it. `focus()` does nothing before the element is laid out (`on_layout`). NSH's headless driver shows neither of the first two; `tests/keyboard_focus.rs` does, with AppKit.
- What a dialog covers stays in macOS's accessibility tree (NSH takes it out only on Windows), so `dialog::shell` hides the dialog under another and `dialog::unread_under_dialogs` the window's content. Every dialog must go through `shell`, and stay outside of what that hides.
- Device approvals (`approvals::request`) go to one window only: the native dialog (`native/approval.rs`) with `--nsh`, the webview's modal without it. Closing the window answers nothing; the request expires after 60 s. The dialog's panel needs its `.key(approval_id)`: NSH's `dynamic` reuses views by position, so the next request would get the button that still has the keyboard's focus.
- `approved-devices-changed` tells the device lists, the webview's and the native one, to read again: `mobile/session.rs` has stored a device, or `ConnectionManager::revoke_device` has removed one.
- Linked devices (`native/devices.rs`) opens from the main window's link. The question before revoking closes with the app's answer to its attempt (`revoke-ended`, with the number the view gave it), or when the device leaves the list; a late answer to a question that was closed does nothing. While a request waits the question is unmounted, and it comes back unarmed, so the second click on "Authorize" or "Reject" (at the same places) neither confirms nor cancels it. Closing the window drops both. Devices that may look the same in either language, or once a long name is cut, get a number (`Tags`) that each keeps until the list opens again; never show any of their identity. `native/dialog.rs` has what the dialogs share. A change in the number of rows animates the layout without `delete`: `animate_layout` is for the whole batch, dialog or not, so a code that goes in the same one would fade out, still mounted when the view says it has gone. No `animate_layout` here may have a `delete`.
- The devices file (`persistence.rs`) is replaced whole through `devices.tmp`. What is neither the JSON list nor the old Conduit's UUIDs, one per line, is an error: nothing is approved or revoked over it. A session takes its identity in the same `hold_revocations` as its permission, so a revocation either comes first or finds the session to disconnect.
- The hub (`rift/hub.rs`) handles frames one at a time, in order, but reads up to 256 ahead while one waits. A message gets a `Wait` that ends its wait for the user: `Left` when its peer's close is among them or the connection ends (nothing is answered or stored), `Crowded` when they are 256, since a later close would go unseen (rejected, as when it expires; the frames behind it are still handled). Only closes the relay or the socket report count: there's no heartbeat.
- `native/presence.rs` tracks whether the user has the native window open, by what they do (tray, Dock, close, minimize), not by asking the window. A request may show it without that, and after the last one it hides or minimizes again (`native::request_over`). The code and the QR are drawn only while the user has it open (`code-visible`), so a window shown for a request has none behind the dialog. It comes up only once the view says it has mounted everything it was sent (`present` → `presentable`, with a revision that a later change makes stale) and if that request still waits (another one may be registered but not drawn yet): right after closing, the old frame still has the code. On Windows `present` cloaks a window that comes back until it has drawn, since DWM first shows its last frame.
- macOS hides the whole app with ⌘H, and minimizes a window, and Tauri tells neither: `native/app_hiding.rs` follows AppKit's notifications. A request that takes the user from another app gives them back to it after the last one (only its process id is kept, in memory), unless they left, used the window or went to another one of the app (About) meanwhile. A request brings the app back and hides it again after the last one.
- Without `--nsh` the order is `bring_to_front`, notification, request. The first two only queue (Tauri's main thread, a Tokio task), so it's likely, not guaranteed. Windows may still refuse the focus to a background app.
- `AppView` belongs to the main thread and is released in `native::shutdown`, as the app ends. The host handlers must not hold their own `HostChannel`.
- Nothing says a phone has a session: `PeerOpened` comes before the phone is approved.
- `nsh-fixtures` adds `--fixture <state>` (`--language en|es`): the native window alone on synthetic data, in the same Tao window, event loop and menu bar as `--nsh` (`desktop/fixture.rs`), without the manager, network, tray, single instance or stored data. States, and what answers them, in `native/fixtures.rs`. It logs only to stderr. Without a known state it ends with an error, before it creates anything. Closing the window ends it, but in the ones with an update, where it comes back once, 5 s after the last time it closed, as after their simulated restart, unless it's opened before or the end is asked (a request that shows it counts as opening it, and the request's end as closing it): those end with ⌘Q, or Ctrl+Q on Windows, which only the fixtures have. `build.rs` refuses it when `TAURI_SIGNING_PRIVATE_KEY` is set, as in a release, or `CONDUIT_NATIVE_PACKAGE`, as in `conduit-packages.yml`, which signs nothing as it compiles. The second also needs `nsh`.
- `native.conf.json` is what only the native packages have, over `tauri.conf.json`; today only `conduit-packages.yml` uses it, and runs when it or `nsis/` changes too. With it the installer refuses a Windows older than 10 1809 before it changes anything (`nsis/minimum-windows.nsh`): by hand it says so, and in an update or silently it only ends, with 1150. `scripts/release-conduit-packages-minimum.ts` reads in `makensis`'s log that it's what runs first, since the template is Tauri's.
- Tests: `cargo test --features nsh-fixtures`. The ones of the window run on NSH's headless driver: the app in them is the real `Desktop` with a window that isn't there (`desktop/testing.rs`). On macOS none opens a window. **On Windows two of `native/mod.rs` create real ones** (`the_host_passes_its_focus_to_the_view_until_it_stops` and `a_minimized_window_leaves_the_view_its_size`, which nothing ignores), so run the library's tests there only in a guest, besides what `tests/single_instance.rs` needs (below). `HOME` and `USERPROFILE` go to an empty directory: NSH resolves the user's folder as it starts. A handler in a `HostChannel` must not hold the app, whose view has that channel: use `testing::hear`, and `native::stop_answering` for `native::answer`'s, as `native::shutdown` does in the app. What still needs Tauri goes with it: `tests/in_tauri.rs`, `updates.rs`'s `tauris`, and `an_older_version_hears_it` in `desktop/instance/macos.rs`.
- AppKit tests: `tests/keyboard_focus.rs`, `tests/close_menu.rs`, `tests/double_click.rs` and `tests/event_loop.rs` create an `NSApplication`; `keyboard_focus` also an `NSWindow`, though it's never shown, `double_click` one that is, and `event_loop` runs Tao's loop, for 20 s at most. Run them only in a macOS guest. On the host, compile them with `cargo test --features nsh-fixtures --test keyboard_focus --test close_menu --test double_click --test event_loop --no-run`, copy the four binaries to the guest and run each there with `--in-macos-guest`. `test = false` keeps them out of `cargo test`; if something still starts them, they skip without that argument. Count them apart from the rest.
- `native/fonts/` are static instances of `packages/ui`'s variable Playfair (`opsz` 18, 400 and 500), under the OFL license next to them; Marcellus and its license are in `packages/ui/src/fonts/`.

### The app of `--nsh` (`desktop/`)

The whole of Conduit on Tao's event loop, with tray-icon, auto-launch and notify-rust, which Tauri uses too: no `tauri::Builder`, no webview and one event loop. It's the next host. For now no release has the `nsh` feature, and without `--nsh` Tauri's app starts, `--autostart` included. It uses the user's own stored data, so run it only in a guest.

- `main.rs` chooses before anything of Tauri, not even its context. `--fixture` goes first, then `--nsh`, whatever else is there. The log says `running on Tao, without Tauri or a webview`. Before either host, and after `--fixture`, `desktop::claim` tells whether this is the only Conduit. In these builds that's for Tauri's app too, which goes without its plugin: the plugin decides that it's the only one before it can be heard, so it and `--nsh` could both start. `desktop/in_tauri.rs` is that side: it takes the place before the services, but only listens on `RunEvent::Ready`, once there's a window to show, also for who asked before. It says no from the moment the exit is asked (the tray, an update, or an `ExitRequested` with a code; one without is prevented and changes nothing), and the place goes with the process, after Tauri's cleanup. Builds without `nsh` still have the plugin and nothing of this.
- `Desktop` is both `native::app::App` and `host::Host`. What isn't the main thread's comes to it as a `Main`, in order, through a queue of its own that it can close (`post`, `next`, `finish`); the event loop's proxy only wakes it. The window, the tray and the services start in that order on `Init`, where AppKit is ready.
- It ends only with ⌘Q, the tray's "Quit", an update or the end of the user's session. From the moment the end is asked, `post(Main::Show)` gives `false`, and the Conduit that asked waits for the place instead of leaving. `Running::end` hides the window, releases the view and the tray, closes the queue, waits for an installation that has begun, ends the services (up to 1 s), then the instance, and only then opens the new version. Tao's own window goes with the process: closing it there would call into an event loop that is over.
- An installation runs in `App::uninterrupted`, which refuses it from the moment the end is asked, not only once it has come, and which the end waits for on the main thread. The queue isn't locked while it runs. So nothing in there may wait for the main thread but through `on_main` or `on_main_alone`: closing the queue drops what's left in them, and whoever waits gets an error (the update puts the previous app back). If the user quits meanwhile, Conduit doesn't open again on macOS; on Windows an installer that is already open does open it.
- On macOS Tao keeps a lock while it handles an event, and AppKit's `terminate:` or a click on the Dock's icon would wait for it forever on the same thread. So the administrator's dialog, which has an event loop of its own, runs outside of Tao's (`Main::RunAlone`): each one asks AppKit for one turn (`performBlock`, and it wakes the run loop itself). Never wake Tao for that from its own handler: it takes its events until there are none, so it would go on forever and AppKit would never have its turn. If the end is asked before that turn, the dialog doesn't open. And `termination.rs` gives Tao's delegate `applicationShouldTerminate:`: in the middle of something it refuses, and Conduit ends right after. With that dialog open, logging out is therefore cancelled once.
- "Close Window" and "Minimize" are Conduit's own items in the menu bar: AppKit's `performClose:` and `performMiniaturize:` ignore a window without a title bar. They're for the window when it has the keyboard, and AppKit's action for any other, such as About. Minimizing is in two steps, since the Dock may keep the window as it was when it went: `native::minimize` takes the code away and asks the view (`present`, with `minimize`), and the window goes when the view answers, once that is mounted and two frames have passed: NSH mounts, Core Animation commits as that turn of the main thread ends, and the window server shows it a frame or two later. Never minimize it right after sending `code-visible`. Each time has its number (`Presence::minimizes`), so an answer that comes late does nothing: opening, closing or hiding, going to another app or a new request cancels it and the code comes back if the window is open. The keyboard is looked at again at the end. A window that only a request shows (`!Presence::is_open`) closes on ⌘M, as on ⌘W, and the request goes on waiting: `orderOut:` leaves a miniaturized window's thumbnail in the Dock, and only `deminiaturize:`, which shows it, takes it out. So never `hide` a minimized window. What the Dock really keeps is only seen in a guest. The other items keep AppKit's actions, and a change of language only changes titles. What AppKit adds by itself to the menus comes in the language it chooses for the app.
- A double click where the window is dragged from (`view::grip`) does what System Settings says, and NSH does it by itself: with `Minimize` it would call `miniaturize:` with the code in sight. `native/double_click.rs` takes that click alone to `native::minimize`, with an `NSEvent` monitor of the app's own events, before the window has it. A `mouseDown:` over the grip never comes: `NSWindow` sends a second click to the view that had the first, which is NSH's root, without looking again for what's under it. An empty NSH component over each grip marks where it counts: `isHidden` is always `true`, so NSH's picking goes past it, but while the monitor asks the window's `hitTest:`, so that NSH says what is on top. The call is direct, on the main thread and inside AppKit's `sendEvent:`: through a host event, showing the window again could go before it, and the old click would minimize it. Both clicks have to be on the same one: the first may be on a button, such as the gear, whose dialog has its own title bar there by the second. That second click is dropped, not passed on, since NSH would minimize with it. The condition for taking it must stay the one in NSH's `chrome::mouse_down`; check it when updating NSH.
- After an update on macOS, `open` starts the new version. If it can't, the executable that the installed app says it has (`installation::successor_of`), whatever its name.
- `desktop/instance/` has the names and the messages of tauri-plugin-single-instance 2.5.5, so either app finds the other and asks it to show its window. Any message means only that: its arguments are never read, nor are Conduit's own sent. The claim comes before the services and before any shared file but the log, and is one of three: the owner, with everything it needs to exclude and hear the others; `Taken`, once the other one said it shows its window; or an error, which ends this one with code 1 and a line in the log. One that doesn't answer or is ending is asked again for up to 10 s.
  - On macOS a lock next to the plugin's socket, `/tmp/<id>_si.<uid>.lock`, is what excludes, whatever `TMPDIR` says. Nothing there that isn't the user's own is followed, truncated or deleted. The owner answers a byte, `1` if it shows its window; the plugin answers nothing.
  - **Versions that are already out can't be fixed from here.** They don't know the lock nor the answer. If one starts at exactly the same time as a build with this, on macOS both may start: `is_heard` looks again before the services and the one whose socket was replaced ends, but the older one may replace it later. And one that is opened just as this one ends takes any connection for a yes, so it leaves and the user has to open it again. On Windows the mutex always has one owner, and only the second applies.
  - If the plugin is ever updated, compare both again. `tests/single_instance.rs` runs these tests without Tauri. On Windows they create real windows for the messages, though none is shown, so they're ignored there, in the library too, and only a guest runs them: `cargo test --features nsh-fixtures --test single_instance -- --include-ignored`. `desktop.rs` creates none on any system.
- Starting with the system has the same entry as Tauri's (`Shoma Conduit`, only `--autostart`), without `--nsh`: what the system starts is what users have. Reading it (`starts_with_system`) only looks on macOS whether the entry's `.plist` is in the user's `LaunchAgents`. That it registers nothing is seen in a guest: no test here may call it, since a plain `cargo test` would look at the user's own profile.
- There's no webview, so nothing brings the `localStorage` from before `preferences.json`: without a stored choice it's the system's language. It neither reads nor deletes the webview's data.
- An update keeps the arguments, `--nsh` too, but a version built without the feature ignores it and opens Tauri's app.
- Neither the menu bar, the tray, the notifications nor the system's entry are touched by the tests, which use identifiers and directories of their own. `tests/close_menu.rs` compares the menu bar with Tauri's default one, written there, and asks the delegate whether it may terminate; `tests/event_loop.rs` runs Tao's real loop with something simple in the place of the dialog. What needs a guest: the window's corners and place, the focus as it comes back, the tray, the Dock, both apps finding each other and opening one as the other ends, an update, ⌘Q and the Dock with the administrator's dialog open, and that the process has no webview (`WebKit` on macOS, `msedgewebview2.exe` on Windows) among its children.

### Pairing URLs

The QR opens `<loom web URL>/?code=<code>` on the phone, so the default `http://localhost:5176` only works on the computer itself. Each URL comes from its flag, else the environment (or a `.env` file), else the value set at build time:

| What             | Flag                                    | Variable                                                 | Who has to reach it |
| ---------------- | --------------------------------------- | -------------------------------------------------------- | ------------------- |
| Loom             | `--loom-web-url`                        | `LOOM_WEB_URL`                                           | the phone           |
| Relay, HTTP      | `--leyline-http-url`                    | `LEYLINE_HUB_HTTP_URL`                                   | Conduit             |
| Relay, WebSocket | `--leyline-ws-url` (ends in `/conduit`) | `LEYLINE_HUB_WS_URL`                                     | Conduit             |
| Relay, from loom |                                         | `VITE_LEYLINE_HTTP_BASE_URL`, `VITE_LEYLINE_WS_BASE_URL` | the phone           |

Conduit and loom must use the same relay. A LAN address over plain `http://` isn't enough: loom encrypts with `crypto.subtle`, which browsers only give to HTTPS pages and `localhost`, and an HTTPS page needs an `https://`/`wss://` relay. Either serve both over HTTPS (a tunnel), or, on Android, keep `localhost` in all of them and run `adb reverse tcp:5176 tcp:5176 && adb reverse tcp:51001 tcp:51001`.
