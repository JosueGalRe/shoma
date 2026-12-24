//! `--fixture <state>`: the native window on synthetic data, with no manager, network, tray or stored data. For QA.

use std::{
    error::Error,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, PoisonError,
    },
    time::Duration,
};

use nsh_engine::HostSender;
use serde_json::{json, Value};
use tauri::Context;

use super::{host, open, send, show, shutdown, Request};
use crate::persistence::DeviceEntry;

const WEB_URL: &str = "https://loom.example";
const CODE: &str = "726384";
pub const VERSION: &str = "0.3.0";
pub const NEW_VERSION: &str = "0.3.1";

pub const NAMES: [&str; 18] = [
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
];

/// The connection state the manager would report, or `None` for an unknown name
pub fn connection(name: &str) -> Option<Value> {
    let (relay, lcu, error, attempt) = match name {
        "client-closed" => ("waiting", "waiting", None, 0),
        "connecting-lol" => ("waiting", "connecting", None, 0),
        "connecting" => ("connecting", "connected", None, 0),
        "connected" | "approval" | "devices" | "devices-empty" | "devices-unreadable"
        | "revoke-error" | "settings" | "settings-error" | "settings-update" => {
            ("connected", "connected", None, 0)
        }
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

/// Runs the app with only the native window. Retry goes through connecting to connected. Devices are revoked from
/// memory, except in `revoke-error`; `devices-unreadable` reads them the second time it tries. Starting with the system
/// is a value in memory, and there's no update to find; `settings-error` fails at both, and `settings-update` finds one
/// that nothing offers to install.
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
    let update = (name == "settings-update").then_some(NEW_VERSION);
    let autostart = Arc::new(AtomicBool::new(false));
    let unreadable = Arc::new(AtomicBool::new(!readable));
    let seen = devices(name);
    let devices = Arc::new(Mutex::new(seen.clone()));
    context.config_mut().app.windows.clear();

    tauri::Builder::default()
        .setup(move |app| {
            let channel = open(app.handle(), move |app, call, request| match request {
                Request::Retry => retry(call.sender()),
                Request::Close => app.exit(0),
                Request::ApprovalAnswer => {
                    tracing::info!(answer = %call.data(), "fixture: answered")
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
                Request::CheckUpdate => {
                    let checked = json!({
                        "attempt": call.data(),
                        "failed": !settings_work,
                        "version": update,
                    });
                    let sender = call.sender();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_secs(2)).await;
                        let _ = sender.send(host::UPDATE_CHECKED, checked);
                    });
                }
                Request::Drag | Request::TextScale | Request::Presentable => {}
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
