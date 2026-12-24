//! What only the app in Tauri does, with its test runtime: it goes when that app does.
#![cfg(all(native_window, target_os = "macos"))]

use std::{
    sync::{Arc, Mutex},
    time::{Duration, SystemTime},
};

use conduit::{
    approvals::{self, Approvals},
    host::TauriHost,
    native::{self, fixtures, host, root},
    webview_window::{self, Requests},
};
use nsh_core::{
    platform::{Idiom, Os},
    prelude::{px, size},
    time::Clock,
};
use nsh_engine::EngineConfig;
use nsh_testing::Headless;
use serde_json::json;
use tauri::{
    test::{mock_app, MockRuntime},
    App, Listener, Manager,
};

const GONE: Duration = Duration::from_secs(5);

/// The native window as `connected`
fn start() -> Headless {
    let mut config = EngineConfig {
        viewport: size(px(608.0), px(400.0)),
        clock: Clock::manual(SystemTime::UNIX_EPOCH),
        ..EngineConfig::new(root())
    };
    config.environment.os = Os::Web;
    config.environment.idiom = Idiom::Desktop;
    let mut view = Headless::start(config).unwrap();
    for (name, data) in [
        (host::LANGUAGE, json!("es")),
        (host::CODE, json!("726384")),
        (host::CODE_VISIBLE, json!(true)),
        (host::CONNECTION, json!(fixtures::connection("connected"))),
    ] {
        view.send_host_event(name, data).unwrap();
    }
    view
}

fn app(view: &Headless) -> App<MockRuntime> {
    let app = mock_app();
    app.manage(Requests::default());
    app.manage(Approvals::default());
    app.manage(native::View::new(view.host().clone()));
    webview_window::listening(
        app.handle(),
        vec![approvals::REQUESTED.into(), approvals::EXPIRED.into()],
    );
    app
}

fn heard(app: &App<MockRuntime>, event: &str) -> Arc<Mutex<Vec<String>>> {
    let heard = Arc::new(Mutex::new(Vec::new()));
    let payloads = heard.clone();
    app.listen(event.to_string(), move |event| {
        payloads.lock().unwrap().push(event.payload().to_string());
    });
    heard
}

#[tokio::test(flavor = "multi_thread")]
async fn in_tauris_app_only_the_webview_asks() {
    let mut view = start();
    let app = app(&view);
    let (requested, expired) = (
        heard(&app, approvals::REQUESTED),
        heard(&app, approvals::EXPIRED),
    );

    let handle = app.handle().clone();
    let before = requested.clone();
    let answer = tokio::spawn(async move {
        let notify = || assert!(before.lock().unwrap().is_empty(), "asked before notifying");
        let host = TauriHost(handle.clone());
        approvals::request(
            &host,
            &handle.state::<Approvals>(),
            "iPhone",
            "Safari",
            notify,
        )
        .await
    });
    tokio::time::timeout(GONE, async {
        while requested.lock().unwrap().is_empty() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .expect("the webview wasn't asked");
    let request: serde_json::Value = serde_json::from_str(&requested.lock().unwrap()[0]).unwrap();
    assert_eq!(
        (&request["device"], &request["browser"]),
        (&json!("iPhone"), &json!("Safari"))
    );
    let id = request["approvalId"].as_str().unwrap();
    assert!(app.state::<Approvals>().resolve(id, true));
    assert!(answer.await.unwrap());

    view.settle();
    assert!(!view.screen().shows("Safari en iPhone"));
    assert_eq!(requested.lock().unwrap().len(), 1);
    assert!(expired.lock().unwrap().is_empty());
}
