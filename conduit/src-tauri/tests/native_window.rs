//! The native window's screens and buttons, on NSH's headless driver: no window opens.
#![cfg(native_window)]

use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use conduit::{
    manager::ConduitState,
    native::{fixtures, host, root},
};
use nsh_core::{
    prelude::{px, size},
    FontSmoothing,
};
use nsh_engine::EngineConfig;
use nsh_testing::Headless;
use serde_json::json;

const GONE: Duration = Duration::from_secs(5);

fn start(fixture: &str) -> Headless {
    let config = EngineConfig {
        viewport: size(px(608.0), px(400.0)),
        ..EngineConfig::new(root())
    };
    let mut app = Headless::start(config).unwrap();
    app.send_host_event(host::LANGUAGE, json!("es")).unwrap();
    app.send_host_event(host::WEB_URL, json!("https://loom.example"))
        .unwrap();
    app.send_host_event(host::CODE, json!("726384")).unwrap();
    show(&mut app, fixture);
    app
}

fn show(app: &mut Headless, fixture: &str) {
    let state = fixtures::connection(fixture).expect("a known fixture");
    app.send_host_event(host::CONNECTION, state).unwrap();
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
