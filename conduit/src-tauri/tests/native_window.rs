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
    persistence::DeviceEntry,
};
use nsh_core::{
    main_thread::MainThreadTask,
    platform::{Idiom, Os},
    prelude::{px, size},
    time::Clock,
    ApproxTextEngine, Checked, FontSmoothing, ModalAnimation, MountBatch, MountItem,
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
fn a_check_nobody_answers_ends_and_leaves_the_next_one_alone() {
    let failed = "No se pudo buscar.";
    let mut app = start("connected");
    let checks = posted(&app, host::CHECK_UPDATE);
    let found = |app: &mut Headless, attempt: u64| {
        let checked = json!({ "attempt": attempt, "failed": false, "version": "0.3.1" });
        app.send_host_event(host::UPDATE_CHECKED, checked).unwrap();
        app.settle();
    };
    open_settings(&mut app);
    app.press(CHECK).unwrap();
    // The webview's own answer comes by then
    app.run_for(Duration::from_secs(31)).unwrap();
    assert!(app.screen().matches(CHECKING).unwrap());
    app.run_for(Duration::from_secs(5)).unwrap();
    assert!(app.screen().matches(CHECK).unwrap() && app.screen().shows(failed));
    found(&mut app, 1);
    assert!(app.screen().shows(failed), "too late");

    // Neither the end of the second one, answered, nor of the third, closed, is for the fourth
    app.press(CHECK).unwrap();
    app.run_for(Duration::from_secs(20)).unwrap();
    found(&mut app, 2);
    app.wait_for("Versión 0.3.1 disponible.").unwrap();
    app.press(CHECK).unwrap();
    app.run_for(Duration::from_secs(10)).unwrap();
    app.press_key("escape").unwrap();
    app.wait_for_gone(LANGUAGE, GONE).unwrap();
    open_settings(&mut app);
    app.press(CHECK).unwrap();
    app.run_for(Duration::from_secs(30)).unwrap();
    assert!(app.screen().matches(CHECKING).unwrap());
    assert!(!app.screen().shows(failed));
    app.run_for(Duration::from_secs(6)).unwrap();
    assert!(app.screen().shows(failed));
    assert_eq!(*checks.lock().unwrap(), [1, 2, 3, 4]);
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
    for language in ["es", "en"] {
        let mut app = start("connected");
        app.send_host_event(host::VERSION, json!("0.3.0")).unwrap();
        open_settings(&mut app);
        app.press(AUTOSTART).unwrap();
        let read = json!({ "enabled": false, "attempt": 1, "failed": true });
        app.send_host_event(host::AUTOSTART, read).unwrap();
        app.press(CHECK).unwrap();
        let checked = json!({ "attempt": 2, "failed": false, "version": "10.10.10-beta.1" });
        app.send_host_event(host::UPDATE_CHECKED, checked).unwrap();
        app.send_host_event(host::LANGUAGE, json!(language))
            .unwrap();
        app.settle();
        for (prefix, right) in [
            ("No se pudo cambiar", 489.0),
            ("Couldn’t change", 489.0),
            ("Versión 10", 298.0),
            ("Version 10", 298.0),
            ("Conduit 0", 298.0),
            ("GitHub", 298.0),
        ] {
            for node in app.screen().layout_nodes() {
                if node
                    .text
                    .is_some_and(|text| text.text.text.starts_with(prefix))
                {
                    let (at, size) = (node.bounds.origin, node.bounds.size);
                    assert!(at.x.0 + size.width.0 <= right, "{prefix} {:?}", node.bounds);
                    assert!(
                        at.y.0 + size.height.0 <= 339.0,
                        "{prefix} {:?}",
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

    #[tokio::test(flavor = "multi_thread")]
    async fn a_window_closed_with_the_devices_open_comes_up_for_a_request_without_them() {
        let (mut view, app) = hidden();
        assert!(native::show(app.handle()));
        view.press(DEVICES).unwrap();
        send_devices(&mut view, &fixtures::devices("devices"));
        ask_to_revoke(&mut view, REVOKE_IPHONE);

        native::closed(app.handle());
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
