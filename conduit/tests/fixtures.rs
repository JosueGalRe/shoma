//! What `--fixture` does with each state, on the app's own event loop but for Tao, with a window that isn't there. The view
//! is the real one, on NSH's headless driver.
#![cfg(native_window)]

use std::{
    cell::RefCell,
    collections::HashSet,
    future::Future,
    rc::Rc,
    time::{Duration, SystemTime},
};

use conduit::{
    approvals,
    desktop::{
        fixture::Fixture,
        testing::{self, turn, Handle, Screen},
        Desktop, Main,
    },
    native::{self, app::App, fixtures, host, root},
    preferences::{Preferences, PreferencesFile},
};
use nsh_core::{
    platform::{Idiom, Os},
    prelude::{px, size},
    time::Clock,
    Checked,
};
use nsh_engine::EngineConfig;
use nsh_testing::Headless;
use serde_json::json;
use tokio::time::Instant;

const CODE: &str = "726 384";
const CLOSE: &str = "role:button[Cerrar]";
const RETRY: &str = "role:button[Reintentar]";
const DEVICES: &str = "role:button[Dispositivos vinculados]";
const REVOKE_IPHONE: &str = "role:button[Revocar iPhone · Safari]";
/// What every state draws of the window, under a request too, where its buttons can't be found
const LINK: &str = "Dispositivos vinculados";
const SETTINGS: &str = "role:button[Ajustes]";
const AUTOSTART: &str = "role:switch[Iniciar Conduit con el sistema]";
const CHECK: &str = "role:button[Buscar actualizaciones]";
const INSTALL: &str = "role:button[Instalar ahora]";
const LATER: &str = "role:button[Más tarde]";
const BAR: &str = "role:progressbar";
const REQUEST: &str = "Solicitud de conexión";
const ALLOW: &str = "role:button[Autorizar]";
const REJECT: &str = "role:button[Rechazar]";
/// As long as the window takes to come back, and nothing has looked yet
const JUST_AWAY: Duration = Duration::from_millis(5001);
const GONE: Duration = Duration::from_secs(5);
/// Longer than the moment a new request takes to accept answers
const ARMED: Duration = Duration::from_millis(600);

/// A fixture that has just opened its window. The time of what isn't the view's is Tokio's, and stands still.
struct Running {
    app: Desktop,
    fixture: Fixture,
    view: Headless,
    screen: Rc<Screen>,
}

impl Running {
    async fn start(name: &str, language: Option<&str>) -> Self {
        let mut config = EngineConfig {
            viewport: size(px(608.0), px(400.0)),
            clock: Clock::manual(SystemTime::UNIX_EPOCH),
            ..EngineConfig::new(root())
        };
        config.environment.os = Os::Web;
        config.environment.idiom = Idiom::Desktop;
        let view = Headless::start(config).unwrap();
        let runtime = tokio::runtime::Handle::current();
        let preferences = PreferencesFile::new(None);
        let (app, screen) = testing::app(&runtime, view.host().clone(), preferences);
        let hidden = screen.clone();
        let fixture = Fixture::start(&app, name, language, |_| {
            assert!(!hidden.visible.get(), "{name} shows before it has a view");
            Ok(())
        })
        .unwrap();
        native::show(&app);
        STARTED.with_borrow_mut(|started| started.push(Handle::of(&app)));
        let mut running = Self {
            app,
            fixture,
            view,
            screen,
        };
        assert!(running.turn().await, "{name} ended by itself");
        running
    }

    /// What the event loop does with what was left for it; `false` once the app has to end
    async fn turn(&mut self) -> bool {
        for _ in 0..4 {
            self.view.settle();
            // What runs on the threads of the app's services
            for _ in 0..8 {
                tokio::task::yield_now().await;
            }
            let goes_on = turn(&self.app);
            self.fixture.follow();
            if !goes_on || !turn(&self.app) {
                return false;
            }
        }
        true
    }

    async fn after(&mut self, time: Duration) -> bool {
        tokio::time::sleep(time).await;
        self.turn().await
    }

    /// The view's own time too, without which it draws nothing new
    async fn passes(&mut self, time: Duration) -> bool {
        self.view.run_for(time).unwrap();
        self.after(time).await
    }

    async fn press(&mut self, button: &str) -> bool {
        self.view.press(button).unwrap();
        self.turn().await
    }

    /// The view's own time goes on, for its animations and what it says for a moment
    async fn shows(&mut self, text: &str) {
        assert!(self.turn().await);
        if let Err(error) = self.view.wait_for(text) {
            panic!("{error}: {:?}", self.view.screen().texts());
        }
    }

    /// With what it waits for on its services' threads too, such as the installation
    async fn until(&mut self, done: impl Fn(&Self) -> bool) {
        for _ in 0..1000 {
            assert!(self.after(Duration::from_millis(100)).await);
            if done(self) {
                return;
            }
        }
        panic!("it didn't happen: {:?}", self.view.screen().texts());
    }

    /// The update it finds by itself
    async fn accept(&mut self) {
        assert!(self.after(Duration::from_secs(1)).await);
        self.shows(INSTALL).await;
        self.view.run_for(ARMED).unwrap();
        assert!(self.press(INSTALL).await);
    }

    fn has(&self, selector: &str) -> bool {
        self.view.screen().matches(selector).unwrap()
    }

    fn is_shown(&self) -> bool {
        self.screen.visible.get() && self.screen.focused.get()
    }

    /// The window as it is, how many times it asked for the focus, and what the user would see in it
    fn seen(&self) -> (bool, bool, usize, [bool; 3], bool) {
        let presence = self.app.view().unwrap().presence();
        (
            self.screen.visible.get(),
            self.screen.focused.get(),
            self.screen.fronted.get(),
            [
                presence.is_open(),
                presence.on_screen(),
                presence.shows_code(),
            ],
            self.has("id:qr") || self.view.screen().shows(CODE),
        )
    }

    /// The user closes the window in the middle of the download, whose request is what shows it again
    async fn closed_before_the_request(&mut self) {
        self.accept().await;
        assert!(self.after(Duration::from_secs(1)).await);
        self.app.close();
        assert!(self.turn().await);
        let closed = Instant::now();
        while !self.screen.visible.get() {
            assert!(self.passes(Duration::from_millis(100)).await);
            assert!(closed.elapsed() < Duration::from_secs(5));
        }
        self.shows(REQUEST).await;
        self.view.run_for(ARMED).unwrap();
        // For the request: not open, and without the code
        let lent = (true, true, 2, [false, true, false], false);
        assert_eq!(self.seen(), lent);
    }

    /// A phone asks, as in `update-approval`, for that long
    async fn asks(&mut self, time: Duration) {
        let app = self.app.clone();
        self.app.runtime().spawn(async move {
            let requested = |id: &str| {
                let request = json!({ "approvalId": id, "device": "iPhone", "browser": "Safari" });
                native::send_approval(&app, approvals::REQUESTED, request);
            };
            let expired = |id: &str| native::send_approval(&app, approvals::EXPIRED, id.into());
            app.approvals().ask(time, requested, expired).await;
            native::request_over(&app);
        });
        self.shows(REQUEST).await;
        assert!(self.turn().await);
    }
}

impl Drop for Running {
    /// As the app's window does when it goes
    fn drop(&mut self) {
        native::stop_answering(self.view.host());
        self.app.set_window(None);
        self.app.finish();
    }
}

thread_local! {
    /// The apps of the scenario
    static STARTED: RefCell<Vec<Handle>> = const { RefCell::new(Vec::new()) };
}

/// Runs the `scenario` on services of its own: what it left running would act on the next one's window, which is on the
/// same thread. Nothing of its apps may stay.
fn alone(scenario: impl Future<Output = ()>) {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .start_paused(true)
        .build()
        .unwrap();
    runtime.block_on(scenario);
    drop(runtime);
    let started = STARTED.take();
    assert!(!started.is_empty());
    for app in started {
        assert!(app.app().is_none(), "something still holds the app");
    }
}

/// Those with an update, which has to be seen again after the window closes
const COME_BACK: [&str; 8] = [
    "settings-update",
    "update-flow",
    "update-plain",
    "update-downloading",
    "update-unknown-size",
    "update-error",
    "update-not-installed",
    "update-approval",
];

#[test]
fn the_states_are_the_ones_qa_has() {
    let names = [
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
    ];
    let known: HashSet<_> = names.into_iter().chain(COME_BACK).collect();
    assert_eq!(known.len(), 25);
    assert_eq!(fixtures::NAMES.into_iter().collect::<HashSet<_>>(), known);
    for name in fixtures::NAMES {
        assert!(fixtures::check(name).is_ok());
        let has_update = fixtures::release(name).is_some();
        assert_eq!(has_update, COME_BACK.contains(&name), "{name}");
    }
}

/// Whatever the user does in them
#[test]
fn no_state_has_anything_of_conduits_own() {
    for name in fixtures::NAMES {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            assert!(running.is_shown(), "{name}");
            assert!(running.app.manager().is_none() && running.app.updates().is_none());
            running
                .view
                .host()
                .send(host::LANGUAGE, "en".into())
                .unwrap();
            running.shows("Sho’ma").await;
            assert!(running.after(Duration::from_secs(1)).await);
            let chosen = running.app.preferences().read();
            assert_eq!(chosen, Preferences::default(), "{name} keeps a choice");
            assert!(!running.app.relaunches());
        });
    }
}

#[test]
fn each_state_speaks_the_language_it_was_asked() {
    for (language, title) in [
        ("es", "Abre League of Legends"),
        ("en", "Open League of Legends"),
    ] {
        alone(async {
            let mut running = Running::start("client-closed", Some(language)).await;
            running.shows(title).await;
        });
    }
    for name in fixtures::NAMES {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            running.shows(LINK).await;
        });
    }
}

#[test]
fn closing_the_window_ends_the_ones_without_an_update() {
    type Closes = fn(&mut Running);
    let ways: [(&str, Closes); 3] = [
        ("its button", |running| running.view.press(CLOSE).unwrap()),
        ("the system", |running| running.app.close()),
        ("the menu bar", |running| {
            assert!(running.app.post(Main::CloseFocused));
        }),
    ];
    for name in fixtures::NAMES {
        for (way, close) in ways {
            // A request covers the button
            if name == "approval" && way == "its button" {
                continue;
            }
            alone(async {
                let mut running = Running::start(name, Some("es")).await;
                running.shows(LINK).await;
                close(&mut running);
                let goes_on = running.turn().await;
                assert_eq!(goes_on, COME_BACK.contains(&name), "{name} with {way}");
                assert!(!running.screen.visible.get(), "{name} with {way}");
                if !goes_on {
                    assert!(!running.app.post(Main::Show), "{name} shows as it ends");
                    return;
                }

                assert!(running.after(Duration::from_millis(4900)).await);
                assert!(!running.screen.visible.get(), "{name} came back too soon");
                assert!(running.after(Duration::from_millis(200)).await);
                assert!(running.is_shown(), "{name} with {way}");
            });
        }
    }
}

/// From the Dock, before it comes back by itself
#[test]
fn the_window_opens_again_when_the_user_asks_and_closes_as_many_times() {
    alone(async {
        let mut running = Running::start("update-flow", Some("es")).await;
        for _ in 0..2 {
            running.app.close();
            assert!(running.turn().await && !running.screen.visible.get());
            assert!(running.app.post(Main::Show));
            assert!(running.turn().await && running.is_shown());
            assert!(running.after(Duration::from_secs(6)).await && running.is_shown());
        }
    });
}

/// What ⌘Q leaves for the main thread on macOS and Ctrl+Q on Windows
#[test]
fn quitting_ends_every_state_with_the_window_open_or_away() {
    for name in fixtures::NAMES {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            assert!(running.app.post(Main::Quit));
            assert!(!running.turn().await, "{name}");
        });
        if !COME_BACK.contains(&name) {
            continue;
        }

        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            running.app.close();
            assert!(running.after(Duration::from_secs(1)).await);
            assert!(!running.screen.visible.get());
            assert!(running.app.post(Main::Quit));
            assert!(!running.turn().await, "{name} away");
        });
        // It was about to come back, and its turn is before the end's
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            running.app.close();
            assert!(running.turn().await);
            tokio::time::sleep(JUST_AWAY).await;
            assert!(running.app.post(Main::Quit));
            assert!(!running.turn().await);
            tokio::time::sleep(JUST_AWAY).await;
            running.turn().await;
            assert!(!running.screen.visible.get(), "{name} came back to end");
            assert_eq!(running.screen.fronted.get(), 1);
        });
    }
}

/// The event loop takes all there is before the fixture looks
#[test]
fn a_close_counts_even_if_the_window_opens_again_in_the_same_turn() {
    for name in fixtures::NAMES {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            running.app.close();
            assert!(running.app.post(Main::Show));
            let goes_on = running.turn().await;
            assert_eq!(goes_on, COME_BACK.contains(&name), "{name}");
            if goes_on {
                assert!(running.after(Duration::from_secs(6)).await);
                assert!(running.is_shown());
                assert_eq!(running.screen.fronted.get(), 2, "{name}");
            }
        });
    }
}

/// As the simulated restart does, just as the window comes back from a close of before
#[test]
fn a_close_in_the_same_turn_as_the_window_comes_back_doesnt_keep_it_away() {
    for name in COME_BACK {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            running.app.close();
            assert!(running.turn().await);
            tokio::time::sleep(JUST_AWAY).await;
            let restarts = Main::Run(Box::new(|app| app.window().unwrap().close()));
            assert!(running.app.post(restarts));
            assert!(running.turn().await && !running.screen.visible.get());

            assert!(running.after(Duration::from_millis(4900)).await);
            assert!(!running.screen.visible.get(), "{name} came back too soon");
            assert!(running.after(Duration::from_millis(200)).await);
            assert!(running.is_shown(), "{name} is lost");
            let fronted = running.screen.fronted.get();
            assert!(running.after(Duration::from_secs(20)).await);
            assert_eq!(running.screen.fronted.get(), fronted, "once");
        });
    }
}

#[test]
fn only_the_last_close_brings_the_window_back_and_only_once() {
    alone(async {
        let mut running = Running::start("update-flow", Some("es")).await;
        running.app.close();
        assert!(running.after(Duration::from_secs(2)).await);
        assert!(running.app.post(Main::Show));
        assert!(running.after(Duration::from_secs(1)).await && running.is_shown());
        assert_eq!(running.screen.fronted.get(), 2);
        // Three seconds in
        running.app.close();
        for _ in 0..49 {
            assert!(running.after(Duration::from_millis(100)).await);
            assert!(!running.screen.visible.get());
        }
        assert!(running.after(Duration::from_millis(200)).await && running.is_shown());
        assert_eq!(running.screen.fronted.get(), 3);
        assert!(running.after(Duration::from_secs(20)).await && running.is_shown());
        assert_eq!(running.screen.fronted.get(), 3);
    });
}

/// Neither its focus nor its place in the Dock or the taskbar
#[test]
fn a_window_that_opened_again_is_left_as_the_user_has_it() {
    type Leaves = fn(&Running);
    let ways: [(&str, Leaves); 3] = [
        ("in another app", |running| {
            running.screen.focused.set(false)
        }),
        ("minimized", |running| {
            running.screen.focused.set(false);
            running.screen.minimized.set(true);
            native::resized(&running.app, true);
        }),
        ("hidden with its app", |running| {
            running.screen.focused.set(false);
            running.screen.visible.set(false);
        }),
    ];
    for (way, leave) in ways {
        for opens_late in [false, true] {
            alone(async {
                let mut running = Running::start("update-flow", Some("es")).await;
                running.app.close();
                assert!(running.turn().await);
                if opens_late {
                    // With its coming back already waiting for its turn, as when the user's comes from AppKit
                    tokio::time::sleep(JUST_AWAY).await;
                    native::show(&running.app);
                } else {
                    assert!(running.after(Duration::from_secs(2)).await);
                    assert!(running.app.post(Main::Show));
                    assert!(running.turn().await);
                }
                leave(&running);
                let screen = |running: &Running| {
                    let Screen {
                        visible,
                        minimized,
                        focused,
                        fronted,
                        ..
                    } = &*running.screen;
                    (visible.get(), minimized.get(), focused.get(), fronted.get())
                };
                let left = screen(&running);
                assert_eq!(left.3, 2, "{way}");
                assert!(running.after(Duration::from_secs(20)).await);
                assert_eq!(screen(&running), left, "{way}");
            });
        }
    }
}

/// The user closes it during the update, whose restart finds it already away
#[test]
fn a_restart_with_the_window_away_brings_it_back_or_lets_it_end() {
    for ends in [false, true] {
        alone(async {
            let mut running = Running::start("update-flow", Some("es")).await;
            running.accept().await;
            // With the download almost over, and the restart less than two seconds away
            assert!(running.after(Duration::from_millis(7500)).await);
            running.app.close();
            assert!(running.turn().await);
            assert!(running.after(Duration::from_millis(5250)).await);
            assert!(!running.screen.visible.get(), "from before the restart");
            if ends {
                assert!(running.app.post(Main::Quit));
                assert!(!running.turn().await);
                assert!(!running.screen.visible.get());
                return;
            }
            running.until(Running::is_shown).await;
            assert!(running.after(Duration::from_secs(20)).await);
            assert_eq!(running.screen.fronted.get(), 2);
            running.shows(SETTINGS).await;
            assert!(running.press(SETTINGS).await);
            running.shows("Conduit 0.3.1").await;
        });
    }
}

#[test]
fn retrying_goes_through_connecting_to_connected() {
    for name in [
        "relay-unreachable",
        "registration-failed",
        "server-error",
        "lcu-unavailable",
    ] {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            running.shows(RETRY).await;
            assert!(!running.view.screen().shows(CODE));
            assert!(running.press(RETRY).await);
            running.shows("Conectando relay").await;
            assert!(running.after(Duration::from_secs(1)).await);
            assert!(!running.view.screen().shows(CODE), "{name}");
            assert!(running.after(Duration::from_secs(1)).await);
            running.shows(CODE).await;
        });
    }
}

#[test]
fn the_requests_take_their_answers_in_turn() {
    alone(async {
        let mut running = Running::start("approval", Some("es")).await;
        for button in [ALLOW, REJECT] {
            running.shows(REQUEST).await;
            running.view.run_for(ARMED).unwrap();
            assert!(running.press(button).await);
            running.view.run_for(ARMED).unwrap();
        }
        assert!(!running.view.screen().shows(REQUEST));
        running.shows(CODE).await;
        assert!(running.is_shown());
    });
}

#[test]
fn the_devices_are_revoked_from_memory_only_where_it_works() {
    for (name, works) in [("devices", true), ("revoke-error", false)] {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            running.shows(DEVICES).await;
            assert!(running.press(DEVICES).await);
            running.shows(REVOKE_IPHONE).await;
            running.view.run_for(ARMED).unwrap();
            assert!(running.press(REVOKE_IPHONE).await);
            running.shows("¿Revocar el acceso?").await;
            running.view.run_for(ARMED).unwrap();
            assert!(running.press("role:button[Revocar]").await);
            if works {
                running.view.wait_for_gone(REVOKE_IPHONE, GONE).unwrap();
            } else {
                running.shows("No se pudo revocar el acceso.").await;
            }
            running.shows("Android · Chrome").await;
            assert_eq!(running.view.screen().shows("iPhone · Safari"), !works);
        });
    }

    alone(async {
        let mut running = Running::start("devices-empty", Some("es")).await;
        running.shows(DEVICES).await;
        assert!(running.press(DEVICES).await);
        running.shows("No hay dispositivos autorizados.").await;
    });
}

#[test]
fn the_devices_that_cant_be_read_are_the_second_time() {
    alone(async {
        const UNREADABLE: &str = "No se pudieron leer los dispositivos.";
        let mut running = Running::start("devices-unreadable", Some("es")).await;
        running.shows(DEVICES).await;
        assert!(running.press(DEVICES).await);
        running.shows(UNREADABLE).await;
        assert!(running.press(RETRY).await);
        running.shows(REVOKE_IPHONE).await;
        assert!(!running.view.screen().shows(UNREADABLE));
    });
}

#[test]
fn the_settings_change_in_memory_only_where_they_work() {
    for (name, works, checked) in [
        ("settings", true, "Tienes la última versión."),
        ("settings-error", false, "No se pudo buscar."),
        ("settings-update", true, "Versión 0.3.1 disponible."),
    ] {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            // Its own check, which finds nothing to say
            assert!(running.after(Duration::from_secs(2)).await);
            assert!(!running.has(INSTALL), "{name}");
            running.shows(SETTINGS).await;
            assert!(running.press(SETTINGS).await);
            running.shows(AUTOSTART).await;
            let is_on = |running: &Running| {
                let state = running.view.screen().accessibility_state(AUTOSTART);
                state.unwrap().checked == Some(Checked::True)
            };
            assert!(!is_on(&running));
            assert!(running.press(AUTOSTART).await);
            assert_eq!(is_on(&running), works, "{name}");
            let failed = running
                .view
                .screen()
                .shows("No se pudo cambiar este ajuste.");
            assert_eq!(failed, !works, "{name}");

            assert!(running.press(CHECK).await);
            running.shows("role:button[Buscando…]").await;
            assert!(running.after(Duration::from_secs(1)).await);
            if name == "settings-update" {
                // The user looked for it, so it's offered again
                running.shows(INSTALL).await;
            } else {
                running.shows(checked).await;
            }
            let kept = running.app.preferences().read();
            assert_eq!(kept, Preferences::default());
        });
    }
}

#[test]
fn the_language_chosen_in_settings_is_not_kept() {
    alone(async {
        let mut running = Running::start("settings", Some("es")).await;
        running.shows(SETTINGS).await;
        assert!(running.press(SETTINGS).await);
        running.shows("role:combobox[Idioma]").await;
        assert!(running.press("role:combobox[Idioma]").await);
        running.shows("role:option[Inglés]").await;
        assert!(running.press("role:option[Inglés]").await);
        running.shows("Connection code").await;
        let kept = running.app.preferences().read();
        assert_eq!(kept, Preferences::default());
    });
}

/// From the offer, which nobody asked for, to the new version
#[test]
fn an_update_goes_to_its_end_and_the_window_comes_back_with_the_new_version() {
    alone(async {
        let mut running = Running::start("update-flow", Some("es")).await;
        assert!(!running.has(INSTALL));
        running.accept().await;
        assert!(running.after(Duration::from_secs(4)).await);
        running.shows(BAR).await;
        let texts = running.view.screen().texts().join(" ");
        assert!(texts.contains('%'), "{texts}");
        running.until(|running| !running.screen.visible.get()).await;
        assert!(!running.app.relaunches(), "nothing of it is real");
        running.until(Running::is_shown).await;
        assert!(!running.has(BAR));
        running.shows(SETTINGS).await;
        assert!(running.press(SETTINGS).await);
        running.shows("Conduit 0.3.1").await;
        running.view.run_for(ARMED).unwrap();
        assert!(running.press(CHECK).await);
        running.shows("role:button[Buscando…]").await;
        assert!(running.after(Duration::from_secs(1)).await);
        running.shows("Tienes la última versión.").await;
    });
}

#[test]
fn an_update_left_for_later_stays_so() {
    for name in ["update-flow", "update-plain"] {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            assert!(running.after(Duration::from_secs(1)).await);
            running.shows(LATER).await;
            running.view.run_for(ARMED).unwrap();
            assert!(running.press(LATER).await);
            running.view.wait_for_gone(LATER, GONE).unwrap();
            assert!(running.after(Duration::from_secs(30)).await);
            assert!(!running.has(LATER) && running.is_shown(), "{name}");
        });
    }
}

/// The first download drops, the second one can't be installed, and the third works
#[test]
fn an_update_fails_as_its_state_says() {
    alone(async {
        let mut running = Running::start("update-error", Some("es")).await;
        running.accept().await;
        for failure in ["No se pudo descargar.", "No se pudo instalar."] {
            running
                .until(|running| running.view.screen().shows(failure))
                .await;
            running.view.run_for(ARMED).unwrap();
            assert!(running.press(RETRY).await);
            assert!(!running.view.screen().shows(failure));
        }
        running.until(|running| !running.screen.visible.get()).await;
    });
    alone(async {
        let mut running = Running::start("update-not-installed", Some("es")).await;
        running.accept().await;
        running.shows("Conduit no se abrió desde su app.").await;
    });
}

/// They accept it by themselves, and never end
#[test]
fn a_download_stays_where_its_state_says() {
    for (name, progress) in [
        ("update-downloading", Some("64\u{a0}%")),
        ("update-unknown-size", None),
    ] {
        alone(async {
            let mut running = Running::start(name, Some("es")).await;
            assert!(running.after(Duration::from_secs(50)).await);
            running.shows(BAR).await;
            assert!(running.after(Duration::from_secs(5)).await);
            running.shows(BAR).await;
            let texts = running.view.screen().texts().join(" ");
            assert_eq!(texts.contains('%'), progress.is_some(), "{texts}");
            assert!(progress.is_none_or(|progress| running.view.screen().shows(progress)));
        });
    }
}

/// The installation waits for the answer to the phone that asks in the middle of the download, or for its minute
#[test]
fn an_update_waits_for_the_request_that_comes_during_it() {
    for button in [Some(ALLOW), Some(REJECT), None] {
        alone(async {
            let mut running = Running::start("update-approval", Some("es")).await;
            running.accept().await;
            running
                .until(|running| running.view.screen().shows(REQUEST))
                .await;
            // The download is over long before
            assert!(running.after(Duration::from_secs(20)).await);
            assert!(running.is_shown() && running.app.approvals().is_waiting());
            running.view.run_for(ARMED).unwrap();
            match button {
                Some(button) => assert!(running.press(button).await),
                None => assert!(running.after(Duration::from_secs(60)).await),
            }
            assert!(!running.app.approvals().is_waiting());
            running.until(|running| !running.screen.visible.get()).await;
            running.until(Running::is_shown).await;
        });
    }
}

/// The time the window takes to come back is over with the request up: it stays the request's, wherever the user is
#[test]
fn a_window_up_for_a_request_doesnt_come_back_by_itself() {
    for in_another_app in [false, true] {
        for button in [Some(ALLOW), Some(REJECT), None] {
            alone(async {
                let mut running = Running::start("update-approval", Some("es")).await;
                running.closed_before_the_request().await;
                running.screen.focused.set(!in_another_app);
                let turned = |running: &Running| running.app.view().unwrap().turns().closed();
                let closed = turned(&running);
                let lent = running.seen();
                for _ in 0..200 {
                    assert!(running.passes(Duration::from_millis(100)).await);
                    assert_eq!(running.seen(), lent);
                }

                match button {
                    Some(button) => assert!(running.press(button).await),
                    None => running.until(|running| !running.screen.visible.get()).await,
                }
                assert!(!running.app.approvals().is_waiting());
                // It goes as it came, without the focus or the code
                let gone = (false, false, 2, [false; 3], false);
                assert_eq!(running.seen(), gone);
                // The restart closes it again, after the request showed it and hid it, and the time counts from there
                assert!(running.after(Duration::from_millis(100)).await);
                assert_eq!(turned(&running), closed + 3);
                assert!(running.after(Duration::from_millis(4800)).await);
                assert!(!running.screen.visible.get(), "too soon");
                assert!(running.after(Duration::from_millis(300)).await);
                assert!(running.is_shown());
                running.shows(SETTINGS).await;
                assert!(running.press(SETTINGS).await);
                running.shows("Conduit 0.3.1").await;
                assert!(running.after(Duration::from_secs(20)).await);
                assert_eq!(running.screen.fronted.get(), 3);
            });
        }
    }
}

/// What the user does with the window of the request counts as with any other
#[test]
fn the_user_still_has_the_window_a_request_shows() {
    // Closes it: there's no tray to open it from
    alone(async {
        let mut running = Running::start("update-approval", Some("es")).await;
        running.closed_before_the_request().await;
        assert!(running.after(Duration::from_secs(10)).await);
        running.app.close();
        assert!(running.turn().await && running.app.approvals().is_waiting());
        assert!(!running.screen.visible.get());
        assert!(running.after(Duration::from_millis(4900)).await);
        assert!(!running.screen.visible.get());
        assert!(running.after(Duration::from_millis(200)).await);
        assert!(running.is_shown() && running.app.view().unwrap().presence().is_open());
        assert_eq!(running.screen.fronted.get(), 3);
    });
    // Opens it, from the Dock, and it stays after the request
    alone(async {
        let mut running = Running::start("update-plain", Some("es")).await;
        running.app.close();
        assert!(running.turn().await);
        running.asks(Duration::from_secs(20)).await;
        assert!(running.app.post(Main::Show));
        assert!(running.turn().await);
        running.shows(CODE).await;
        assert_eq!(running.seen(), (true, true, 3, [true; 3], true));
        assert!(running.after(Duration::from_secs(40)).await);
        assert!(!running.app.approvals().is_waiting());
        assert_eq!(running.seen(), (true, true, 3, [true; 3], true));
    });
    alone(async {
        let mut running = Running::start("update-approval", Some("es")).await;
        running.closed_before_the_request().await;
        assert!(running.app.post(Main::Quit));
        assert!(!running.turn().await);
        assert_eq!(running.screen.fronted.get(), 2);
    });
}

/// Without a restart after it that closes the window too, whether it ends before the window was to come back or after
#[test]
fn the_window_comes_back_after_the_last_request() {
    for name in COME_BACK {
        for time in [8, 2] {
            alone(async {
                let mut running = Running::start(name, Some("es")).await;
                running.app.close();
                assert!(running.after(Duration::from_secs(1)).await);
                running.asks(Duration::from_secs(1)).await;
                running.asks(Duration::from_secs(time)).await;
                assert_eq!(running.seen().3, [false, true, false]);
                let fronted = running.screen.fronted.get();
                assert!(
                    running
                        .after(Duration::from_millis(time * 1000 - 100))
                        .await
                );
                assert!(running.app.approvals().is_waiting() && running.screen.visible.get());
                assert_eq!(running.screen.fronted.get(), fronted, "{name}");

                assert!(running.after(Duration::from_millis(100)).await);
                assert!(running.after(Duration::from_millis(4900)).await);
                assert!(!running.screen.visible.get(), "{name} came back too soon");
                assert!(running.after(Duration::from_millis(200)).await);
                running.shows(CODE).await;
                assert_eq!(running.seen(), (true, true, fronted + 1, [true; 3], true));
                assert!(running.after(Duration::from_secs(20)).await);
                assert_eq!(running.screen.fronted.get(), fronted + 1, "{name}");
            });
        }
    }
}
