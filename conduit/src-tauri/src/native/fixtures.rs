//! `--fixture <state>`: the native window on synthetic data, with no manager, network, tray or stored data. For QA.

use std::{
    error::Error,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex, PoisonError,
    },
    time::Duration,
};

use nsh_engine::{HostChannel, HostSender};
use serde_json::{json, Value};
use tauri::{window::WindowBuilder, AppHandle, Context, Manager, WindowEvent};

use super::{
    answer_update,
    app::{App, Change},
    art, changed, host, on_main, open, presentable, request_over, send, send_approval, send_update,
    show, shutdown, tauri_app, Request, View,
};
use crate::{
    approvals::{self, Approvals, Closed},
    persistence::DeviceEntry,
    updates::{self, Release, Status, System, Updates},
};

const WEB_URL: &str = "https://loom.example";
const CODE: &str = "726384";
pub const VERSION: &str = "0.3.0";
pub const NEW_VERSION: &str = "0.3.1";

pub const NAMES: [&str; 25] = [
    "client-closed",
    "connecting-lol",
    "connecting",
    "connected",
    "paired",
    "reconnecting",
    "relay-unreachable",
    "registration-failed",
    "server-error",
    "lcu-unavailable",
    "approval",
    "devices",
    "devices-empty",
    "devices-unreadable",
    "revoke-error",
    "settings",
    "settings-error",
    "settings-update",
    "update-flow",
    "update-plain",
    "update-downloading",
    "update-unknown-size",
    "update-error",
    "update-not-installed",
    "update-approval",
];

/// The connection state the manager would report, or `None` for an unknown name
pub fn connection(name: &str) -> Option<Value> {
    let (relay, lcu, error, attempt) = match name {
        "client-closed" => ("waiting", "waiting", None, 0),
        "connecting-lol" => ("waiting", "connecting", None, 0),
        "connecting" => ("connecting", "connected", None, 0),
        "connected"
        | "approval"
        | "devices"
        | "devices-empty"
        | "devices-unreadable"
        | "revoke-error"
        | "settings"
        | "settings-error"
        | "settings-update"
        | "update-flow"
        | "update-plain"
        | "update-downloading"
        | "update-unknown-size"
        | "update-error"
        | "update-not-installed"
        | "update-approval" => ("connected", "connected", None, 0),
        "paired" => ("paired", "connected", None, 0),
        "reconnecting" => ("connecting", "connected", None, 2),
        "relay-unreachable" => ("waiting", "connected", Some("relay_unreachable"), 1),
        "registration-failed" => ("waiting", "connected", Some("registration_failed"), 1),
        "server-error" => ("waiting", "connected", Some("server_error"), 1),
        "lcu-unavailable" => ("waiting", "waiting", Some("lcu_unavailable"), 1),
        _ => return None,
    };

    Some(json!({ "relay": relay, "lcu": lcu, "error": error, "reconnect_attempt": attempt }))
}

/// What the manager would ask: a phone, then one whose names don't fit
pub fn approvals() -> [Value; 2] {
    [
        json!({ "approvalId": "first", "device": "iPhone", "browser": "Safari" }),
        json!({
            "approvalId": "second",
            "device": "Teléfono de pruebas con un nombre larguísimo\nen dos líneas",
            "browser": "Navegador experimental de escritorio y móvil",
        }),
    ]
}

/// The devices the app would have stored: more than fit, with two alike, two more once their names are shown, names that
/// don't fit and one from before Conduit kept names and dates. None for the fixtures that aren't about them.
pub fn devices(name: &str) -> Vec<DeviceEntry> {
    if !["devices", "devices-unreadable", "revoke-error"].contains(&name) {
        return Vec::new();
    }

    [
        ("fixture-iphone", "iPhone", "Safari", 1_797_956_640),
        ("fixture-android", "Android device", "Chrome", 1_797_585_300),
        ("fixture-gemelo-1", "iPad", "Safari", 1_796_000_000),
        ("fixture-gemelo-2", "iPad", "Safari", 1_795_000_000),
        (
            "fixture-largo",
            "Teléfono de pruebas con un nombre larguísimo\nen dos líneas",
            "Navegador experimental de escritorio y móvil",
            1_794_000_000,
        ),
        ("fixture-antiguo", "Unknown", "Unknown", 0),
        ("fixture-android-2", "Android", "Chrome", 1_793_000_000),
    ]
    .map(|(identity, device, browser, last_connected)| DeviceEntry {
        identity: identity.into(),
        device: device.into(),
        browser: browser.into(),
        last_connected,
    })
    .into()
}

/// The update the app would find: with a date and notes longer than their room, or in `update-plain` with neither, and a
/// version that is cut
pub fn release(name: &str) -> Option<Release> {
    // Without empty lines, as the release workflow leaves them
    let notes = "### Added\n- **Nota de prueba** — con `código`, bastante larga, para que ocupe más de una línea del recuadro\n\
        - feat: otra nota, <b>sin HTML</b>\n### Fixed\n- fix: una\n- fix: dos\n- fix: tres\n- fix: cuatro\n- fix: la última";
    match name {
        "update-plain" => Some(Release {
            version: "10.20.30-beta.12345".into(),
            date: None,
            notes: None,
        }),
        name if name == "settings-update" || name.starts_with("update-") => Some(Release {
            version: NEW_VERSION.into(),
            date: Some(1_797_956_640),
            notes: Some(notes.into()),
        }),
        _ => None,
    }
}

/// The updater, the installer and the restart: nothing here leaves the memory
struct Simulated {
    app: AppHandle,
    name: String,
    /// In place of the preferences
    dismissed: Mutex<Option<String>>,
    downloads: AtomicUsize,
    restarted: AtomicBool,
}

impl System for Simulated {
    type Update = Release;

    async fn check(&self) -> updates::Result<Option<Release>> {
        tokio::time::sleep(Duration::from_secs(1)).await;
        if self.name == "settings-error" {
            return Err("simulated: no answer".into());
        }

        Ok(release(&self.name).filter(|_| !self.restarted.load(Ordering::SeqCst)))
    }

    fn release(update: &Release) -> Release {
        update.clone()
    }

    async fn download(
        &self,
        _: &Release,
        mut on_chunk: impl FnMut(usize, Option<u64>) + Send,
    ) -> updates::Result<Vec<u8>> {
        let download = self.downloads.fetch_add(1, Ordering::SeqCst);
        if self.name == "update-unknown-size" {
            loop {
                on_chunk(1, None);
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        }
        for percent in 1..=100 {
            on_chunk(1, Some(100));
            if self.name == "update-downloading" && percent == 64 {
                std::future::pending::<()>().await;
            }
            if self.name == "update-error" && download == 0 && percent == 40 {
                return Err("simulated: the connection dropped".into());
            }
            if self.name == "update-approval" && percent == 50 {
                self.ask_for_approval();
            }
            tokio::time::sleep(Duration::from_millis(80)).await;
        }

        Ok(Vec::new())
    }

    fn installable(&self) -> updates::Result<()> {
        if self.name == "update-not-installed" {
            return Err("simulated: a build".into());
        }

        Ok(())
    }

    fn install(&self, _: &Release, _: &[u8]) -> updates::Result<()> {
        std::thread::sleep(Duration::from_secs(2));
        if self.name == "update-error" && self.downloads.load(Ordering::SeqCst) == 2 {
            return Err("simulated: the installer failed".into());
        }

        Ok(())
    }

    /// The window goes and comes back with the new version
    fn restart(&self, _: Closed) {
        self.restarted.store(true, Ordering::SeqCst);
        tracing::info!("fixture: here Conduit would restart");
        let app = self.app.clone();
        on_main(&app, |_, window, _| window.close());
        let version = release(&self.name).map(|release| release.version);
        send_update(&app, None);
        send(&app.state::<View>().channel, host::VERSION, json!(version));
    }

    async fn close_approvals(&self) -> Closed {
        self.app.state::<Approvals>().close().await
    }

    fn show(&self, status: Option<&Status>) {
        send_update(&self.app, status);
    }

    fn is_dismissed(&self, version: &str) -> bool {
        let dismissed = self
            .dismissed
            .lock()
            .unwrap_or_else(PoisonError::into_inner);

        dismissed.as_deref() == Some(version)
    }

    fn dismiss(&self, version: &str) {
        let mut dismissed = self
            .dismissed
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        *dismissed = Some(version.into());
    }
}

impl Simulated {
    /// As a phone does: for up to a minute
    fn ask_for_approval(&self) {
        let app = self.app.clone();
        tauri::async_runtime::spawn(async move {
            let requested = |id: &str| {
                let [mut request, _] = approvals();
                request["approvalId"] = id.into();
                send_approval(&app, approvals::REQUESTED, request);
            };
            let expired = |id: &str| send_approval(&app, approvals::EXPIRED, id.into());
            let approvals = app.state::<Approvals>();
            let approved = approvals
                .ask(Duration::from_secs(60), requested, expired)
                .await;
            tracing::info!(approved, "fixture: the request is over");
            request_over(&app);
        });
    }
}

/// Starts as the app does: with a check nobody asked for. `settings-update` has its version already dismissed.
fn start_updates(app: &AppHandle, name: &str) -> Arc<Updates<Simulated>> {
    let updates = Arc::new(Updates::new(Simulated {
        app: app.clone(),
        name: name.into(),
        dismissed: Mutex::new((name == "settings-update").then(|| NEW_VERSION.into())),
        downloads: AtomicUsize::default(),
        restarted: AtomicBool::default(),
    }));
    let accepts = ["update-downloading", "update-unknown-size"].contains(&name);
    let checking = updates.clone();
    tauri::async_runtime::spawn(async move {
        checking.check().await;
        if accepts {
            checking.install(NEW_VERSION).await;
        }
    });

    updates
}

/// The window, hidden and still empty, for `open`. Main thread only.
fn create(app: &AppHandle) -> Result<(), Box<dyn Error>> {
    let builder = WindowBuilder::new(app, tauri_app::LABEL)
        .title("Sho'ma Conduit")
        .inner_size(f64::from(art::WIDTH), f64::from(art::HEIGHT))
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .shadow(true)
        .center()
        .visible(false);
    // The view draws the rounded corners there
    #[cfg(target_os = "macos")]
    let builder = builder.transparent(true);
    let window = builder.build()?;
    app.manage(View::new(HostChannel::new()));

    let handle = app.clone();
    window.on_window_event(move |event| {
        let change = match event {
            WindowEvent::CloseRequested { .. } => Change::Closing,
            WindowEvent::Resized(size) => Change::Resized(*size),
            WindowEvent::ScaleFactorChanged { .. } => Change::Rescaled,
            _ => return,
        };
        changed(&handle, change);
    });

    Ok(())
}

/// Runs the app with only the native window. Retry goes through connecting to connected. Devices are revoked from
/// memory, except in `revoke-error`; `devices-unreadable` reads them the second time it tries. Starting with the system
/// is a value in memory, which `settings-error` can't change. The updates are the app's own on a `Simulated` system:
/// only `settings-update` and the `update-` ones find one. Closing the window of these hides it for 5 s.
pub fn run(
    mut context: Context,
    name: &str,
    language: Option<String>,
) -> Result<(), Box<dyn Error>> {
    let Some(state) = connection(name) else {
        return Err(format!("unknown fixture {name:?}; use one of {}", NAMES.join(", ")).into());
    };
    let asks = name == "approval";
    let readable = name != "devices-unreadable";
    let revokes = name != "revoke-error";
    let settings_work = name != "settings-error";
    let autostart = Arc::new(AtomicBool::new(false));
    let unreadable = Arc::new(AtomicBool::new(!readable));
    let seen = devices(name);
    let name = name.to_string();
    let comes_back = release(&name).is_some();
    let devices = Arc::new(Mutex::new(seen.clone()));
    context.config_mut().app.windows.clear();

    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = super::close_menu::install(builder);
    builder
        .manage(Approvals::default())
        .on_window_event(move |window, event| {
            if let (true, WindowEvent::CloseRequested { api, .. }) = (comes_back, event) {
                api.prevent_close();
                let _ = window.hide();
                let app = window.app_handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                    show(&app);
                });
            }
        })
        .setup(move |app| {
            let updates = start_updates(app.handle(), &name);
            create(app.handle())?;
            let channel = open(app.handle(), move |app, call, request| match request {
                Request::Retry => retry(call.sender()),
                Request::Close if comes_back => on_main(app, |_, window, _| window.close()),
                Request::Close => app.exit(0),
                Request::ApprovalAnswer => {
                    tracing::info!(answer = %call.data(), "fixture: answered");
                    let id = call.data()["approvalId"].as_str().unwrap_or_default();
                    let approved = call.data()["approved"] == true;
                    app.state::<Approvals>().resolve(id, approved);
                }
                Request::ListDevices => {
                    let list = devices.lock().unwrap_or_else(PoisonError::into_inner);
                    let list = (!unreadable.swap(false, Ordering::SeqCst)).then(|| list.clone());
                    let _ = call.sender().send(host::DEVICES, json!(list));
                }
                Request::RevokeDevice => {
                    let (sender, data) = (call.sender(), call.data());
                    if revokes {
                        let mut list = devices.lock().unwrap_or_else(PoisonError::into_inner);
                        list.retain(|device| data["identity"] != *device.identity);
                        let _ = sender.send(host::DEVICES, json!(*list));
                    }
                    let ended = json!({ "attempt": data["attempt"], "revoked": revokes });
                    let _ = sender.send(host::REVOKE_ENDED, ended);
                }
                Request::SetLanguage => {
                    let _ = call.sender().send(host::LANGUAGE, call.data().clone());
                }
                Request::ReadAutostart => {
                    let read = json!({ "enabled": autostart.load(Ordering::SeqCst) });
                    let _ = call.sender().send(host::AUTOSTART, read);
                }
                Request::SetAutostart => {
                    let change = call.data();
                    if settings_work {
                        autostart.store(change["enable"] == true, Ordering::SeqCst);
                    }
                    let read = json!({
                        "enabled": autostart.load(Ordering::SeqCst),
                        "attempt": change["attempt"],
                        "failed": !settings_work,
                    });
                    let _ = call.sender().send(host::AUTOSTART, read);
                }
                Request::CheckUpdate | Request::InstallUpdate | Request::DismissUpdate => {
                    answer_update(&app.runtime(), &updates, call, request);
                }
                Request::Presentable => presentable(app, call.data()),
                Request::Drag | Request::TextScale | Request::Speaks => {}
            })?;
            send(&channel, host::WEB_URL, WEB_URL.into());
            send(&channel, host::VERSION, VERSION.into());
            send(&channel, host::CODE, CODE.into());
            send(&channel, host::CONNECTION, state);
            if let Some(language) = language {
                send(&channel, host::LANGUAGE, language.into());
            }
            if readable {
                send(&channel, host::DEVICES, json!(seen));
            }
            if asks {
                for request in approvals() {
                    send(&channel, host::APPROVAL_REQUESTED, request);
                }
            }
            show(app.handle());

            Ok(())
        })
        .build(context)?
        .run(|_app, event| match event {
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => {
                show(_app);
            }
            tauri::RunEvent::Exit => shutdown(),
            _ => {}
        });

    Ok(())
}

fn retry(sender: HostSender) {
    tauri::async_runtime::spawn(async move {
        for name in ["connecting", "connected"] {
            if let Some(state) = connection(name) {
                let _ = sender.send(host::CONNECTION, state);
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    });
}
