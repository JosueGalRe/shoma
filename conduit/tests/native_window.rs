//! The native window's screens and buttons, on NSH's headless driver: no window opens.
#![cfg(native_window)]

use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, SystemTime},
};

use conduit::{
    manager::ConduitState,
    native::{fixtures, host, root},
    persistence::DeviceEntry,
    updates::{Failure, Release, Stage, Status},
};
use nsh_core::{
    main_thread::MainThreadTask,
    platform::{Idiom, Locale, Os},
    prelude::{point, px, size, AccessibilityRole},
    time::Clock,
    ApproxTextEngine, Checked, EventKind, EventPayload, FontSmoothing, LayoutAnimation,
    ModalAnimation, MountBatch, MountItem, NodeId,
};
use nsh_engine::{Engine, EngineConfig, MountSink};
use nsh_testing::{Headless, Screen};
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
    if let Some(release) = fixtures::release(fixture) {
        let stage = match fixture {
            "update-downloading" => Stage::Downloading { percent: Some(64) },
            "update-unknown-size" => Stage::Downloading { percent: None },
            "update-approval" => Stage::Installing,
            "update-error" => Stage::Failed {
                failure: Failure::Download,
            },
            "update-not-installed" => Stage::Failed {
                failure: Failure::NotInstalled,
            },
            _ => Stage::Offered,
        };
        app.send_host_event(host::UPDATE, json!(Status { release, stage }))
            .unwrap();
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
    let (retries, closes) = (posts(&app, host::RETRY), posts(&app, host::CLOSE));
    #[cfg(windows)]
    let drags = posts(&app, host::DRAG);

    app.wait_for("role:button[Reintentar]").unwrap();
    app.press("role:button[Reintentar]").unwrap();
    assert_eq!(retries.load(Ordering::SeqCst), 1);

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

/// Whether the accessibility tree has what `selector` names. A selector that can't be read or matches several is an error.
fn is_read(app: &Headless, selector: &str) -> bool {
    let found = app.screen().accessibility(Some(selector));
    found.unwrap().is_some()
}

/// Of the window and the dialogs, only `dialog` is read, by something that no other has. Without it, only the window is.
fn reads_only(app: &Headless, dialog: Option<&str>) {
    for name in [AUTOSTART, REVOKE_IPHONE, CANCEL, INSTALL, AUTHORIZE] {
        assert_eq!(
            is_read(app, name),
            dialog == Some(name),
            "{name}, {dialog:?}"
        );
    }
    for name in [
        "text:Sho’ma",
        SETTINGS,
        "text:Código de conexión",
        "text:726 384",
        "role:button[Copiar código]",
        "role:image[Código QR para conectar tu teléfono]",
        "text:Relay conectado",
        DEVICES,
    ] {
        assert_eq!(is_read(app, name), dialog.is_none(), "{name}, {dialog:?}");
    }
}

#[test]
fn only_the_dialog_on_top_is_read() {
    let mut app = start("connected");
    send_devices(&mut app, &fixtures::devices("devices")[..2]);
    app.wait_for("role:button[Copiar código]").unwrap();
    app.settle();
    reads_only(&app, None);

    let request = |app: &mut Headless, under: Option<&str>| {
        ask(app, "a", "Safari");
        app.settle();
        reads_only(app, Some(AUTHORIZE));
        app.send_host_event(host::APPROVAL_EXPIRED, json!("a"))
            .unwrap();
        app.settle();
        reads_only(app, under);
    };
    request(&mut app, None);

    app.press(SETTINGS).unwrap();
    app.settle();
    reads_only(&app, Some(AUTOSTART));
    request(&mut app, Some(AUTOSTART));
    show(&mut app, "update-flow");
    app.settle();
    reads_only(&app, Some(INSTALL));
    request(&mut app, Some(INSTALL));
    app.send_host_event(host::UPDATE, json!(null)).unwrap();
    app.settle();
    reads_only(&app, Some(AUTOSTART));
    app.press_key("escape").unwrap();
    app.settle();
    reads_only(&app, None);

    app.press(DEVICES).unwrap();
    app.settle();
    reads_only(&app, Some(REVOKE_IPHONE));
    ask_to_revoke(&mut app, REVOKE_IPHONE);
    app.settle();
    reads_only(&app, Some(CANCEL));
    request(&mut app, Some(CANCEL));
    app.press_key("escape").unwrap();
    app.settle();
    reads_only(&app, Some(REVOKE_IPHONE));
    app.press_key("escape").unwrap();
    app.settle();
    reads_only(&app, None);

    // A window that is up only for the request
    app.send_host_event(host::CODE_VISIBLE, json!(false))
        .unwrap();
    ask(&mut app, "a", "Safari");
    app.settle();
    reads_only(&app, Some(AUTHORIZE));
}

#[test]
fn a_key_or_click_meant_for_something_else_answers_nothing() {
    let mut app = start("connected");
    let (answers, closes) = (answers(&app), posts(&app, host::CLOSE));
    app.wait_for("role:button[Copiar código]").unwrap();
    app.press_key("tab").unwrap();
    app.press_key("tab").unwrap();
    app.press_key("return").unwrap();
    assert_eq!(closes.load(Ordering::SeqCst), 1, "a button has the focus");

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
    assert_eq!(closes.load(Ordering::SeqCst), 1);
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

const DEVICES: &str = "role:button[Dispositivos vinculados]";
const CANCEL: &str = "role:button[Cancelar]";
const REVOKE: &str = "role:button[Revocar]";
const REVOKE_QUESTION: &str = "¿Revocar el acceso?";
const REVOKE_FAILED: &str = "No se pudo revocar el acceso.";
const REVOKE_IPHONE: &str = "role:button[Revocar iPhone · Safari]";
const REVOKE_ANDROID: &str = "role:button[Revocar Android · Chrome]";

fn send_devices(app: &mut Headless, devices: &[DeviceEntry]) {
    app.send_host_event(host::DEVICES, json!(devices)).unwrap();
}

/// The app's answer to the revocation number `attempt`
fn end_revocation(app: &mut Headless, attempt: u64, revoked: bool) {
    let ended = json!({ "attempt": attempt, "revoked": revoked });
    app.send_host_event(host::REVOKE_ENDED, ended).unwrap();
}

/// The connected window with `devices` open, and the identities it asks to revoke, in attempts from 1
fn open_devices(devices: &[DeviceEntry]) -> (Headless, Arc<Mutex<Vec<String>>>) {
    let mut app = start("connected");
    let revoked = Arc::new(Mutex::new(Vec::new()));
    let posted = revoked.clone();
    app.host().handle(host::REVOKE_DEVICE, move |call| {
        let identity = call.data()["identity"].as_str().unwrap().to_string();
        let mut posted = posted.lock().unwrap();
        posted.push(identity);
        assert_eq!(call.data()["attempt"], posted.len());
    });
    let listed = posts(&app, host::LIST_DEVICES);
    app.wait_for(DEVICES).unwrap();
    app.press(DEVICES).unwrap();
    assert_eq!(listed.load(Ordering::SeqCst), 1);
    send_devices(&mut app, devices);
    app.wait_for("role:button[Cerrar]").unwrap();
    app.settle();
    (app, revoked)
}

fn ask_to_revoke(app: &mut Headless, button: &str) {
    app.run_for(ARMED).unwrap();
    app.press(button).unwrap();
    app.wait_for(REVOKE_QUESTION).unwrap();
}

#[test]
fn the_devices_say_who_they_are_and_close() {
    let devices = fixtures::devices("devices");
    let (mut app, _) = open_devices(&devices[..2]);
    for text in [
        "Pueden volver a conectarse sin pedir permiso.",
        "iPhone · Safari",
        "Android · Chrome",
    ] {
        app.wait_for(text).unwrap();
    }
    app.send_host_event(host::LANGUAGE, json!("en")).unwrap();
    app.wait_for("They can reconnect without asking for permission.")
        .unwrap();
    app.send_host_event(host::LANGUAGE, json!("es")).unwrap();
    app.press_key("escape").unwrap();
    app.wait_for_gone("iPhone · Safari", GONE).unwrap();

    send_devices(&mut app, &[]);
    app.press(DEVICES).unwrap();
    app.wait_for("No hay dispositivos autorizados.").unwrap();
    // A phone is approved while it's open
    send_devices(&mut app, &devices[..1]);
    app.wait_for("iPhone · Safari").unwrap();
    app.wait_for_gone("No hay dispositivos autorizados.", GONE)
        .unwrap();

    // Closing the window closes it too
    app.send_host_event(host::CLOSED, json!(null)).unwrap();
    app.wait_for_gone("iPhone · Safari", GONE).unwrap();
}

#[test]
fn devices_that_cannot_be_read_are_not_an_empty_list() {
    let (mut app, _) = open_devices(&[]);
    app.send_host_event(host::DEVICES, json!(null)).unwrap();
    app.wait_for("No se pudieron leer los dispositivos.")
        .unwrap();
    assert!(!app.screen().shows("No hay dispositivos autorizados."));
    let listed = posts(&app, host::LIST_DEVICES);
    app.press("role:button[Reintentar]").unwrap();
    assert_eq!(listed.load(Ordering::SeqCst), 1);
    send_devices(&mut app, &fixtures::devices("devices"));
    app.wait_for("iPhone · Safari").unwrap();
}

#[test]
fn a_long_list_scrolls_in_its_frame_and_the_keyboard_reaches_the_last() {
    let devices: Vec<_> = (0..20)
        .map(|n| DeviceEntry {
            identity: format!("device-{n}"),
            device: format!("Teléfono {n} {}", "larguísimo ".repeat(9)),
            ..fixtures::devices("devices")[0].clone()
        })
        .collect();
    let (mut app, revoked) = open_devices(&devices);
    for node in app.screen().layout_nodes() {
        if node
            .text
            .is_some_and(|text| text.text.text.starts_with("Teléfono"))
        {
            let (at, size) = (node.bounds.origin, node.bounds.size);
            assert!(at.x.0 + size.width.0 <= 415.0, "{:?}", node.bounds);
            assert!(size.height.0 < 38.0, "{:?}", node.bounds);
        }
    }
    // Back from the button that closes it
    app.run_for(ARMED).unwrap();
    app.press_key("shift+tab").unwrap();
    app.press_key("return").unwrap();
    app.wait_for(REVOKE_QUESTION).unwrap();
    app.run_for(ARMED).unwrap();
    app.press(REVOKE).unwrap();
    assert_eq!(*revoked.lock().unwrap(), ["device-19"]);
}

#[test]
fn only_the_confirmed_device_is_revoked_and_its_question_waits_for_the_app() {
    let mut devices = fixtures::devices("devices");
    // The other Android
    devices.pop();
    let all = devices.clone();
    let (mut app, revoked) = open_devices(&devices);

    for cancel in ["button", "escape", "window"] {
        ask_to_revoke(&mut app, REVOKE_ANDROID);
        app.wait_for("Chrome en Android").unwrap();
        // The second click of a double click, and keys that were on their way
        app.pause_clock().unwrap();
        app.press(REVOKE).unwrap();
        app.press_key("return").unwrap();
        app.press_key("space").unwrap();
        app.resume_clock().unwrap();
        app.run_for(ARMED).unwrap();
        match cancel {
            "button" => app.press(CANCEL).unwrap(),
            "escape" => app.press_key("escape").unwrap(),
            _ => app.send_host_event(host::CLOSED, json!(null)).unwrap(),
        }
        app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();
        assert!(revoked.lock().unwrap().is_empty(), "{cancel} revoked it");
    }
    app.press(DEVICES).unwrap();

    ask_to_revoke(&mut app, REVOKE_ANDROID);
    app.run_for(ARMED).unwrap();
    app.press(REVOKE).unwrap();
    app.press(REVOKE).unwrap();
    app.press(CANCEL).unwrap();
    app.press_key("escape").unwrap();
    assert_eq!(*revoked.lock().unwrap(), ["fixture-android"]);
    assert!(app.screen().shows(REVOKE_QUESTION), "nobody answered yet");

    devices.remove(1);
    send_devices(&mut app, &devices);
    app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();
    app.wait_for_gone("Android · Chrome", GONE).unwrap();
    assert!(app.screen().shows("iPhone · Safari"));

    // It comes back approved again, and nothing asks by itself
    send_devices(&mut app, &all);
    app.wait_for("Android · Chrome").unwrap();
    app.run_for(ARMED).unwrap();
    assert!(!app.screen().shows(REVOKE_QUESTION));
    assert_eq!(revoked.lock().unwrap().len(), 1);
}

#[test]
fn devices_that_look_the_same_are_told_apart_without_their_identity() {
    let mut devices = fixtures::devices("devices");
    let (mut app, revoked) = open_devices(&devices);
    for name in [
        "iPad · Safari · #2",
        "iPad · Safari · #3",
        "Android · Chrome · #1",
        "Android · Chrome · #4",
        "iPhone · Safari",
    ] {
        app.wait_for(&format!("role:button[Revocar {name}]"))
            .unwrap();
    }
    let shown = texts(&app);
    let dated = |tag: &str| {
        shown
            .iter()
            .any(|text| text.starts_with("Autorizado el ") && text.ends_with(tag))
    };
    assert!(dated(" · #2") && dated(" · #3"), "{shown:?}");

    ask_to_revoke(&mut app, "role:button[Revocar iPad · Safari · #3]");
    app.wait_for("#3 · Safari en iPad").unwrap();
    // The list changes behind, and the question and its device keep their number
    devices.reverse();
    let other = devices
        .iter()
        .position(|device| device.identity == "fixture-gemelo-1");
    devices.remove(other.unwrap());
    send_devices(&mut app, &devices);
    app.settle();
    assert!(app.screen().shows("#3 · Safari en iPad"));
    app.run_for(ARMED).unwrap();
    app.press(REVOKE).unwrap();
    assert_eq!(*revoked.lock().unwrap(), ["fixture-gemelo-2"]);
    end_revocation(&mut app, 1, false);
    app.settle();
    app.press(CANCEL).unwrap();
    app.wait_for("role:button[Revocar iPad · Safari · #3]")
        .unwrap();

    // The only one now, it needs no more than its name once the list opens again
    app.press_key("escape").unwrap();
    app.wait_for_gone("iPad · Safari", GONE).unwrap();
    app.press(DEVICES).unwrap();
    app.wait_for("role:button[Revocar iPad · Safari]").unwrap();
    assert!(!texts(&app).iter().any(|text| text.contains("gemelo")));
}

#[test]
fn a_revocation_that_fails_says_so_and_can_be_tried_again() {
    let (mut app, revoked) = open_devices(&fixtures::devices("devices"));
    ask_to_revoke(&mut app, REVOKE_IPHONE);
    app.run_for(ARMED).unwrap();
    app.press(REVOKE).unwrap();
    end_revocation(&mut app, 7, false);
    app.settle();
    assert!(!app.screen().shows(REVOKE_FAILED));
    end_revocation(&mut app, 1, false);
    app.wait_for(REVOKE_FAILED).unwrap();
    app.press(REVOKE).unwrap();
    assert_eq!(revoked.lock().unwrap().len(), 2);
    end_revocation(&mut app, 2, false);
    app.settle();
    app.press(CANCEL).unwrap();
    app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();

    ask_to_revoke(&mut app, REVOKE_IPHONE);
    assert!(app
        .screen()
        .shows("Se cerrará cualquier sesión de este dispositivo."));
}

#[test]
fn a_revocation_ends_with_its_answer_and_not_with_the_list() {
    let devices = fixtures::devices("devices");
    let (mut app, revoked) = open_devices(&devices);
    let listed = posts(&app, host::LIST_DEVICES);
    let revoke = |app: &mut Headless| {
        ask_to_revoke(app, REVOKE_IPHONE);
        app.run_for(ARMED).unwrap();
        app.press(REVOKE).unwrap();
    };

    // The list never says it's gone, or the phone was approved again meanwhile
    for (attempt, list) in [(1, None), (2, Some(&devices))] {
        revoke(&mut app);
        if let Some(list) = list {
            send_devices(&mut app, list);
        }
        app.settle();
        assert!(app.screen().shows(REVOKE_QUESTION));
        end_revocation(&mut app, attempt, true);
        app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();
        assert_eq!(listed.load(Ordering::SeqCst), attempt as usize);
        assert!(app.screen().shows("iPhone · Safari"));
    }

    // The window closes and the same question opens again: what the one before got is not for it
    for (attempt, late) in [(3, false), (5, true)] {
        revoke(&mut app);
        app.send_host_event(host::CLOSED, json!(null)).unwrap();
        app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();
        app.press(DEVICES).unwrap();
        ask_to_revoke(&mut app, REVOKE_IPHONE);
        end_revocation(&mut app, attempt, late);
        app.run_for(ARMED).unwrap();
        assert!(app.screen().shows(REVOKE_QUESTION) && !app.screen().shows(REVOKE_FAILED));
        app.press(REVOKE).unwrap();
        end_revocation(&mut app, attempt, late);
        app.settle();
        assert!(app.screen().shows(REVOKE_QUESTION) && !app.screen().shows(REVOKE_FAILED));
        end_revocation(&mut app, attempt + 1, true);
        app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();
    }
    assert_eq!(revoked.lock().unwrap().len(), 6);
}

#[test]
fn the_second_click_that_rejects_a_request_does_not_cancel_a_revocation() {
    let (mut app, revoked) = open_devices(&fixtures::devices("devices"));
    let answers = answers(&app);
    // One the user opens takes a click at once
    ask_to_revoke(&mut app, REVOKE_IPHONE);
    app.press(CANCEL).unwrap();
    app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();

    for (id, cancel) in [("a", "button"), ("b", "key"), ("c", "escape")] {
        ask_to_revoke(&mut app, REVOKE_IPHONE);
        ask(&mut app, id, "Firefox");
        app.wait_for("Firefox en iPhone").unwrap();
        app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();
        app.run_for(ARMED).unwrap();
        app.press(REJECT).unwrap();
        app.wait_for(REVOKE_QUESTION).unwrap();
        app.pause_clock().unwrap();
        app.press(CANCEL).unwrap();
        assert!(app.screen().shows(REVOKE_QUESTION), "it was cancelled");
        match cancel {
            "button" => {
                app.resume_clock().unwrap();
                app.run_for(ARMED).unwrap();
                app.press(CANCEL).unwrap();
            }
            "key" => {
                app.press_key("tab").unwrap();
                app.press_key("return").unwrap();
                app.resume_clock().unwrap();
            }
            _ => {
                app.press_key("escape").unwrap();
                app.resume_clock().unwrap();
            }
        }
        app.wait_for_gone(REVOKE_QUESTION, GONE)
            .unwrap_or_else(|error| panic!("{cancel}: {error}"));
    }
    assert_eq!(
        *answers.lock().unwrap(),
        ["a", "b", "c"].map(|id| answered(id, false))
    );
    assert!(revoked.lock().unwrap().is_empty());
}

#[test]
fn a_request_goes_before_a_revocation_and_answers_only_itself() {
    let devices = fixtures::devices("devices");
    let (mut app, revoked) = open_devices(&devices[..2]);
    let answers = answers(&app);
    ask_to_revoke(&mut app, REVOKE_IPHONE);
    app.run_for(ARMED).unwrap();

    ask(&mut app, "a", "Firefox");
    app.wait_for("Firefox en iPhone").unwrap();
    app.wait_for_gone(REVOKE_QUESTION, GONE).unwrap();
    // The list changes behind, and the question is still about the same device
    let mut changed = devices[1..5].to_vec();
    changed.push(devices[0].clone());
    send_devices(&mut app, &changed);
    app.run_for(ARMED).unwrap();
    for key in ["return", "space", "escape"] {
        app.press_key(key).unwrap();
    }
    assert!(app.screen().shows("Firefox en iPhone"));
    // Its second click falls where the question comes back
    app.press(AUTHORIZE).unwrap();
    app.pause_clock().unwrap();
    app.resume_clock().unwrap();
    app.wait_for(REVOKE_QUESTION).unwrap();
    app.press(REVOKE).unwrap();
    assert_eq!(*answers.lock().unwrap(), [answered("a", true)]);
    assert!(revoked.lock().unwrap().is_empty());

    app.run_for(ARMED).unwrap();
    assert!(app.screen().shows("Safari en iPhone"));
    app.press(REVOKE).unwrap();
    assert_eq!(*revoked.lock().unwrap(), ["fixture-iphone"]);

    // The app answers while another request waits
    ask(&mut app, "b", "Opera");
    app.wait_for("Opera en iPhone").unwrap();
    send_devices(&mut app, &devices[1..2]);
    app.send_host_event(host::APPROVAL_EXPIRED, json!("b"))
        .unwrap();
    app.wait_for_gone("Opera en iPhone", GONE).unwrap();
    app.run_for(ARMED).unwrap();
    assert!(!app.screen().shows(REVOKE_QUESTION));
    ask_to_revoke(&mut app, REVOKE_ANDROID);
}

const SETTINGS: &str = "role:button[Ajustes]";
const LANGUAGE: &str = "role:combobox[Idioma]";
const OPTIONS: &str = "role:listbox[Idioma]";
const ENGLISH: &str = "role:option[Inglés]";
const SPANISH: &str = "role:option[Español]";
const AUTOSTART: &str = "role:switch[Iniciar Conduit con el sistema]";
const CHECK: &str = "role:button[Buscar actualizaciones]";
const CHECKING: &str = "role:button[Buscando…]";
const UP_TO_DATE: &str = "Tienes la última versión.";
/// Longer than the list takes to go
const FADED: Duration = Duration::from_millis(200);
const NOT_CHANGED: &str = "No se pudo cambiar este ajuste.";

/// What the window posted as `name`
fn posted(app: &Headless, name: &str) -> Arc<Mutex<Vec<serde_json::Value>>> {
    let posted = Arc::new(Mutex::new(Vec::new()));
    let posts = posted.clone();
    app.host().handle(name, move |call| {
        posts.lock().unwrap().push(call.data().clone());
    });
    posted
}

fn open_settings(app: &mut Headless) {
    app.wait_for(SETTINGS).unwrap();
    app.press(SETTINGS).unwrap();
    app.wait_for(LANGUAGE).unwrap();
    app.send_host_event(host::AUTOSTART, json!({ "enabled": false }))
        .unwrap();
    app.settle();
}

fn is_on(app: &Headless) -> bool {
    app.screen().accessibility_state(AUTOSTART).unwrap().checked == Some(Checked::True)
}

#[test]
fn the_settings_open_here_and_close_with_their_button_escape_or_the_window() {
    let mut app = start("connected");
    app.send_host_event(host::VERSION, json!("0.3.0")).unwrap();
    let read = posts(&app, host::READ_AUTOSTART);
    for (opened, close) in ["button", "escape", "window"].into_iter().enumerate() {
        open_settings(&mut app);
        assert_eq!(read.load(Ordering::SeqCst), opened + 1);
        assert!(app.screen().shows("Conduit 0.3.0"));
        match close {
            "button" => app.press("role:button[Cerrar] >> nth=0").unwrap(),
            "escape" => app.press_key("escape").unwrap(),
            _ => app.send_host_event(host::CLOSED, json!(null)).unwrap(),
        }
        app.wait_for_gone(LANGUAGE, GONE).unwrap();
    }

    open_settings(&mut app);
    app.press("role:button[GitHub]").unwrap();
    assert_eq!(
        app.screen().opened_urls(),
        ["https://github.com/JosueGalRe/shoma"]
    );
}

/// So the second click of a double click on the button is on another title bar, which mustn't take it for its own
#[cfg(target_os = "macos")]
#[test]
fn the_title_bar_of_what_opens_is_where_the_headers_buttons_were() {
    use nsh_core::prelude::{Bounds, Points};

    let mut app = start("connected");
    let title_bars = |app: &Headless, button: Bounds<Points>| {
        let name = conduit::native::double_click::NAME;
        let bars = (0..app.screen().count(&format!("id:{name}")).unwrap()).map(|nth| {
            let bar = app.screen().layout(&format!("id:{name} >> nth={nth}"));
            bar.unwrap().unwrap().bounds
        });
        bars.filter(|bar| bar.contains(&button.center())).count()
    };
    let [settings, close] = [SETTINGS, "role:button[Cerrar] >> nth=0"]
        .map(|button| app.screen().layout(button).unwrap().unwrap().bounds);
    assert_eq!(
        (title_bars(&app, settings), title_bars(&app, close)),
        (0, 0)
    );
    app.press(SETTINGS).unwrap();
    app.wait_for(LANGUAGE).unwrap();
    assert_eq!(title_bars(&app, settings), 1);
    app.send_host_event(host::CLOSED, json!(null)).unwrap();
    app.wait_for_gone(LANGUAGE, GONE).unwrap();
    assert_eq!(title_bars(&app, settings), 0);

    ask(&mut app, "a", "Safari");
    app.wait_for("Safari en iPhone").unwrap();
    assert_eq!(
        (title_bars(&app, settings), title_bars(&app, close)),
        (1, 1)
    );
}

#[test]
fn the_language_changes_once_the_app_has_it() {
    let mut app = start("connected");
    let chosen = posted(&app, host::SET_LANGUAGE);
    open_settings(&mut app);
    app.press(LANGUAGE).unwrap();
    app.wait_for(ENGLISH).unwrap();
    assert!(app.screen().selected(SPANISH).unwrap());
    app.press(ENGLISH).unwrap();
    app.wait_for_gone(OPTIONS, GONE).unwrap();
    assert_eq!(*chosen.lock().unwrap(), ["en"]);
    assert!(app.screen().shows("Español"), "nobody stored it yet");

    app.send_host_event(host::LANGUAGE, json!("en")).unwrap();
    app.wait_for("role:combobox[Language]").unwrap();
    assert!(app.screen().shows("English") && app.screen().shows("Settings"));
    // The one it has already asks for nothing
    app.press("role:combobox[Language]").unwrap();
    app.wait_for("role:option[English]").unwrap();
    app.press("role:option[English]").unwrap();
    app.wait_for_gone("role:listbox[Language]", GONE).unwrap();
    assert_eq!(chosen.lock().unwrap().len(), 1);
}

#[test]
fn the_keyboard_chooses_a_language_and_escape_closes_the_list_first() {
    let mut app = start("connected");
    let chosen = posted(&app, host::SET_LANGUAGE);
    open_settings(&mut app);
    // From the button that closes the settings to the language
    for _ in 0..2 {
        app.press_key("tab").unwrap();
    }
    for open in ["return", "space", "down", "up"] {
        app.press_key(open).unwrap();
        app.wait_for(OPTIONS)
            .unwrap_or_else(|error| panic!("{open}: {error}"));
        app.settle();
        app.press_key("down").unwrap();
        app.press_key("escape").unwrap();
        app.wait_for_gone(OPTIONS, GONE).unwrap();
        assert!(app.screen().shows("Ajustes"), "{open}");
        assert!(chosen.lock().unwrap().is_empty(), "{open}");
    }

    // The one in use has the keyboard at once
    app.press_key("return").unwrap();
    app.wait_for(OPTIONS).unwrap();
    app.press_key("return").unwrap();
    app.wait_for_gone(OPTIONS, GONE).unwrap();
    assert!(chosen.lock().unwrap().is_empty());

    app.press_key("tab").unwrap();
    app.press_key("shift+tab").unwrap();
    app.press_key("return").unwrap();
    app.wait_for(OPTIONS).unwrap();
    app.press_key("tab").unwrap();
    app.wait_for_gone(OPTIONS, GONE).unwrap();
    app.press_key("return").unwrap();
    app.wait_for(OPTIONS).unwrap();
    for key in ["end", "up", "up", "home", "down"] {
        app.press_key(key).unwrap();
    }
    app.press_key("return").unwrap();
    app.wait_for_gone(OPTIONS, GONE).unwrap();
    assert_eq!(*chosen.lock().unwrap(), ["en"]);

    app.press_key("escape").unwrap();
    app.wait_for_gone(LANGUAGE, GONE).unwrap();
}

#[test]
fn the_switch_shows_what_the_system_has() {
    let mut app = start("connected");
    let changes = posted(&app, host::SET_AUTOSTART);
    let answer = |app: &mut Headless, enabled: Option<bool>, attempt: u64, failed: bool| {
        let read = json!({ "enabled": enabled, "attempt": attempt, "failed": failed });
        app.send_host_event(host::AUTOSTART, read).unwrap();
        app.settle();
    };
    open_settings(&mut app);
    app.press(AUTOSTART).unwrap();
    app.press(AUTOSTART).unwrap();
    app.settle();
    assert_eq!(
        *changes.lock().unwrap(),
        [json!({ "enable": true, "attempt": 1 })]
    );
    assert!(!is_on(&app), "nobody answered yet");
    answer(&mut app, Some(false), 1, true);
    app.wait_for(NOT_CHANGED).unwrap();
    assert!(!is_on(&app));

    app.press(AUTOSTART).unwrap();
    app.wait_for_gone(NOT_CHANGED, GONE).unwrap();
    answer(&mut app, Some(true), 2, false);
    assert!(is_on(&app));
    app.press(AUTOSTART).unwrap();
    assert_eq!(changes.lock().unwrap()[2]["enable"], false);

    // Closed before the answer: the state counts, its failure doesn't
    app.press_key("escape").unwrap();
    app.wait_for_gone(LANGUAGE, GONE).unwrap();
    app.press(SETTINGS).unwrap();
    app.wait_for(LANGUAGE).unwrap();
    answer(&mut app, Some(true), 3, true);
    assert!(is_on(&app) && !app.screen().shows(NOT_CHANGED));

    app.send_host_event(host::AUTOSTART, json!({ "enabled": null }))
        .unwrap();
    app.wait_for("No se pudo leer este ajuste.").unwrap();
    app.press_key("tab").unwrap();
    assert!(!is_on(&app));
    assert_eq!(changes.lock().unwrap().len(), 3);
}

#[test]
fn a_check_for_updates_always_says_how_it_ended() {
    let mut app = start("connected");
    let checks = posted(&app, host::CHECK_UPDATE);
    let answer = |app: &mut Headless, attempt: u64, failed: bool, version: Option<&str>| {
        let checked = json!({ "attempt": attempt, "failed": failed, "version": version });
        app.send_host_event(host::UPDATE_CHECKED, checked).unwrap();
        app.settle();
    };
    open_settings(&mut app);
    let before = app.screen().layout(CHECK).unwrap();
    for (attempt, failed, version, text) in [
        (1, false, None, UP_TO_DATE),
        (2, true, None, "No se pudo buscar."),
        (3, false, Some("0.3.1"), "Versión 0.3.1 disponible."),
    ] {
        app.press(CHECK).unwrap();
        app.wait_for(CHECKING).unwrap();
        app.press(CHECKING).unwrap();
        assert_eq!(checks.lock().unwrap().len(), attempt);
        answer(&mut app, attempt as u64, failed, version);
        app.wait_for(text).unwrap();
        assert_eq!(app.screen().layout(CHECK).unwrap(), before);
    }

    // Closed meanwhile: what it finds is not for the settings that open next
    app.press(CHECK).unwrap();
    app.send_host_event(host::CLOSED, json!(null)).unwrap();
    app.wait_for_gone(LANGUAGE, GONE).unwrap();
    open_settings(&mut app);
    app.wait_for(CHECK).unwrap();
    answer(&mut app, 4, true, None);
    assert!(!app.screen().shows("No se pudo buscar."));
    app.press(CHECK).unwrap();
    answer(&mut app, 4, true, None);
    app.wait_for(CHECKING).unwrap();
    answer(&mut app, 5, false, None);
    app.wait_for(UP_TO_DATE).unwrap();
}

#[test]
fn the_list_that_opens_again_before_it_is_gone_starts_over() {
    let mut app = start("connected");
    let chosen = posted(&app, host::SET_LANGUAGE);
    let opacity = |app: &Headless, language: &str| {
        let style = app.screen().view_style(&format!("id:chosen-{language}"));
        style.unwrap().unwrap().opacity
    };
    open_settings(&mut app);
    for _ in 0..2 {
        app.press_key("tab").unwrap();
    }
    app.press_key("return").unwrap();
    app.wait_for(OPTIONS).unwrap();
    app.run_for(ARMED).unwrap();
    app.pause_clock().unwrap();

    // Escape forgets where the keyboard was: it's back on Spanish, which asks for nothing,
    // too when it never moved
    for key in ["down", "escape", "return", "escape", "return"] {
        app.press_key(key).unwrap();
        assert!(app.screen().matches(OPTIONS).unwrap(), "{key}");
    }
    app.run_for(FADED).unwrap();
    assert!(
        app.screen().matches(OPTIONS).unwrap(),
        "the old fade took it"
    );
    app.press_key("return").unwrap();
    app.run_for(FADED).unwrap();
    assert!(!app.screen().matches(OPTIONS).unwrap());
    assert!(chosen.lock().unwrap().is_empty());

    // The new language arrives while the list fades
    for key in ["return", "down", "return"] {
        app.press_key(key).unwrap();
    }
    app.send_host_event(host::LANGUAGE, json!("en")).unwrap();
    app.press_key("return").unwrap();
    assert_eq!((opacity(&app, "en"), opacity(&app, "es")), (1.0, 0.0));
    app.run_for(FADED).unwrap();
    app.press_key("return").unwrap();
    assert_eq!(*chosen.lock().unwrap(), ["en"], "English has the keyboard");
    app.press_key("return").unwrap();
    app.press_key("up").unwrap();
    app.press_key("return").unwrap();
    assert_eq!(*chosen.lock().unwrap(), ["en", "es"]);
}

#[test]
fn a_request_goes_before_the_settings_and_their_list() {
    let mut app = start("connected");
    let answers = answers(&app);
    let (chosen, checks) = (
        posts(&app, host::SET_LANGUAGE),
        posts(&app, host::CHECK_UPDATE),
    );
    for (id, button) in [("a", AUTHORIZE), ("b", REJECT)] {
        if id == "a" {
            open_settings(&mut app);
        }
        app.press(LANGUAGE).unwrap();
        app.wait_for(OPTIONS).unwrap();
        app.settle();
        ask(&mut app, id, "Firefox");
        app.wait_for("Firefox en iPhone").unwrap();
        app.wait_for_gone(OPTIONS, GONE).unwrap();
        app.run_for(ARMED).unwrap();
        for key in ["down", "return", "space", "escape"] {
            app.press_key(key).unwrap();
        }
        assert!(app.screen().shows("Firefox en iPhone"));
        app.press(button).unwrap();
        app.pause_clock().unwrap();
        // The second click falls on these
        app.press(CHECK).unwrap();
        app.press("role:button[GitHub]").unwrap();
        app.resume_clock().unwrap();
        app.wait_for_gone("Firefox en iPhone", GONE).unwrap();
        assert!(app.screen().matches(LANGUAGE).unwrap(), "they closed");
        app.run_for(ARMED).unwrap();
    }
    assert_eq!(
        *answers.lock().unwrap(),
        [answered("a", true), answered("b", false)]
    );
    assert_eq!(chosen.load(Ordering::SeqCst), 0);
    assert_eq!(checks.load(Ordering::SeqCst), 0);
    assert!(app.screen().opened_urls().is_empty());
    app.press(CHECK).unwrap();
    assert_eq!(checks.load(Ordering::SeqCst), 1);
}

#[test]
fn the_settings_fit_their_panel_in_both_languages() {
    for language in conduit::tray::Language::ALL {
        let mut app = start("connected");
        app.send_host_event(host::VERSION, json!("0.3.0")).unwrap();
        open_settings(&mut app);
        app.press(AUTOSTART).unwrap();
        let read = json!({ "enabled": false, "attempt": 1, "failed": true });
        app.send_host_event(host::AUTOSTART, read).unwrap();
        app.press(CHECK).unwrap();
        let checked = json!({ "attempt": 2, "failed": false, "version": "10.10.10-beta.1" });
        app.send_host_event(host::UPDATE_CHECKED, checked).unwrap();
        app.send_host_event(host::LANGUAGE, json!(language.tag()))
            .unwrap();
        app.settle();
        let checks = [
            (language.autostart_failed(), 489.0),
            (language.update_available("10.10.10-beta…"), 298.0),
            (language.settings_version("0.3.0"), 298.0),
            (language.project_link(), 298.0),
        ];
        for (expected, right) in &checks {
            let mut matched = false;
            for node in app.screen().layout_nodes() {
                if node
                    .text
                    .is_some_and(|text| text.text.text.as_str() == expected.as_str())
                {
                    matched = true;
                    let (at, size) = (node.bounds.origin, node.bounds.size);
                    assert!(
                        at.x.0 + size.width.0 <= *right,
                        "{language:?} {expected:?} {:?}",
                        node.bounds
                    );
                    assert!(
                        at.y.0 + size.height.0 <= 339.0,
                        "{language:?} {expected:?} {:?}",
                        node.bounds
                    );
                }
            }
            assert!(
                matched,
                "{language:?}: missing {expected:?}; texts={:?}",
                app.screen()
                    .layout_nodes()
                    .into_iter()
                    .filter_map(|n| n.text.map(|t| t.text.text.clone()))
                    .collect::<Vec<_>>()
            );
        }
        // Footer indicators must stay inside their slots (x=24..172 and x=172..343).
        for node in app.screen().layout_nodes() {
            if let Some(text) = node.text {
                let (at, size) = (node.bounds.origin, node.bounds.size);
                if at.y.0 >= 340.0 && at.x.0 < 172.0 {
                    assert!(
                        at.x.0 + size.width.0 <= 172.0,
                        "{language:?} footer relay {:?} {:?}",
                        text.text.text,
                        node.bounds
                    );
                }
            }
        }
    }
}

/// The platform's side of the view: what it has to mount, and then to run on its main thread
enum Mounted {
    Batch(MountBatch),
    Task(MainThreadTask),
    /// The view waits for the next one
    Frame,
}

struct Platform(mpsc::Sender<Mounted>);

impl MountSink for Platform {
    fn submit(&self, batch: MountBatch) {
        let _ = self.0.send(Mounted::Batch(batch));
    }

    fn run_on_main_thread(&self, task: MainThreadTask) {
        let _ = self.0.send(Mounted::Task(task));
    }

    fn request_frame(&self) {
        let _ = self.0.send(Mounted::Frame);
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
    let engine = Engine::start(config, || ApproxTextEngine, Platform(sender)).unwrap();
    // Until the task for `word`: whether what came before it takes something away
    let task = |word: serde_json::Value| {
        host.send(host::PRESENT, word).unwrap();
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
                Mounted::Frame => {}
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
    let (shown, _) = task(json!(1));
    shown.run();
    assert_eq!(words.recv_timeout(GONE).unwrap(), json!(1));

    host.send(host::CODE_VISIBLE, json!(false)).unwrap();
    let (concealed, removes) = task(json!(2));
    assert!(removes, "the code goes in a batch before the task");
    let early = words.recv_timeout(Duration::from_millis(200));
    assert!(early.is_err(), "it said so before the platform mounted it");
    concealed.run();
    assert_eq!(words.recv_timeout(GONE).unwrap(), json!(2));
    if !cfg!(target_os = "macos") {
        return;
    }

    // To minimize the window, what is mounted must have reached the screen too
    let minimize = json!({ "minimize": 3 });
    host.send(host::CODE_VISIBLE, json!(true)).unwrap();
    task(json!(4)).0.run();
    assert_eq!(words.recv_timeout(GONE).unwrap(), json!(4));
    host.send(host::CODE_VISIBLE, json!(false)).unwrap();
    let (concealed, removes) = task(minimize.clone());
    assert!(removes, "the code goes in a batch before the task");
    let early = || words.recv_timeout(Duration::from_millis(200)).is_err();
    assert!(early(), "it said so before the platform mounted it");
    concealed.run();
    for _ in 0..2 {
        assert!(early(), "it said so before the screen had it");
        while !matches!(mounted.recv_timeout(GONE).unwrap(), Mounted::Frame) {}
        engine.control().frame();
    }
    assert_eq!(words.recv_timeout(GONE).unwrap(), minimize);
}

/// How `batch` takes `view` away, with the outermost view that goes with it: at once, unless that animation has a `delete`
fn removal(batch: &MountBatch, view: NodeId, parents: &HashMap<NodeId, NodeId>) -> LayoutAnimation {
    let gone: HashSet<_> = batch
        .items
        .iter()
        .filter_map(|item| match item {
            MountItem::Remove { id } | MountItem::Delete { id } => Some(*id),
            _ => None,
        })
        .collect();
    let root = std::iter::successors(Some(view), |id| parents.get(id).copied())
        .filter(|id| gone.contains(id))
        .last()
        .expect("the batch leaves it");
    let mut animation = LayoutAnimation::default();
    for item in &batch.items {
        match item {
            MountItem::LayoutAnimation(next) => animation = *next,
            MountItem::Remove { id } | MountItem::Delete { id } if *id == root => break,
            _ => {}
        }
    }

    animation
}

/// NSH animates all that a batch takes away, not only the list. A code that fades out would still be there once the
/// view says it has gone.
#[test]
fn the_code_goes_at_once_even_as_the_devices_change() {
    let (sender, mounted) = mpsc::channel();
    let config = EngineConfig {
        viewport: size(px(608.0), px(400.0)),
        clock: Clock::manual(SystemTime::UNIX_EPOCH),
        ..EngineConfig::new(root())
    };
    let host = config.host.clone();
    let engine = Engine::start(config, || ApproxTextEngine, Platform(sender)).unwrap();
    let mut screen = Screen::default();
    let mut parents = HashMap::new();
    let mut next = |screen: &mut Screen, found: &dyn Fn(&Screen) -> bool| loop {
        match mounted.recv_timeout(GONE).expect("nothing came") {
            Mounted::Batch(batch) => {
                screen.apply(&batch);
                for item in &batch.items {
                    if let MountItem::Insert { parent, child, .. } = item {
                        parents.insert(*child, *parent);
                    }
                }
                if found(screen) {
                    return (batch, parents.clone());
                }
            }
            Mounted::Task(task) => task.run(),
            Mounted::Frame => {}
        }
    };
    let shows_code = |screen: &Screen| screen.shows("726 384") && screen.matches("id:qr").unwrap();
    let devices = fixtures::devices("devices");

    for (name, data) in [
        (host::LANGUAGE, json!("es")),
        (host::CODE, json!("726384")),
        (host::WEB_URL, json!("https://loom.example")),
        (host::CONNECTION, fixtures::connection("connected").unwrap()),
        (host::CODE_VISIBLE, json!(true)),
        (host::DEVICES, json!(devices[..2])),
    ] {
        host.send(name, data).unwrap();
    }
    next(&mut screen, &shows_code);
    let code = ["text:726 384", "id:qr"].map(|view| screen.id(view).unwrap());
    let link = screen.press_target(DEVICES).unwrap().unwrap();
    engine
        .control()
        .dispatch_event(link, EventKind::Press, EventPayload::None);
    next(&mut screen, &|screen| {
        screen.matches(REVOKE_ANDROID).unwrap()
    });

    // On the engine's thread, which takes both only after this and in one turn: it handles all there is before `flush`
    // lets it commit
    let (control, changing) = (engine.control().clone(), host.clone());
    host.handle(host::PRESENTABLE, move |_| {
        control.flush(|_| {});
        changing
            .send(host::DEVICES, json!(fixtures::devices("devices")[..1]))
            .unwrap();
        changing.send(host::CODE_VISIBLE, json!(false)).unwrap();
    });
    host.send(host::PRESENT, json!(1)).unwrap();
    let (batch, parents) = next(&mut screen, &|screen| !shows_code(screen));

    assert!(
        !screen.matches(REVOKE_ANDROID).unwrap(),
        "both in one batch"
    );
    for view in code {
        let animation = removal(&batch, view, &parents);
        assert!(animation.update.is_some(), "the list still animates");
        assert_eq!(animation.delete, None, "the code fades out");
    }
}

/// Without a choice the app is told the system's language, which the window speaks
#[test]
fn the_app_hears_the_language_the_window_speaks() {
    for (system, tag, other) in [
        ("es-SV", "es", "en"),
        ("en-US", "en", "es"),
        ("fr-FR", "fr", "es"),
        ("ja-JP", "ja", "es"),
        ("sv-SE", "en", "es"),
    ] {
        let mut config = EngineConfig::new(root());
        config.environment.locale = Locale::parse(system).unwrap();
        let mut app = Headless::start(config).unwrap();
        let spoken = posted(&app, host::SPEAKS);
        for choice in [json!(other), json!(null)] {
            app.send_host_event(host::LANGUAGE, choice).unwrap();
            app.settle();
        }
        let spoken = spoken.lock().unwrap();
        assert_eq!(spoken[spoken.len() - 2..], [other, tag], "{system}");
    }
}

/// Requests from the app to the window and back
mod delivery {
    use conduit::{
        approvals,
        desktop::{
            testing::{self, turn, Handle},
            Desktop,
        },
        native::{self, answer_approval, app::App},
        preferences::{Preference, PreferencesFile},
    };

    use super::*;

    /// The app of this thread
    fn app(view: &Headless, preferences: PreferencesFile) -> Desktop {
        let runtime = tokio::runtime::Handle::current();
        let (app, _) = testing::app(&runtime, view.host().clone(), preferences);
        testing::hear(&app, view.host(), host::PRESENTABLE, native::presentable);
        app
    }

    /// As the manager asks for a device, with `notify` in place of its notification
    async fn request(app: &Desktop, notify: impl FnOnce()) -> bool {
        approvals::request(app, app.approvals(), "iPhone", "Safari", notify).await
    }

    fn asked(app: &Desktop) -> tokio::task::JoinHandle<bool> {
        let handle = app.clone();
        tokio::spawn(async move { request(&handle, || {}).await })
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_window_asks_and_answers() {
        let mut view = start("connected");
        let app = app(&view, PreferencesFile::new(None));
        testing::hear(&app, view.host(), host::APPROVAL_ANSWER, answer_approval);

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

        assert!(!app.approvals().is_waiting());
    }

    /// Once the app has done what others left for it
    fn on_screen(app: &Desktop) -> bool {
        assert!(turn(app));
        app.view().unwrap().presence().on_screen()
    }

    fn is_open(app: &Desktop) -> bool {
        assert!(turn(app));
        app.view().unwrap().presence().is_open()
    }

    fn shows_code(view: &Headless) -> bool {
        view.screen().shows("726 384") || view.screen().matches("id:qr").unwrap()
    }

    /// An app that is connected, with its window hidden as `--autostart` leaves it
    fn hidden() -> (Headless, Desktop) {
        let mut view = start("connected");
        view.send_host_event(host::CODE_VISIBLE, json!(false))
            .unwrap();
        view.wait_for_gone("726 384", GONE).unwrap();
        let app = app(&view, PreferencesFile::new(None));
        testing::hear(&app, view.host(), host::APPROVAL_ANSWER, answer_approval);
        (view, app)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn nothing_holds_the_app_once_its_view_goes() {
        let (mut view, app) = hidden();
        let answer = asked(&app);
        view.wait_for("Safari en iPhone").unwrap();
        answer.abort();
        let _ = answer.await;
        assert!(turn(&app));
        let handle = Handle::of(&app);
        drop((view, app));
        assert!(handle.app().is_none());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_hidden_window_shows_for_its_requests_only_and_never_the_code() {
        let (mut view, app) = hidden();
        for end in [Some(AUTHORIZE), Some(REJECT), None] {
            let (first, last) = (asked(&app), asked(&app));
            view.wait_for("Safari en iPhone").unwrap();
            view.run_for(ARMED).unwrap();
            assert!(on_screen(&app) && !is_open(&app));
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

        native::show(&app);
        view.wait_for("726 384").unwrap();
        view.wait_for("id:qr").unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_update_brings_no_window_and_is_there_when_the_user_opens_it() {
        let (mut view, app) = hidden();
        let release = fixtures::release("update-flow").unwrap();
        for stage in [Stage::Offered, Stage::Downloading { percent: Some(40) }] {
            let release = release.clone();
            native::send_update(&app, Some(&Status { release, stage }));
            view.settle();
            assert!(!on_screen(&app));
        }
        native::show(&app);
        view.wait_for("40\u{a0}%").unwrap();
        native::closed(&app);
        view.wait_for_gone(BAR, GONE).unwrap();
        assert!(!on_screen(&app));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_window_closed_with_the_devices_open_comes_up_for_a_request_without_them() {
        let (mut view, app) = hidden();
        native::show(&app);
        view.press(DEVICES).unwrap();
        send_devices(&mut view, &fixtures::devices("devices"));
        ask_to_revoke(&mut view, REVOKE_IPHONE);

        native::closed(&app);
        let answer = asked(&app);
        view.wait_for("Solicitud de conexión").unwrap();
        view.settle();
        assert!(on_screen(&app));
        assert!(!view.screen().shows("iPhone · Safari"));
        answer.abort();
        let _ = answer.await;
        view.run_for(ARMED).unwrap();
        assert!(!view.screen().shows(REVOKE_QUESTION));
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
        native::show(&app);
        view.wait_for("726 384").unwrap();
        let revisions = held_back(&view);
        let mut drawn = || {
            view.settle();
            let revision = revisions.recv_timeout(GONE).expect("the view said nothing");
            (revision, shows_code(&view))
        };

        // It closes, and at once a phone asks
        native::closed(&app);
        let answer = asked(&app);
        let (closed, code) = drawn();
        assert!(!on_screen(&app), "it came up before the view had drawn");
        assert!(!code, "the view said so with the code still drawn");
        native::presentable(&app, &closed);
        assert!(on_screen(&app));
        answer.abort();
        let _ = answer.await;
        assert!(!on_screen(&app));

        // It closes between the request and the view's word, which no longer counts
        native::show(&app);
        let answer = asked(&app);
        let (open, code) = drawn();
        assert!(code);
        native::closed(&app);
        native::presentable(&app, &open);
        assert!(!on_screen(&app), "the view had drawn the code");
        let (closed, code) = drawn();
        assert!(!code);
        native::presentable(&app, &closed);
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
        native::presentable(&app, &revision);
        view.settle();
        for revision in revisions.try_iter() {
            native::presentable(&app, &revision);
        }
        assert!(!on_screen(&app));

        // Nor does its word, or one asked for after it, bring the next one's, registered but not drawn yet
        let view = std::cell::RefCell::new(view);
        let request = request(&app, || {
            assert!(app.approvals().is_waiting());
            native::presentable(&app, &revision);
            view.borrow_mut().settle();
            for revision in revisions.try_iter() {
                native::presentable(&app, &revision);
            }
            assert!(!on_screen(&app), "it came up with nothing to answer");
        });
        let mut request = Box::pin(request);
        assert!(futures::poll!(&mut request).is_pending());
        view.borrow_mut().wait_for("Safari en iPhone").unwrap();
        assert!(!on_screen(&app));
        native::presentable(&app, &revisions.recv_timeout(GONE).unwrap());
        assert!(on_screen(&app));
    }

    #[tokio::test(start_paused = true)]
    async fn a_hidden_window_hides_again_when_nobody_answers() {
        let (view, app) = hidden();
        let request = request(&app, || {
            assert!(!on_screen(&app));
        });
        assert!(!request.await);
        assert!(!on_screen(&app) && !shows_code(&view));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn what_the_user_does_with_the_window_outlives_the_request() {
        let (mut view, app) = hidden();
        let mut request = |during: &dyn Fn()| {
            let answer = asked(&app);
            view.wait_for("Safari en iPhone").unwrap();
            view.run_for(ARMED).unwrap();
            // The window is up for it before the user does anything
            let started = std::time::Instant::now();
            while !on_screen(&app) {
                assert!(started.elapsed() < GONE, "the request didn't show it");
                view.settle();
            }
            during();
            view.press(REJECT).unwrap();
            view.wait_for_gone("Safari en iPhone", GONE).unwrap();
            answer
        };

        // From the tray or the Dock
        let answer = request(&|| native::show(&app));
        assert!(!answer.await.unwrap());
        assert!(on_screen(&app) && is_open(&app));

        // Already open
        let answer = request(&|| {});
        assert!(!answer.await.unwrap());
        assert!(on_screen(&app));

        let answer = request(&|| native::closed(&app));
        assert!(!answer.await.unwrap());
        assert!(!on_screen(&app));

        native::show(&app);
        native::resized(&app, true);
        let answer = request(&|| native::resized(&app, false));
        assert!(!answer.await.unwrap());
        assert!(!on_screen(&app), "it was minimized");
        view.settle();
        assert!(!shows_code(&view));
        native::resized(&app, false);
        view.wait_for("726 384").unwrap();
    }

    /// What AppKit posts as ⌘H, the menu, the Dock or a request hide the app or bring it back
    #[cfg(target_os = "macos")]
    fn app_hides(hidden: bool) {
        use nsh_platform_macos::{
            objc2_app_kit::{NSApplicationDidHideNotification, NSApplicationDidUnhideNotification},
            objc2_foundation::NSNotificationCenter,
        };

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
    #[cfg(target_os = "macos")]
    async fn brought_back(app: &Desktop) {
        tokio::time::timeout(GONE, async {
            while !on_screen(app) {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("the window didn't come up");
        app_hides(false);
    }

    #[cfg(target_os = "macos")]
    #[tokio::test(flavor = "multi_thread")]
    async fn a_request_leaves_an_app_hidden_with_command_h_as_it_was() {
        let (mut view, app) = hidden();
        native::app_hiding::follow(&app);
        native::show(&app);
        view.wait_for("726 384").unwrap();

        // Hidden before the request, whose window brings the app back
        app_hides(true);
        view.wait_for_gone("726 384", GONE).unwrap();
        for button in [Some(AUTHORIZE), Some(REJECT), None] {
            let answer = asked(&app);
            brought_back(&app).await;
            view.wait_for("Safari en iPhone").unwrap();
            view.settle();
            assert!(on_screen(&app) && !shows_code(&view));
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
        }
        app_hides(false);
        view.wait_for("726 384").unwrap();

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
        native::show(&app);
        view.run_for(ARMED).unwrap();
        view.press(REJECT).unwrap();
        assert!(!answer.await.unwrap());
        assert!(on_screen(&app));
        view.wait_for("726 384").unwrap();
    }

    #[tokio::test]
    async fn the_window_reads_what_was_chosen_and_does_without_it() {
        let dir = std::env::temp_dir().join(format!("conduit-test-{}", uuid::Uuid::new_v4()));
        let path = dir.join("preferences.json");
        let open = || {
            let view = start("connected");
            let app = app(&view, PreferencesFile::new(Some(path.clone())));
            native::send_language(&app, None);
            (view, app)
        };

        // Straight from 0.3.0: it speaks the system's, and writes nothing down
        let (mut view, _app) = open();
        view.settle();
        assert!(view.screen().shows("Código de conexión"));
        assert!(!path.exists());

        // As a Conduit with a webview left what was in it, with no moment
        let stored = json!({
            "language": "en",
            "dismissedVersion": "9.9.9",
            "chosenAt": { "language": 0, "dismissedVersion": 0 },
        });
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&path, stored.to_string()).unwrap();
        let (mut view, app) = open();
        view.wait_for("Connection code").unwrap();
        let preferences = app.preferences();
        assert_eq!(preferences.read().dismissed_version.unwrap().value, "9.9.9");
        native::send_language(&app, Some("es"));
        view.wait_for("Código de conexión").unwrap();

        // It can't be stored, and the window speaks it anyway
        let next = dir.join("preferences.tmp");
        std::fs::create_dir_all(next.join("kept")).unwrap();
        native::send_language(&app, Some("en"));
        view.wait_for("Connection code").unwrap();
        let stored = PreferencesFile::new(Some(path.clone())).read();
        assert_eq!(stored.language.unwrap().value, "es");

        // The next that can be stored takes it along
        std::fs::remove_dir_all(next).unwrap();
        preferences
            .choose(Preference::DismissedVersion, "9.9.10")
            .unwrap();
        let (mut view, _app) = open();
        view.wait_for("Connection code").unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }
}

const LATER: &str = "role:button[Más tarde]";
const INSTALL: &str = "role:button[Instalar ahora]";
const TRY_AGAIN: &str = "role:button[Reintentar]";
const BAR: &str = "role:progressbar";

fn update_to(app: &mut Headless, stage: Stage) {
    let release = fixtures::release("update-flow").unwrap();
    app.send_host_event(host::UPDATE, json!(Status { release, stage }))
        .unwrap();
    app.settle();
}

/// The version of each answer to the update
fn update_answers(app: &Headless) -> [Arc<Mutex<Vec<serde_json::Value>>>; 2] {
    [host::DISMISS_UPDATE, host::INSTALL_UPDATE].map(|name| posted(app, name))
}

#[test]
fn an_update_goes_from_its_offer_to_the_installation() {
    let mut app = start("connected");
    app.send_host_event(host::VERSION, json!("0.3.0")).unwrap();
    let [later, install] = update_answers(&app);
    update_to(&mut app, Stage::Offered);
    app.wait_for("Sho’ma Conduit 0.3.1").unwrap();
    for text in [
        "Actualización disponible",
        "Tienes instalada la versión 0.3.0.",
        "Para actualizar, Conduit deberá reiniciarse.",
    ] {
        assert!(app.screen().shows(text), "{text}");
    }
    assert!(app.screen().shows("Publicada el 22 dic 2026"));

    // Neither what was already on its way, nor Escape, answers
    for button in [LATER, INSTALL] {
        app.press(button).unwrap();
    }
    app.run_for(ARMED).unwrap();
    app.press_key("escape").unwrap();
    app.settle();
    assert!(app.screen().matches(INSTALL).unwrap());
    assert!(later.lock().unwrap().is_empty() && install.lock().unwrap().is_empty());
    app.press(INSTALL).unwrap();
    assert_eq!(*install.lock().unwrap(), ["0.3.1"]);

    update_to(&mut app, Stage::Downloading { percent: None });
    app.wait_for("Descargando la actualización").unwrap();
    app.wait_for_gone(INSTALL, GONE).unwrap();
    assert!(!texts(&app).iter().any(|text| text.contains('%')));
    let place = app.screen().layout(BAR).unwrap();
    for percent in [0, 64, 100] {
        update_to(
            &mut app,
            Stage::Downloading {
                percent: Some(percent),
            },
        );
        assert!(app.screen().shows(&format!("{percent}\u{a0}%")));
    }
    update_to(&mut app, Stage::Installing);
    app.wait_for("Instalando la actualización").unwrap();
    assert_eq!(app.screen().layout(BAR).unwrap(), place);
    assert!(later.lock().unwrap().is_empty() && install.lock().unwrap().len() == 1);
}

#[test]
fn each_failure_of_an_update_says_so_and_offers_another_try() {
    let mut app = start("connected");
    let [later, install] = update_answers(&app);
    for (failure, text) in [
        (Failure::NotInstalled, "Conduit no se abrió desde su app."),
        (Failure::Gone, "Esta versión ya no está disponible."),
        (Failure::Download, "No se pudo descargar."),
        (Failure::Install, "No se pudo instalar."),
    ] {
        update_to(&mut app, Stage::Downloading { percent: None });
        update_to(&mut app, Stage::Failed { failure });
        app.wait_for(text).unwrap();
        assert!(app.screen().shows("No se pudo actualizar"));
        // The second click on "Install now" isn't for this
        app.press(TRY_AGAIN).unwrap();
        app.run_for(ARMED).unwrap();
        app.press(TRY_AGAIN).unwrap();
    }
    assert_eq!(*install.lock().unwrap(), ["0.3.1"; 4]);
    app.press(LATER).unwrap();
    assert_eq!(*later.lock().unwrap(), ["0.3.1"]);
    app.send_host_event(host::UPDATE, json!(null)).unwrap();
    app.wait_for_gone(LATER, GONE).unwrap();
}

#[test]
fn a_request_goes_before_an_update_which_comes_back_as_it_is() {
    let mut app = start("connected");
    let answers = answers(&app);
    let [later, install] = update_answers(&app);
    update_to(&mut app, Stage::Offered);
    app.run_for(ARMED).unwrap();
    ask(&mut app, "a", "Firefox");
    app.wait_for("Firefox en iPhone").unwrap();
    app.wait_for_gone(INSTALL, GONE).unwrap();
    app.run_for(ARMED).unwrap();
    app.press(AUTHORIZE).unwrap();
    // The second click falls on it
    app.wait_for(INSTALL).unwrap();
    app.press(INSTALL).unwrap();
    app.wait_for_gone("Firefox en iPhone", GONE).unwrap();
    assert_eq!(*answers.lock().unwrap(), [answered("a", true)]);
    assert!(later.lock().unwrap().is_empty() && install.lock().unwrap().is_empty());

    // It goes on under the next one, and an offer that comes meanwhile waits for its end
    update_to(&mut app, Stage::Downloading { percent: Some(10) });
    ask(&mut app, "b", "Firefox");
    app.wait_for_gone(BAR, GONE).unwrap();
    update_to(&mut app, Stage::Downloading { percent: Some(80) });
    assert!(!app.screen().matches(BAR).unwrap());
    app.run_for(ARMED).unwrap();
    app.press(REJECT).unwrap();
    app.wait_for("80\u{a0}%").unwrap();
}

#[test]
fn an_update_waits_for_the_user_to_have_the_window_open() {
    let mut app = start("connected");
    let open = |app: &mut Headless, is_open: bool| {
        app.send_host_event(host::CODE_VISIBLE, json!(is_open))
            .unwrap();
        app.settle();
    };
    open(&mut app, false);
    update_to(&mut app, Stage::Offered);
    assert!(!app.screen().matches(INSTALL).unwrap());
    // Up only for a request, it doesn't show it either
    ask(&mut app, "a", "Firefox");
    app.wait_for("Firefox en iPhone").unwrap();
    app.run_for(ARMED).unwrap();
    app.press(REJECT).unwrap();
    app.wait_for_gone("Firefox en iPhone", GONE).unwrap();
    assert!(!app.screen().matches(INSTALL).unwrap());

    open(&mut app, true);
    app.wait_for(INSTALL).unwrap();
    // Closed and open again during the download
    update_to(&mut app, Stage::Downloading { percent: Some(20) });
    app.send_host_event(host::CLOSED, json!(null)).unwrap();
    open(&mut app, false);
    app.wait_for_gone(BAR, GONE).unwrap();
    update_to(&mut app, Stage::Downloading { percent: Some(70) });
    open(&mut app, true);
    app.wait_for("70\u{a0}%").unwrap();
}

#[test]
fn an_update_found_from_the_settings_covers_them_and_leaves_them_as_they_were() {
    let mut app = start("connected");
    let checks = posts(&app, host::CHECK_UPDATE);
    let [later, _] = update_answers(&app);
    open_settings(&mut app);
    app.press(CHECK).unwrap();
    // The app always answers, so the view has no limit of its own
    app.run_for(Duration::from_secs(120)).unwrap();
    assert!(app.screen().matches(CHECKING).unwrap());
    update_to(&mut app, Stage::Offered);
    let checked = json!({ "attempt": 1, "failed": false, "version": "0.3.1" });
    app.send_host_event(host::UPDATE_CHECKED, checked).unwrap();
    app.wait_for(LATER).unwrap();
    app.run_for(ARMED).unwrap();
    app.press(LATER).unwrap();
    app.send_host_event(host::UPDATE, json!(null)).unwrap();
    app.settle();
    // The second click falls on these
    app.press("role:button[GitHub]").unwrap();
    app.press(CHECK).unwrap();
    assert!(app.screen().opened_urls().is_empty());
    assert_eq!(checks.load(Ordering::SeqCst), 1);
    app.wait_for_gone(LATER, GONE).unwrap();
    assert!(app.screen().shows("Versión 0.3.1 disponible."));
    assert_eq!(*later.lock().unwrap(), ["0.3.1"]);
    app.run_for(ARMED).unwrap();
    app.press(CHECK).unwrap();
    assert_eq!(checks.load(Ordering::SeqCst), 2);
}

#[test]
fn another_version_takes_its_own_answer() {
    let mut app = start("connected");
    let [_, install] = update_answers(&app);
    update_to(&mut app, Stage::Offered);
    app.run_for(ARMED).unwrap();
    show(&mut app, "update-plain");
    app.wait_for("Sho’ma Conduit 10.20.30-beta…").unwrap();
    app.press(INSTALL).unwrap();
    assert!(install.lock().unwrap().is_empty());
    app.run_for(ARMED).unwrap();
    app.press(INSTALL).unwrap();
    assert_eq!(*install.lock().unwrap(), ["10.20.30-beta.12345"]);
}

#[test]
fn the_keyboard_reaches_the_notes_and_both_answers() {
    let mut app = start("connected");
    let [later, install] = update_answers(&app);
    update_to(&mut app, Stage::Offered);
    app.run_for(ARMED).unwrap();
    // The notes, later and install
    for _ in 0..2 {
        app.press_key("tab").unwrap();
    }
    app.press_key("space").unwrap();
    app.press_key("tab").unwrap();
    app.press_key("return").unwrap();
    assert_eq!(*later.lock().unwrap(), ["0.3.1"]);
    assert_eq!(*install.lock().unwrap(), ["0.3.1"]);
}

#[test]
fn the_notes_read_as_text_down_to_the_last_line() {
    const NOTES: &str = "id:notes";
    let mut app = start("connected");
    let offer = |app: &mut Headless, notes: &str| {
        let release = Release {
            notes: Some(notes.into()),
            ..fixtures::release("update-flow").unwrap()
        };
        let stage = Stage::Offered;
        app.send_host_event(host::UPDATE, json!(Status { release, stage }))
            .unwrap();
        app.settle();
    };
    let shown = "### Added\n\n- **Title** — `one`\n\n### Fixed\n\n- fix: <b>two</b> https://example.com\n\nplain";
    // The changelog has empty lines, and a release's notes none
    for notes in [shown, &shown.replace("\n\n", "\n")] {
        offer(&mut app, notes);
        let screen = app.screen();
        let notes = screen.accessibility(Some(NOTES)).unwrap().unwrap();
        assert_eq!(notes.label.as_deref(), Some("Novedades de esta versión"));
        let read: Vec<_> = notes
            .children
            .iter()
            .map(|node| (node.role, &*node.name, node.level))
            .collect();
        let heading = Some(AccessibilityRole::Header);
        assert_eq!(
            read,
            [(heading, "Added", Some(2)), (heading, "Fixed", Some(2))]
        );
        for text in [
            "Title — one",
            "fix: <b>two</b> https://example.com",
            "plain",
        ] {
            let read = screen.accessibility(Some(&format!("text:{text}")));
            assert!(read.unwrap().is_some(), "{text}");
        }
    }

    // The ring around them stays off the letters
    let nodes = app.screen().layout_nodes();
    let place = app.screen().layout(NOTES).unwrap().unwrap().bounds;
    for node in &nodes {
        let text = node.text.as_ref();
        if text.is_some_and(|text| ["Added", "plain"].contains(&&*text.text.text)) {
            assert!(node.bounds.origin.x.0 >= place.origin.x.0 + 6.0);
        }
    }

    // As many as in a big release, with the last one in more than a line
    let last = "The last one ".repeat(12);
    let last = last.trim_end();
    let items: String = (0..40).map(|i| format!("- fix: number {i}\n")).collect();
    offer(&mut app, &format!("### Fixed\n{items}- {last}"));
    let bottom = |app: &Headless| {
        let nodes = app.screen().layout_nodes();
        let mut nodes = nodes.iter();
        let bounds = nodes
            .find(|node| {
                let text = node.text.as_ref();
                text.is_some_and(|text| &*text.text.text == last)
            })
            .unwrap()
            .bounds;
        assert!(bounds.size.height.0 >= 40.0, "{bounds:?}");
        (bounds.origin.y + bounds.size.height).0
    };
    let end = (place.origin.y + place.size.height).0;
    assert!(bottom(&app) > end);
    for _ in 0..40 {
        app.wheel(NOTES, point(px(0.0), px(53.0))).unwrap();
    }
    assert!((bottom(&app) - end).abs() < 1.0, "{}", bottom(&app));
}

#[test]
fn a_download_tells_its_progress_only_while_known() {
    let mut app = start("connected");
    let told = Arc::new(Mutex::new(None));
    let bar = told.clone();
    app.observe(move |_, batch| {
        for item in &batch.items {
            if let MountItem::ViewProps { props, .. } = item {
                if props.accessibility.role == AccessibilityRole::Progressbar {
                    bar.lock().unwrap().clone_from(&props.accessibility.value);
                }
            }
        }
    });
    for percent in [None, Some(0), Some(64), None, Some(100)] {
        update_to(&mut app, Stage::Downloading { percent });
        app.wait_for(BAR).unwrap();
        let value = told.lock().unwrap().clone().unwrap();
        assert_eq!((value.min, value.max), (Some(0.0), Some(100.0)));
        assert_eq!(value.now, percent.map(f32::from));
        // And as a text, for a reader that doesn't show the bar's
        for other in [0, 64, 100] {
            let text = app
                .screen()
                .accessibility(Some(&format!("text:{other}\u{a0}%")));
            assert_eq!(text.unwrap().is_some(), percent == Some(other), "{other}");
        }
        let empty = app.screen().accessibility(Some("text:/^$/"));
        assert_eq!(empty, Ok(None), "{percent:?}");
    }
}

#[test]
fn every_text_of_an_update_fits_in_both_languages() {
    for fixture in fixtures::NAMES {
        if !fixture.starts_with("update-") {
            continue;
        }
        for language in conduit::tray::Language::ALL {
            let mut app = start(fixture);
            app.send_host_event(host::VERSION, json!("10.20.30-beta.12345"))
                .unwrap();
            app.send_host_event(host::LANGUAGE, json!(language.tag()))
                .unwrap();
            app.wait_for("726 384").unwrap();
            app.settle();
            let nodes = app.screen().layout_nodes();
            let candidates = [
                language.update_title(),
                language.downloading_title(),
                language.installing_title(),
                language.update_failed_title(),
                language.update_version("10.20.30-beta.12345"),
                language.installed("10.20.30-beta.12345"),
                language.restart_needed(),
                language.restarts_by_itself(),
                language.release_notes(),
                language.update_failure(Some(conduit::updates::Failure::NotInstalled)).0,
                language.update_failure(Some(conduit::updates::Failure::NotInstalled)).1,
                language.update_failure(Some(conduit::updates::Failure::Gone)).0,
                language.update_failure(Some(conduit::updates::Failure::Gone)).1,
                language.update_failure(Some(conduit::updates::Failure::Install)).0,
                language.update_failure(Some(conduit::updates::Failure::Install)).1,
                language.update_failure(Some(conduit::updates::Failure::Download)).0,
            ];
            let shown = nodes.iter().filter(|node| {
                node.text.as_ref().is_some_and(|text| {
                    let text = &*text.text.text;
                    candidates.iter().any(|candidate| text == candidate)
                        || text.starts_with("Sho’ma Conduit")
                })
            });
            let mut seen: Vec<(f32, f32, f32, String)> = shown
                .map(|node| {
                    let (at, size) = (node.bounds.origin, node.bounds.size);
                    let text = node.text.as_ref().unwrap().text.text.to_string();
                    assert!(
                        at.x.0 >= 50.0 && at.x.0 + size.width.0 <= 558.0,
                        "{fixture} {language:?}: {text} {:?}",
                        node.bounds
                    );
                    (at.y.0, at.x.0, size.height.0, text)
                })
                .collect();
            assert!(seen.len() >= 3, "{fixture} {language:?}: {seen:?}");
            seen.sort_by(|a, b| a.0.total_cmp(&b.0));
            for pair in seen.windows(2) {
                assert!(
                    pair[0].0 + pair[0].2 <= pair[1].0 + 1.0 || pair[0].0 == pair[1].0,
                    "{fixture} {language:?}: {pair:?}"
                );
            }
        }
    }
}
