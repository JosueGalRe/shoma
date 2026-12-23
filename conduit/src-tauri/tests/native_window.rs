//! The native window's screens and buttons, on NSH's headless driver: no window opens.
#![cfg(native_window)]

use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, SystemTime},
};

use conduit::{
    manager::ConduitState,
    native::{fixtures, host, root},
};
use nsh_core::{
    main_thread::MainThreadTask,
    platform::{Idiom, Os},
    prelude::{px, size},
    time::Clock,
    ApproxTextEngine, FontSmoothing, ModalAnimation, MountBatch, MountItem,
};
use nsh_engine::{Engine, EngineConfig, MountSink};
use nsh_testing::Headless;
use serde_json::json;

const GONE: Duration = Duration::from_secs(5);

fn start(fixture: &str) -> Headless {
    let mut config = EngineConfig {
        viewport: size(px(608.0), px(400.0)),
        clock: Clock::manual(SystemTime::UNIX_EPOCH),
        ..EngineConfig::new(root())
    };
    // The driver only draws a desktop's app in a window of NSH's own; as a page, the keyboard's focus works the same
    config.environment.os = Os::Web;
    config.environment.idiom = Idiom::Desktop;
    let mut app = Headless::start(config).unwrap();
    app.send_host_event(host::LANGUAGE, json!("es")).unwrap();
    app.send_host_event(host::WEB_URL, json!("https://loom.example"))
        .unwrap();
    app.send_host_event(host::CODE, json!("726384")).unwrap();
    app.send_host_event(host::CODE_VISIBLE, json!(true))
        .unwrap();
    show(&mut app, fixture);
    app
}

fn show(app: &mut Headless, fixture: &str) {
    let state = fixtures::connection(fixture).expect("a known fixture");
    app.send_host_event(host::CONNECTION, state).unwrap();
    if fixture == "approval" {
        for request in fixtures::approvals() {
            app.send_host_event(host::APPROVAL_REQUESTED, request)
                .unwrap();
        }
    }
}

/// How many times the window posted `name`
fn posts(app: &Headless, name: &str) -> Arc<AtomicUsize> {
    let count = Arc::new(AtomicUsize::new(0));
    let counted = count.clone();
    app.host().handle(name, move |_| {
        counted.fetch_add(1, Ordering::SeqCst);
    });
    count
}

fn texts(app: &Headless) -> Vec<String> {
    app.screen().texts().into_iter().map(String::from).collect()
}

#[test]
fn every_fixture_is_a_state_of_the_manager() {
    for name in fixtures::NAMES {
        let state = fixtures::connection(name).expect("a known fixture");
        serde_json::from_value::<ConduitState>(state)
            .unwrap_or_else(|error| panic!("{name}: {error}"));
    }
}

#[test]
fn each_state_tells_what_happens_and_only_failures_offer_a_retry() {
    for (fixture, title, relay, lol, retry) in [
        (
            "client-closed",
            "Abre League of Legends",
            "Relay en espera",
            "LoL cerrado",
            false,
        ),
        (
            "connecting-lol",
            "Preparando la conexión",
            "Relay en espera",
            "Conectando LoL",
            false,
        ),
        (
            "connecting",
            "Preparando la conexión",
            "Conectando relay",
            "LoL conectado",
            false,
        ),
        (
            "reconnecting",
            "Reconectando al servidor",
            "Conectando relay",
            "LoL conectado",
            false,
        ),
        (
            "relay-unreachable",
            "No se pudo contactar con el servidor",
            "Relay sin conexión",
            "LoL conectado",
            true,
        ),
        (
            "registration-failed",
            "No se pudo obtener un código",
            "Relay sin conexión",
            "LoL conectado",
            true,
        ),
        (
            "server-error",
            "Algo salió mal",
            "Relay sin conexión",
            "LoL conectado",
            true,
        ),
        (
            "lcu-unavailable",
            "No se pudo conectar con LoL",
            "Relay en espera",
            "LoL sin conexión",
            true,
        ),
    ] {
        let mut app = start(fixture);
        for text in [title, relay, lol] {
            app.wait_for(text)
                .unwrap_or_else(|error| panic!("{fixture}: {error}"));
        }
        assert_eq!(
            app.screen().matches("role:button[Reintentar]").unwrap(),
            retry,
            "{fixture}"
        );
        assert!(
            !app.screen().shows("726 384"),
            "{fixture} shows a code that isn't connected"
        );
        assert!(
            !app.screen().matches("id:qr").unwrap(),
            "{fixture} shows a QR"
        );
    }
}

#[test]
fn connected_shows_the_code_and_the_qr_until_the_connection_drops() {
    let mut app = start("connected");
    app.wait_for("726 384").unwrap();
    app.wait_for("id:qr").unwrap();

    // A phone on the relay may not be approved yet, so nothing says it has a session
    let connected = texts(&app);
    show(&mut app, "paired");
    app.settle();
    assert_eq!(texts(&app), connected);

    app.send_host_event(host::CODE, json!("102938")).unwrap();
    app.wait_for("102 938").unwrap();
    assert!(!app.screen().shows("726 384"));

    show(&mut app, "relay-unreachable");
    app.wait_for_gone("102 938", GONE).unwrap();
    app.wait_for_gone("id:qr", GONE).unwrap();
}

#[test]
fn an_attempt_replaces_the_failure_before_it_until_its_own() {
    const FAILURE: &str = "No se pudo contactar con el servidor";
    const ATTEMPT: &str = "Reconectando al servidor";
    let mut app = start("relay-unreachable");
    app.wait_for(FAILURE).unwrap();

    // A relay that is down answers in milliseconds
    show(&mut app, "reconnecting");
    show(&mut app, "relay-unreachable");
    app.wait_for(ATTEMPT).unwrap();
    assert!(!app.screen().shows(FAILURE));
    app.wait_for("role:button[Reintentar]").unwrap();
    app.wait_for(FAILURE).unwrap();
    assert!(!app.screen().shows(ATTEMPT));

    show(&mut app, "reconnecting");
    show(&mut app, "connected");
    app.wait_for("726 384").unwrap();
}

/// Every view's place and text, in tree order
fn places(app: &Headless) -> Vec<String> {
    app.screen()
        .layout_nodes()
        .into_iter()
        .map(|node| format!("{:?} {:?}", node.bounds, node.text.map(|text| text.content)))
        .collect()
}

#[test]
fn a_larger_system_text_moves_nothing_and_asks_for_a_larger_window() {
    for fixture in fixtures::NAMES {
        for language in ["en", "es"] {
            let mut app = start(fixture);
            app.send_host_event(host::LANGUAGE, json!(language))
                .unwrap();
            let asked = Arc::new(Mutex::new(Vec::new()));
            let asks = asked.clone();
            app.host().handle(host::TEXT_SCALE, move |call| {
                asks.lock().unwrap().push(call.data().as_f64());
            });
            app.wait_for("Sho’ma").unwrap();
            app.settle();
            let design = places(&app);
            assert!(design.len() > 10, "{fixture} drew nothing");

            for scale in [1.25_f32, 2.25] {
                app.set_environment("text size", |environment| environment.font_scale = scale)
                    .unwrap();
                app.settle();
                assert_eq!(places(&app), design, "{fixture} in {language} at {scale}");
            }
            assert_eq!(*asked.lock().unwrap(), [Some(1.25), Some(2.25)]);
        }
    }
}

/// The weight and letter spacing of the text on screen that says `content`
fn type_of(app: &Headless, content: &str) -> (u16, f32) {
    app.screen()
        .layout_nodes()
        .into_iter()
        .filter_map(|node| node.text)
        .find(|text| text.text.text == content)
        .map(|text| {
            let style = &text.text.spans[0].style;
            (style.font_weight, style.letter_spacing.0)
        })
        .unwrap_or_else(|| panic!("{content} isn't on screen"))
}

#[test]
fn the_type_follows_the_design_without_thickened_strokes() {
    for fixture in fixtures::NAMES {
        let mut app = start(fixture);
        app.wait_for("Sho’ma").unwrap();
        app.settle();
        for text in app
            .screen()
            .layout_nodes()
            .into_iter()
            .filter_map(|node| node.text)
        {
            for span in &text.text.spans {
                assert_eq!(
                    span.style.font_smoothing,
                    Some(FontSmoothing::Antialiased),
                    "{} in {fixture}",
                    text.text.text
                );
            }
        }
    }

    let mut app = start("connected");
    app.wait_for("Código de conexión").unwrap();
    assert_eq!(type_of(&app, "Código de conexión"), (500, 0.0));
    show(&mut app, "relay-unreachable");
    app.wait_for("No se pudo contactar con el servidor")
        .unwrap();
    assert_eq!(
        type_of(&app, "No se pudo contactar con el servidor"),
        (400, 1.84)
    );
}

#[test]
fn copying_writes_the_plain_code_and_says_so_for_a_moment() {
    let mut app = start("connected");
    app.wait_for("role:button[Copiar código]").unwrap();
    app.press("role:button[Copiar código]").unwrap();
    app.wait_for("role:button[¡Copiado!]").unwrap();
    assert_eq!(app.screen().clipboard(), Some("726384"));
    app.wait_for("role:button[Copiar código]").unwrap();
}

#[test]
fn the_buttons_ask_the_app() {
    let mut app = start("relay-unreachable");
    let (retries, settings, closes) = (
        posts(&app, host::RETRY),
        posts(&app, host::SETTINGS),
        posts(&app, host::CLOSE),
    );
    #[cfg(windows)]
    let drags = posts(&app, host::DRAG);

    app.wait_for("role:button[Reintentar]").unwrap();
    app.press("role:button[Reintentar]").unwrap();
    assert_eq!(retries.load(Ordering::SeqCst), 1);

    app.press("role:button[Ajustes]").unwrap();
    app.press("role:button[Dispositivos vinculados]").unwrap();
    assert_eq!(settings.load(Ordering::SeqCst), 2);

    app.press("role:button[Cerrar]").unwrap();
    assert_eq!(closes.load(Ordering::SeqCst), 1);
    #[cfg(windows)]
    assert_eq!(
        drags.load(Ordering::SeqCst),
        0,
        "a button's press moves the window"
    );
}

#[test]
fn the_language_follows_the_settings() {
    let mut app = start("client-closed");
    app.wait_for("Abre League of Legends").unwrap();
    app.send_host_event(host::LANGUAGE, json!("en")).unwrap();
    app.wait_for("Open League of Legends").unwrap();
}

const AUTHORIZE: &str = "role:button[Autorizar]";
const REJECT: &str = "role:button[Rechazar]";
/// Longer than the moment a new request takes to accept answers
const ARMED: Duration = Duration::from_millis(600);

/// The answers the window posted, as `(id, approved)`
fn answers(app: &Headless) -> Arc<Mutex<Vec<(String, bool)>>> {
    let answers = Arc::new(Mutex::new(Vec::new()));
    let posted = answers.clone();
    app.host().handle(host::APPROVAL_ANSWER, move |call| {
        let data = call.data();
        posted.lock().unwrap().push((
            data["approvalId"].as_str().unwrap().to_string(),
            data["approved"].as_bool().unwrap(),
        ));
    });
    answers
}

fn ask(app: &mut Headless, id: &str, browser: &str) {
    let request = json!({ "approvalId": id, "device": "iPhone", "browser": browser });
    app.send_host_event(host::APPROVAL_REQUESTED, request)
        .unwrap();
}

fn answered(id: &str, approved: bool) -> (String, bool) {
    (id.to_string(), approved)
}

#[test]
fn a_request_says_who_asks_and_takes_one_answer() {
    let mut app = start("connected");
    let answers = answers(&app);
    ask(&mut app, "a", "Safari");
    for text in [
        "Solicitud de conexión",
        "Safari en iPhone",
        "Podrá controlar LoL sin volver a pedir permiso.",
        "Autoriza solo si tú iniciaste la conexión.",
    ] {
        app.wait_for(text).unwrap();
    }
    app.run_for(ARMED).unwrap();
    app.press(AUTHORIZE).unwrap();
    app.wait_for_gone("Safari en iPhone", GONE).unwrap();
    assert_eq!(*answers.lock().unwrap(), [answered("a", true)]);

    app.send_host_event(host::LANGUAGE, json!("en")).unwrap();
    ask(&mut app, "b", "Chrome");
    app.wait_for("Chrome on iPhone").unwrap();
    app.run_for(ARMED).unwrap();
    app.press("role:button[Reject]").unwrap();
    app.wait_for_gone("Chrome on iPhone", GONE).unwrap();
    assert_eq!(answers.lock().unwrap()[1..], [answered("b", false)]);
}

#[test]
fn a_key_or_click_meant_for_something_else_answers_nothing() {
    let mut app = start("connected");
    let (answers, settings) = (answers(&app), posts(&app, host::SETTINGS));
    app.wait_for("role:button[Copiar código]").unwrap();
    app.press_key("tab").unwrap();
    app.press_key("return").unwrap();
    assert_eq!(settings.load(Ordering::SeqCst), 1, "a button has the focus");

    ask(&mut app, "a", "Safari");
    app.wait_for(AUTHORIZE).unwrap();
    app.pause_clock().unwrap();
    app.press(AUTHORIZE).unwrap();
    app.press(REJECT).unwrap();
    app.resume_clock().unwrap();
    app.run_for(ARMED).unwrap();
    for key in ["return", "space", "escape"] {
        app.press_key(key).unwrap();
    }
    app.run_for(ARMED).unwrap();
    assert!(app.screen().shows("Safari en iPhone"));
    assert!(answers.lock().unwrap().is_empty());

    // The keyboard goes round the dialog's two buttons, the safe one first
    for _ in 0..3 {
        app.press_key("tab").unwrap();
    }
    app.press_key("return").unwrap();
    assert_eq!(settings.load(Ordering::SeqCst), 1);
    app.wait_for_gone("Safari en iPhone", GONE).unwrap();
    assert_eq!(*answers.lock().unwrap(), [answered("a", false)]);
}

#[test]
fn requests_take_turns_and_none_inherits_the_answer_of_another() {
    let mut app = start("connected");
    let answers = answers(&app);
    ask(&mut app, "a", "Safari");
    ask(&mut app, "b", "Chrome");
    app.wait_for("Safari en iPhone").unwrap();
    assert!(!app.screen().shows("Chrome en iPhone"));

    app.run_for(ARMED).unwrap();
    app.press_key("shift+tab").unwrap();
    app.press_key("return").unwrap();
    app.wait_for("Chrome en iPhone").unwrap();
    // The second click of a double click, then a held Return
    app.pause_clock().unwrap();
    app.press(AUTHORIZE).unwrap();
    assert_eq!(answers.lock().unwrap().len(), 1, "a double click");
    app.resume_clock().unwrap();
    app.run_for(ARMED).unwrap();
    app.press_key("return").unwrap();
    assert_eq!(*answers.lock().unwrap(), [answered("a", true)]);
    assert!(app.screen().shows("Chrome en iPhone"));

    app.press(REJECT).unwrap();
    app.wait_for_gone("Chrome en iPhone", GONE).unwrap();
    assert_eq!(answers.lock().unwrap()[1..], [answered("b", false)]);
}

#[test]
fn a_request_covers_the_code_of_an_open_window() {
    let mut app = start("connected");
    app.wait_for("726 384").unwrap();
    ask(&mut app, "a", "Safari");
    app.wait_for("Safari en iPhone").unwrap();
    app.settle();

    // The dialog's opaque panel, in the window's coordinates
    let (left, top, right, bottom) = (48.0, 53.0, 560.0, 347.0);
    let screen = app.screen();
    let mut covered = 0;
    for node in screen.layout_nodes() {
        let is_code = node.text.is_some_and(|text| text.text.text == "726 384");
        let is_qr = node.bounds.size.width.0 == node.bounds.size.height.0
            && node.bounds.size.width.0 > 100.0;
        if is_code || is_qr {
            covered += 1;
            let (from, size) = (node.bounds.origin, node.bounds.size);
            assert!(from.x.0 >= left && from.y.0 >= top, "{:?}", node.bounds);
            assert!(from.x.0 + size.width.0 <= right, "{:?}", node.bounds);
            assert!(from.y.0 + size.height.0 <= bottom, "{:?}", node.bounds);
        }
    }
    assert!(covered >= 2, "the code or the QR isn't there");
}

#[test]
fn an_expired_request_goes_and_leaves_the_others() {
    let mut app = start("connected");
    let answers = answers(&app);
    ask(&mut app, "a", "Safari");
    ask(&mut app, "b", "Chrome");
    app.wait_for("Safari en iPhone").unwrap();

    // What happens to the client or the relay changes only what's behind
    show(&mut app, "client-closed");
    app.settle();
    assert!(app.screen().shows("Safari en iPhone"));

    app.send_host_event(host::APPROVAL_EXPIRED, json!("a"))
        .unwrap();
    app.wait_for("Chrome en iPhone").unwrap();
    app.send_host_event(host::APPROVAL_EXPIRED, json!("a"))
        .unwrap();
    app.settle();
    assert!(app.screen().shows("Chrome en iPhone"));
    app.send_host_event(host::APPROVAL_EXPIRED, json!("b"))
        .unwrap();
    app.wait_for_gone("Chrome en iPhone", GONE).unwrap();
    assert!(answers.lock().unwrap().is_empty());
}

#[test]
fn any_name_fits_as_plain_text() {
    let mut app = start("connected");
    let long = "Navegador con un nombre larguísimo ".repeat(40);
    let request = json!({ "approvalId": "a", "device": long, "browser": long });
    app.send_host_event(host::APPROVAL_REQUESTED, request)
        .unwrap();
    app.wait_for("Navegador con un nombre larguís… en Navegador con un nombre larguís…")
        .unwrap();
    app.settle();
    let names = app
        .screen()
        .layout_nodes()
        .into_iter()
        .find(|node| {
            node.text
                .as_ref()
                .is_some_and(|text| text.text.text.starts_with("Navegador con"))
        })
        .unwrap();
    assert!(names.bounds.size.width.0 <= 454.0, "{:?}", names.bounds);
    assert!(names.bounds.size.height.0 <= 56.0, "{:?}", names.bounds);

    app.send_host_event(host::APPROVAL_EXPIRED, json!("a"))
        .unwrap();
    let request =
        json!({ "approvalId": "b", "device": "Unknown Device", "browser": "Unknown Browser" });
    app.send_host_event(host::APPROVAL_REQUESTED, request)
        .unwrap();
    app.wait_for("Navegador desconocido en dispositivo desconocido")
        .unwrap();
}

/// The platform's side of the view: what it has to mount, and then to run on its main thread
enum Mounted {
    Batch(MountBatch),
    Task(MainThreadTask),
}

struct Platform(mpsc::Sender<Mounted>);

impl MountSink for Platform {
    fn submit(&self, batch: MountBatch) {
        let _ = self.0.send(Mounted::Batch(batch));
    }

    fn run_on_main_thread(&self, task: MainThreadTask) {
        let _ = self.0.send(Mounted::Task(task));
    }
}

#[test]
fn only_a_window_the_user_has_open_fades_the_dialog_in() {
    let (sender, mounted) = mpsc::channel();
    let config = EngineConfig {
        viewport: size(px(608.0), px(400.0)),
        ..EngineConfig::new(root())
    };
    let host = config.host.clone();
    let _engine = Engine::start(config, || ApproxTextEngine, Platform(sender)).unwrap();
    let next = |found: &dyn Fn(&MountItem) -> bool| loop {
        if let Mounted::Batch(batch) = mounted.recv_timeout(GONE).expect("nothing came") {
            if let Some(item) = batch.items.into_iter().find(|item| found(item)) {
                return item;
            }
        }
    };

    for (visible, animation) in [
        (true, ModalAnimation::Fade),
        (
            false,
            if cfg!(target_os = "macos") {
                ModalAnimation::None
            } else {
                ModalAnimation::Fade
            },
        ),
    ] {
        host.send(host::CODE_VISIBLE, json!(visible)).unwrap();
        let request = json!({ "approvalId": "a", "device": "iPhone", "browser": "Safari" });
        host.send(host::APPROVAL_REQUESTED, request).unwrap();
        let MountItem::ModalConfig { config, .. } =
            next(&|item| matches!(item, MountItem::ModalConfig { .. }))
        else {
            unreachable!()
        };
        assert_eq!(config.animation, animation, "open: {visible}");
        host.send(host::APPROVAL_EXPIRED, json!("a")).unwrap();
    }
}

#[test]
fn the_view_says_it_has_drawn_only_after_the_platform_mounts_it() {
    let (sender, mounted) = mpsc::channel();
    let config = EngineConfig {
        viewport: size(px(608.0), px(400.0)),
        ..EngineConfig::new(root())
    };
    let host = config.host.clone();
    let (drawn, words) = mpsc::channel();
    host.handle(host::PRESENTABLE, move |call| {
        let _ = drawn.send(call.data().clone());
    });
    let _engine = Engine::start(config, || ApproxTextEngine, Platform(sender)).unwrap();
    // Until the task for `word`: whether what came before it takes something away
    let task = |word: i32| {
        host.send(host::PRESENT, json!(word)).unwrap();
        let mut removes = false;
        loop {
            match mounted
                .recv_timeout(GONE)
                .expect("no task for the main thread")
            {
                Mounted::Batch(batch) => {
                    removes |= batch
                        .items
                        .iter()
                        .any(|item| matches!(item, MountItem::Delete { .. }));
                }
                Mounted::Task(task) => return (task, removes),
            }
        }
    };

    host.send(host::CODE, json!("726384")).unwrap();
    host.send(host::WEB_URL, json!("https://loom.example"))
        .unwrap();
    host.send(host::CONNECTION, fixtures::connection("connected").unwrap())
        .unwrap();
    host.send(host::CODE_VISIBLE, json!(true)).unwrap();
    // The fonts come first
    loop {
        match mounted.recv_timeout(GONE).expect("the code isn't mounted") {
            Mounted::Batch(batch) if format!("{batch:?}").contains("726 384") => break,
            _ => {}
        }
    }
    let (shown, _) = task(1);
    shown.run();
    assert_eq!(words.recv_timeout(GONE).unwrap(), json!(1));

    host.send(host::CODE_VISIBLE, json!(false)).unwrap();
    let (concealed, removes) = task(2);
    assert!(removes, "the code goes in a batch before the task");
    let early = words.recv_timeout(Duration::from_millis(200));
    assert!(early.is_err(), "it said so before the platform mounted it");
    concealed.run();
    assert_eq!(words.recv_timeout(GONE).unwrap(), json!(2));
}

/// Requests from the app to the window and back, in both modes. Tauri's test runtime is only a dependency on macOS.
#[cfg(target_os = "macos")]
mod delivery {
    use conduit::{
        approvals::{self, Approvals},
        native::{self, answer_approval, app_hiding},
        webview_window::{self, Requests, Startup},
    };
    use nsh_platform_macos::{
        objc2_app_kit::{NSApplicationDidHideNotification, NSApplicationDidUnhideNotification},
        objc2_foundation::NSNotificationCenter,
    };
    use tauri::{
        test::{mock_app, MockRuntime},
        window::WindowBuilder,
        App, Listener, Manager, WebviewUrl, WebviewWindowBuilder,
    };

    use super::*;

    fn app(native: bool, view: &Headless) -> App<MockRuntime> {
        let app = mock_app();
        app.manage(Startup {
            native,
            ..Startup::default()
        });
        app.manage(Requests::default());
        app.manage(Approvals::default());
        app.manage(native::View::new(view.host().clone()));
        webview_window::listening(
            app.handle(),
            vec![approvals::REQUESTED.into(), approvals::EXPIRED.into()],
        );
        let handle = app.handle().clone();
        view.host().handle(host::PRESENTABLE, move |call| {
            native::presentable(&handle, call.data());
        });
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

    fn asked(app: &App<MockRuntime>) -> tokio::task::JoinHandle<bool> {
        let handle = app.handle().clone();
        tokio::spawn(async move { approvals::request(&handle, "iPhone", "Safari", || {}).await })
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn with_the_native_window_only_it_asks() {
        let mut view = start("connected");
        let app = app(true, &view);
        let (requested, expired) = (
            heard(&app, approvals::REQUESTED),
            heard(&app, approvals::EXPIRED),
        );
        let handle = app.handle().clone();
        view.host().handle(host::APPROVAL_ANSWER, move |call| {
            answer_approval(&handle, call.data());
        });

        for (button, approved) in [(AUTHORIZE, true), (REJECT, false)] {
            let answer = asked(&app);
            view.wait_for("Safari en iPhone").unwrap();
            view.run_for(ARMED).unwrap();
            assert!(!answer.is_finished());
            view.press(button).unwrap();
            assert_eq!(answer.await.unwrap(), approved);
            view.wait_for_gone("Safari en iPhone", GONE).unwrap();
        }

        // Its connection closes
        let answer = asked(&app);
        view.wait_for("Safari en iPhone").unwrap();
        answer.abort();
        view.wait_for_gone("Safari en iPhone", GONE).unwrap();

        assert!(!app.state::<Approvals>().is_waiting());
        for events in [requested, expired] {
            assert!(events.lock().unwrap().is_empty());
        }
    }

    /// An update found, or the settings brought back, while a phone asks
    #[tokio::test(flavor = "multi_thread")]
    async fn the_webview_window_waits_until_the_request_is_over() {
        let mut view = start("connected");
        let app = app(true, &view);
        WindowBuilder::new(&app, "native").build().unwrap();
        WebviewWindowBuilder::new(&app, "main", WebviewUrl::default())
            .build()
            .unwrap();
        let shown = heard(&app, "native-window-shown");
        let times = || std::mem::take(&mut *shown.lock().unwrap()).len();
        let handle = app.handle().clone();
        view.host().handle(host::APPROVAL_ANSWER, move |call| {
            answer_approval(&handle, call.data());
        });

        assert!(native::show(app.handle()));
        assert_eq!(times(), 1);
        native::show_webview(app.handle());

        let answer = asked(&app);
        view.wait_for("Safari en iPhone").unwrap();
        native::show_webview(app.handle());
        assert!(native::show(app.handle()), "from the tray");
        assert_eq!(times(), 0);
        view.run_for(ARMED).unwrap();
        view.press(REJECT).unwrap();
        answer.await.unwrap();
        assert_eq!(times(), 1, "it hears once that it can show itself");
        native::show_webview(app.handle());

        // A request that is cancelled gives way too
        let answer = asked(&app);
        view.wait_for("Safari en iPhone").unwrap();
        native::show_webview(app.handle());
        answer.abort();
        let _ = answer.await;
        assert_eq!(times(), 1);

        // Already in front, it asks for nothing meanwhile. If it was closed, it has nothing to show again
        for button in [Some(AUTHORIZE), Some(REJECT), None] {
            let answer = asked(&app);
            view.wait_for("Safari en iPhone").unwrap();
            view.run_for(ARMED).unwrap();
            assert_eq!(times(), 0);
            match button {
                Some(button) => view.press(button).unwrap(),
                None => answer.abort(),
            }
            let _ = answer.await;
            assert_eq!(times(), 1, "it stayed behind after {button:?}");
        }
    }

    fn on_screen(app: &App<MockRuntime>) -> bool {
        app.state::<native::View>().presence().on_screen()
    }

    fn shows_code(view: &Headless) -> bool {
        view.screen().shows("726 384") || view.screen().matches("id:qr").unwrap()
    }

    /// An app that is connected, with its window hidden as `--autostart` leaves it
    fn hidden() -> (Headless, App<MockRuntime>) {
        let mut view = start("connected");
        view.send_host_event(host::CODE_VISIBLE, json!(false))
            .unwrap();
        view.wait_for_gone("726 384", GONE).unwrap();
        let app = app(true, &view);
        WindowBuilder::new(&app, "native").build().unwrap();
        let handle = app.handle().clone();
        view.host().handle(host::APPROVAL_ANSWER, move |call| {
            answer_approval(&handle, call.data());
        });
        (view, app)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_hidden_window_shows_for_its_requests_only_and_never_the_code() {
        let (mut view, app) = hidden();
        for end in [Some(AUTHORIZE), Some(REJECT), None] {
            let (first, last) = (asked(&app), asked(&app));
            view.wait_for("Safari en iPhone").unwrap();
            view.run_for(ARMED).unwrap();
            assert!(on_screen(&app) && !native::is_visible(app.handle()));
            assert!(!shows_code(&view));

            // Which of the two is asked first is up to their tasks
            view.press(REJECT).unwrap();
            view.run_for(ARMED).unwrap();
            assert!(on_screen(&app), "it hid with a request waiting");
            assert!(view.screen().shows("Safari en iPhone") && !shows_code(&view));

            if let Some(button) = end {
                view.press(button).unwrap();
            } else {
                // The phone, the relay or the client goes
                first.abort();
                last.abort();
            }
            let _ = (first.await, last.await);
            assert!(!on_screen(&app), "it stayed after {end:?}");
            view.wait_for_gone("Safari en iPhone", GONE).unwrap();
            assert!(!shows_code(&view));
        }

        assert!(native::show(app.handle()));
        view.wait_for("726 384").unwrap();
        view.wait_for("id:qr").unwrap();
    }

    /// What the view says it has drawn, kept from the app until the test passes it on
    fn held_back(view: &Headless) -> mpsc::Receiver<serde_json::Value> {
        let (drawn, revisions) = mpsc::channel();
        view.host().handle(host::PRESENTABLE, move |call| {
            let _ = drawn.send(call.data().clone());
        });
        revisions
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_window_just_closed_comes_up_only_once_the_code_is_gone() {
        let (mut view, app) = hidden();
        assert!(native::show(app.handle()));
        view.wait_for("726 384").unwrap();
        let revisions = held_back(&view);
        let mut drawn = || {
            view.settle();
            let revision = revisions.recv_timeout(GONE).expect("the view said nothing");
            (revision, shows_code(&view))
        };

        // It closes, and at once a phone asks
        native::closed(app.handle());
        let answer = asked(&app);
        let (closed, code) = drawn();
        assert!(!on_screen(&app), "it came up before the view had drawn");
        assert!(!code, "the view said so with the code still drawn");
        native::presentable(app.handle(), &closed);
        assert!(on_screen(&app));
        answer.abort();
        let _ = answer.await;
        assert!(!on_screen(&app));

        // It closes between the request and the view's word, which no longer counts
        assert!(native::show(app.handle()));
        let answer = asked(&app);
        let (open, code) = drawn();
        assert!(code);
        native::closed(app.handle());
        native::presentable(app.handle(), &open);
        assert!(!on_screen(&app), "the view had drawn the code");
        let (closed, code) = drawn();
        assert!(!code);
        native::presentable(app.handle(), &closed);
        assert!(on_screen(&app));
        answer.abort();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_request_that_is_gone_brings_no_window() {
        let (mut view, app) = hidden();
        let revisions = held_back(&view);
        let answer = asked(&app);
        view.wait_for("Safari en iPhone").unwrap();
        let revision = revisions.recv_timeout(GONE).unwrap();
        answer.abort();
        let _ = answer.await;
        native::presentable(app.handle(), &revision);
        view.settle();
        for revision in revisions.try_iter() {
            native::presentable(app.handle(), &revision);
        }
        assert!(!on_screen(&app));

        // Nor does its word, or one asked for after it, bring the next one's, registered but not drawn yet
        let view = std::cell::RefCell::new(view);
        let request = approvals::request(app.handle(), "iPhone", "Safari", || {
            assert!(app.state::<Approvals>().is_waiting());
            native::presentable(app.handle(), &revision);
            native::show_webview(app.handle());
            view.borrow_mut().settle();
            for revision in revisions.try_iter() {
                native::presentable(app.handle(), &revision);
            }
            assert!(!on_screen(&app), "it came up with nothing to answer");
        });
        let mut request = Box::pin(request);
        assert!(futures::poll!(&mut request).is_pending());
        view.borrow_mut().wait_for("Safari en iPhone").unwrap();
        assert!(!on_screen(&app));
        native::presentable(app.handle(), &revisions.recv_timeout(GONE).unwrap());
        assert!(on_screen(&app));
    }

    #[tokio::test(start_paused = true)]
    async fn a_hidden_window_hides_again_when_nobody_answers() {
        let (view, app) = hidden();
        let request = approvals::request(app.handle(), "iPhone", "Safari", || {
            assert!(!on_screen(&app));
        });
        assert!(!request.await);
        assert!(!on_screen(&app) && !shows_code(&view));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn what_the_user_does_with_the_window_outlives_the_request() {
        let (mut view, app) = hidden();
        let shown = heard(&app, "native-window-shown");
        let mut request = |during: &dyn Fn()| {
            let answer = asked(&app);
            view.wait_for("Safari en iPhone").unwrap();
            view.run_for(ARMED).unwrap();
            during();
            view.press(REJECT).unwrap();
            view.wait_for_gone("Safari en iPhone", GONE).unwrap();
            answer
        };

        // From the tray or the Dock
        let answer = request(&|| assert!(native::show(app.handle())));
        assert!(!answer.await.unwrap());
        assert!(on_screen(&app) && native::is_visible(app.handle()));
        assert_eq!(shown.lock().unwrap().len(), 1, "what waited comes back");

        // Already open
        let answer = request(&|| {});
        assert!(!answer.await.unwrap());
        assert!(on_screen(&app));

        let answer = request(&|| native::closed(app.handle()));
        assert!(!answer.await.unwrap());
        assert!(!on_screen(&app));

        assert!(native::show(app.handle()));
        native::resized(app.handle(), true);
        let answer = request(&|| native::resized(app.handle(), false));
        assert!(!answer.await.unwrap());
        assert!(!on_screen(&app), "it was minimized");
        view.settle();
        assert!(!shows_code(&view));
        native::resized(app.handle(), false);
        view.wait_for("726 384").unwrap();
    }

    /// What AppKit posts as ⌘H, the menu, the Dock or a request hide the app or bring it back
    fn app_hides(hidden: bool) {
        // SAFETY: AppKit's own names, and the center takes posts from any thread
        unsafe {
            let name = if hidden {
                NSApplicationDidHideNotification
            } else {
                NSApplicationDidUnhideNotification
            };
            NSNotificationCenter::defaultCenter().postNotificationName_object(name, None);
        }
    }

    /// The request's window comes up, which is what brings the hidden app back
    async fn brought_back(app: &App<MockRuntime>) {
        tokio::time::timeout(GONE, async {
            while !on_screen(app) {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("the window didn't come up");
        app_hides(false);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_request_leaves_an_app_hidden_with_command_h_as_it_was() {
        let (mut view, app) = hidden();
        app_hiding::follow(app.handle());
        assert!(native::show(app.handle()));
        view.wait_for("726 384").unwrap();
        let shown = heard(&app, "native-window-shown");
        let times = || std::mem::take(&mut *shown.lock().unwrap()).len();

        // Hidden before the request, whose window brings the app back
        app_hides(true);
        view.wait_for_gone("726 384", GONE).unwrap();
        for button in [Some(AUTHORIZE), Some(REJECT), None] {
            let answer = asked(&app);
            brought_back(&app).await;
            view.wait_for("Safari en iPhone").unwrap();
            view.settle();
            assert!(on_screen(&app) && !shows_code(&view));
            native::show_webview(app.handle());
            view.run_for(ARMED).unwrap();
            match button {
                Some(button) => view.press(button).unwrap(),
                None => answer.abort(),
            }
            let _ = answer.await;
            assert!(!on_screen(&app), "it stayed after {button:?}");
            app_hides(true);
            view.wait_for_gone("Safari en iPhone", GONE).unwrap();
            assert!(!shows_code(&view));
            assert_eq!(times(), 0, "the settings would bring the app back");
        }
        app_hides(false);
        view.wait_for("726 384").unwrap();
        assert_eq!(times(), 1, "the settings come back with the app");

        // Hidden on the request
        let answer = asked(&app);
        view.wait_for("Safari en iPhone").unwrap();
        app_hides(true);
        view.run_for(ARMED).unwrap();
        assert!(!shows_code(&view));
        view.press(REJECT).unwrap();
        assert!(!answer.await.unwrap());
        assert!(!on_screen(&app) && !shows_code(&view));

        // From the Dock or the tray on the request
        let answer = asked(&app);
        brought_back(&app).await;
        view.wait_for("Safari en iPhone").unwrap();
        assert!(native::show(app.handle()));
        view.run_for(ARMED).unwrap();
        view.press(REJECT).unwrap();
        assert!(!answer.await.unwrap());
        assert!(on_screen(&app));
        view.wait_for("726 384").unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn without_it_only_the_webview_asks() {
        let mut view = start("connected");
        let app = app(false, &view);
        let (requested, expired) = (
            heard(&app, approvals::REQUESTED),
            heard(&app, approvals::EXPIRED),
        );

        let handle = app.handle().clone();
        let before = requested.clone();
        let answer = tokio::spawn(async move {
            let notify = || assert!(before.lock().unwrap().is_empty(), "asked before notifying");
            approvals::request(&handle, "iPhone", "Safari", notify).await
        });
        tokio::time::timeout(GONE, async {
            while requested.lock().unwrap().is_empty() {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("the webview wasn't asked");
        let request: serde_json::Value =
            serde_json::from_str(&requested.lock().unwrap()[0]).unwrap();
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
}
