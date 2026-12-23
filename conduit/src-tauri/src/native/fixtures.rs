//! `--fixture <state>`: the native window on synthetic data, with no manager, network, tray or stored data. For QA.

use std::{error::Error, time::Duration};

use nsh_engine::HostSender;
use serde_json::{json, Value};
use tauri::Context;

use super::{host, open, send, show, shutdown, Request};

const WEB_URL: &str = "https://loom.example";
const CODE: &str = "726384";

pub const NAMES: [&str; 11] = [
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
];

/// The connection state the manager would report, or `None` for an unknown name
pub fn connection(name: &str) -> Option<Value> {
    let (relay, lcu, error, attempt) = match name {
        "client-closed" => ("waiting", "waiting", None, 0),
        "connecting-lol" => ("waiting", "connecting", None, 0),
        "connecting" => ("connecting", "connected", None, 0),
        "connected" | "approval" => ("connected", "connected", None, 0),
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

/// Runs the app with only the native window. Retry goes through connecting to connected.
pub fn run(
    mut context: Context,
    name: &str,
    language: Option<String>,
) -> Result<(), Box<dyn Error>> {
    let Some(state) = connection(name) else {
        return Err(format!("unknown fixture {name:?}; use one of {}", NAMES.join(", ")).into());
    };
    let asks = name == "approval";
    context.config_mut().app.windows.clear();

    tauri::Builder::default()
        .setup(move |app| {
            let channel = open(app.handle(), |app, call, request| match request {
                Request::Retry => retry(call.sender()),
                Request::Settings => tracing::info!("fixture: the settings window would open"),
                Request::Close => app.exit(0),
                Request::ApprovalAnswer => {
                    tracing::info!(answer = %call.data(), "fixture: answered")
                }
                Request::Drag | Request::TextScale | Request::Presentable => {}
            })?;
            send(&channel, host::WEB_URL, WEB_URL.into());
            send(&channel, host::CODE, CODE.into());
            send(&channel, host::CONNECTION, state);
            if let Some(language) = language {
                send(&channel, host::LANGUAGE, language.into());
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
