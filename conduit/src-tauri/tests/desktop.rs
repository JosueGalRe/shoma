//! The app without Tauri (`desktop/`), with a window that isn't there and nothing of the system. The view is the real
//! one, on NSH's headless driver.
#![cfg(native_window)]

use std::{
    cell::Cell,
    ffi::c_void,
    ptr::NonNull,
    rc::Rc,
    sync::mpsc,
    time::{Duration, SystemTime},
};

use conduit::{
    approvals,
    desktop::{Desktop, Main},
    host::Host,
    native::{
        self,
        app::{App, LogicalSize, PhysicalSize, Window},
        fixtures, host, root,
    },
    preferences::PreferencesFile,
};
use nsh_core::{
    platform::{Idiom, Os},
    prelude::{px, size},
    time::Clock,
};
use nsh_engine::EngineConfig;
use nsh_testing::Headless;
use serde_json::{json, Value};
#[cfg(target_os = "macos")]
use tao::event::Event;

const GONE: Duration = Duration::from_secs(5);
/// Longer than the moment a new request takes to accept answers
const ARMED: Duration = Duration::from_millis(600);
const CODE: &str = "726 384";
const REQUEST: &str = "Safari en iPhone";

#[derive(Default)]
struct Screen {
    visible: Cell<bool>,
    minimized: Cell<bool>,
    focused: Cell<bool>,
    fronted: Cell<usize>,
}

struct FakeWindow {
    screen: Rc<Screen>,
    app: Desktop,
}

impl FakeWindow {
    /// The view hears that it goes before it does
    fn leaves(&self) {
        let is_shown = self.app.view().unwrap().presence().on_screen();
        assert!(!is_shown, "it hides with the view still showing the code");
    }
}

impl Window for FakeWindow {
    fn handle(&self) -> Option<NonNull<c_void>> {
        None
    }

    fn show(&self) {
        self.screen.visible.set(true);
    }

    fn hide(&self) {
        self.leaves();
        self.screen.visible.set(false);
        self.screen.focused.set(false);
    }

    fn close(&self) {
        self.app.close();
    }

    fn minimize(&self) {
        self.leaves();
        self.screen.minimized.set(true);
    }

    fn unminimize(&self) {
        self.screen.minimized.set(false);
    }

    fn focus(&self) {
        self.screen.focused.set(true);
        self.screen.fronted.set(self.screen.fronted.get() + 1);
    }

    fn is_focused(&self) -> bool {
        self.screen.focused.get()
    }

    fn is_visible(&self) -> bool {
        self.screen.visible.get()
    }

    fn is_minimized(&self) -> bool {
        self.screen.minimized.get()
    }

    fn drag(&self) {}

    fn center(&self) {}

    fn inner_size(&self) -> Option<PhysicalSize> {
        None
    }

    fn resize(&self, _: LogicalSize) {}

    fn room(&self) -> Option<LogicalSize> {
        None
    }
}

/// Conduit as it starts: connected, and with its window hidden
struct Conduit {
    app: Desktop,
    view: Headless,
    screen: Rc<Screen>,
    woken: mpsc::Receiver<()>,
}

impl Conduit {
    fn start() -> Self {
        let mut config = EngineConfig {
            viewport: size(px(608.0), px(400.0)),
            clock: Clock::manual(SystemTime::UNIX_EPOCH),
            ..EngineConfig::new(root())
        };
        config.environment.os = Os::Web;
        config.environment.idiom = Idiom::Desktop;
        let view = Headless::start(config).unwrap();
        let (wakes, woken) = mpsc::channel();
        let app = Desktop::new(
            move || {
                let _ = wakes.send(());
            },
            tokio::runtime::Handle::current(),
            view.host().clone(),
            PreferencesFile::new(None),
        );
        let screen = Rc::<Screen>::default();
        app.set_window(Some(Rc::new(FakeWindow {
            screen: screen.clone(),
            app: app.clone(),
        })));
        for (name, take) in [
            (
                host::PRESENTABLE,
                native::presentable as fn(&Desktop, &Value),
            ),
            (host::APPROVAL_ANSWER, native::answer_approval),
        ] {
            let app = app.clone();
            view.host()
                .handle(name, move |call| take(&app, call.data()));
        }

        let mut conduit = Self {
            app,
            view,
            screen,
            woken,
        };
        conduit
            .view
            .send_host_event(host::LANGUAGE, json!("es"))
            .unwrap();
        conduit
            .view
            .send_host_event(host::WEB_URL, json!("https://loom.example"))
            .unwrap();
        let state = fixtures::connection("connected").unwrap();
        for (event, payload) in [
            ("access-code-changed", json!({ "code": "726384" })),
            ("connection-state-changed", json!({ "state": state })),
        ] {
            conduit.app.emit(event, payload).unwrap();
        }
        assert!(conduit.turn());
        conduit
    }

    /// What the event loop does with what was left for it; `false` once the app has to end
    fn turn(&mut self) -> bool {
        self.view.settle();
        // One look may find what several left
        while self.woken.try_recv().is_ok() {}
        let goes_on = std::iter::from_fn(|| self.app.next()).all(|main| self.app.handle(main));
        self.view.settle();
        goes_on
    }

    fn turn_until(&mut self, done: impl Fn(&Self) -> bool) {
        for _ in 0..1000 {
            assert!(self.turn());
            if done(self) {
                return;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        panic!("it didn't happen");
    }

    fn shows_code(&self) -> bool {
        self.view.screen().shows(CODE) || self.view.screen().matches("id:qr").unwrap()
    }

    /// A phone asks for approval, from the connection's threads
    fn ask(&self) -> tokio::task::JoinHandle<bool> {
        let app = self.app.clone();
        tokio::spawn(async move {
            let approvals = app.approvals().clone();
            approvals::request(&app, &approvals, "iPhone", "Safari", || {}).await
        })
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn closing_hides_the_window_and_each_way_back_brings_it_to_the_front() {
    let mut conduit = Conduit::start();
    assert!(!conduit.screen.visible.get() && !conduit.shows_code());

    for times in 1..=2 {
        assert!(conduit.app.handle(Main::Show));
        assert!(conduit.screen.visible.get());
        assert_eq!(conduit.screen.fronted.get(), times);
        conduit.view.wait_for(CODE).unwrap();
        conduit.view.wait_for("id:qr").unwrap();

        // The title bar's button, Alt+F4 and the view's own end here
        conduit.app.close();
        assert!(!conduit.screen.visible.get());
        conduit.view.wait_for_gone(CODE, GONE).unwrap();
        assert!(conduit.turn(), "closing ends nothing");
        assert!(!conduit.shows_code());
    }

    // Already there, but minimized
    conduit.app.handle(Main::Show);
    native::resized(&conduit.app, true);
    conduit.screen.minimized.set(true);
    conduit.view.wait_for_gone(CODE, GONE).unwrap();
    conduit.app.handle(Main::Show);
    assert!(!conduit.screen.minimized.get() && conduit.screen.focused.get());
    conduit.view.wait_for(CODE).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn close_window_is_for_the_one_with_the_keyboard() {
    let conduit = Conduit::start();
    conduit.app.handle(Main::Show);
    // About has it
    conduit.screen.focused.set(false);
    assert!(conduit.app.handle(Main::CloseFocused));
    assert!(conduit.screen.visible.get());
    conduit.screen.focused.set(true);
    assert!(conduit.app.handle(Main::CloseFocused));
    assert!(!conduit.screen.visible.get());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_brings_the_window_without_the_code_and_leaves_it_as_it_was() {
    let mut conduit = Conduit::start();
    for (button, approved) in [
        (Some("role:button[Autorizar]"), true),
        (Some("role:button[Rechazar]"), false),
        (None, false),
    ] {
        let answer = conduit.ask();
        conduit.turn_until(|conduit| conduit.screen.visible.get());
        assert!(conduit.view.screen().shows(REQUEST) && !conduit.shows_code());
        conduit.view.run_for(ARMED).unwrap();
        match button {
            Some(button) => conduit.view.press(button).unwrap(),
            // The phone goes
            None => answer.abort(),
        }
        conduit.turn_until(|conduit| !conduit.screen.visible.get());
        assert_eq!(answer.await.unwrap_or(false), approved);
        conduit.view.wait_for_gone(REQUEST, GONE).unwrap();
        assert!(!conduit.shows_code());
    }

    // The user opens it meanwhile, from the tray, the Dock or by starting Conduit again
    let answer = conduit.ask();
    conduit.turn_until(|conduit| conduit.screen.visible.get());
    conduit.app.handle(Main::Show);
    answer.abort();
    let _ = answer.await;
    conduit.view.wait_for_gone(REQUEST, GONE).unwrap();
    assert!(conduit.turn());
    assert!(conduit.screen.visible.get());
    conduit.view.wait_for(CODE).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_tray_hears_the_connection_in_its_order() {
    let conduit = Conduit::start();
    let app = conduit.app.clone();
    let said = |number: usize| json!({ "code": number.to_string() });
    std::thread::spawn(move || {
        for number in 0..100 {
            app.emit("access-code-changed", said(number)).unwrap();
        }
    })
    .join()
    .unwrap();
    assert_eq!(conduit.woken.try_iter().count(), 100);
    let heard: Vec<_> = std::iter::from_fn(|| conduit.app.next())
        .filter_map(|main| match main {
            Main::Heard(event, payload) if event == "access-code-changed" => Some(payload),
            _ => None,
        })
        .collect();
    assert_eq!(heard, (0..100).map(said).collect::<Vec<_>>());
}

#[tokio::test(flavor = "multi_thread")]
async fn it_ends_when_told_and_opens_again_only_for_a_new_version() {
    let mut conduit = Conduit::start();
    assert!(!conduit.app.handle(Main::Quit));
    assert!(!conduit.app.relaunches());

    let app = conduit.app.clone();
    std::thread::spawn(move || app.end_for_update())
        .join()
        .unwrap();
    assert!(!conduit.turn());
    assert!(conduit.app.relaunches());

    // Whatever still comes finds no window
    conduit.app.set_window(None);
    let front = conduit.screen.fronted.get();
    conduit.app.handle(Main::Show);
    conduit.app.handle(Main::CloseFocused);
    conduit.app.close();
    native::request_over(&conduit.app);
    assert_eq!(conduit.screen.fronted.get(), front);
    // Only the queue still had the window's app
    assert_eq!(Rc::strong_count(&conduit.screen), 1);
}

/// The other Conduit that asks for the window would go away and leave the user without any
#[tokio::test(flavor = "multi_thread")]
async fn once_its_end_is_asked_nobody_is_told_that_the_window_shows() {
    let mut conduit = Conduit::start();
    assert!(conduit.app.post(Main::Show));
    assert!(conduit.turn() && conduit.screen.visible.get());

    assert!(conduit.app.post(Main::Quit));
    assert!(!conduit.app.post(Main::Show));
    // The first one decides how it ends
    conduit.app.end_for_update();
    assert!(!conduit.turn() && !conduit.app.relaunches());

    conduit.app.finish();
    assert!(!conduit.app.post(Main::Show) && !conduit.app.post(Main::Quit));
    assert!(conduit.app.next().is_none());
}

/// Between the end that was asked and the end itself, where an installer could still open
#[tokio::test(flavor = "multi_thread")]
async fn nothing_that_cant_be_cut_short_begins_once_the_end_is_asked() {
    for asks in [
        (|app| {
            app.post(Main::Quit);
        }) as fn(&Desktop),
        App::end_for_update,
        Desktop::finish,
    ] {
        let conduit = Conduit::start();
        assert_eq!(conduit.app.uninterrupted(|| 1), Some(1));
        asks(&conduit.app);
        assert_eq!(conduit.app.uninterrupted(|| panic!("it began")), None::<()>);
    }
}

/// The end is asked while it runs, by itself and by who does it
#[tokio::test(flavor = "multi_thread")]
async fn the_end_waits_for_what_began_before_it_was_asked() {
    let mut conduit = Conduit::start();
    let (begins, began) = mpsc::channel();
    let (goes_on, may_go_on) = mpsc::channel::<()>();
    let (ends, ended) = mpsc::channel();
    let app = conduit.app.clone();
    let works = std::thread::spawn(move || {
        app.uninterrupted(|| {
            begins.send(()).unwrap();
            may_go_on.recv().unwrap();
            // The queue isn't held meanwhile
            assert!(app.post(Main::Quit) && !app.post(Main::Show));
            ends.send(()).unwrap();
        })
    });
    began.recv_timeout(GONE).unwrap();
    assert!(conduit.app.post(Main::Quit));
    assert!(!conduit.turn());
    goes_on.send(()).unwrap();
    // It may still post until it ends
    ended.recv_timeout(GONE).unwrap();
    conduit.app.finish();
    assert_eq!(works.join().unwrap(), Some(()));
}

/// With nobody to take from the queue, which is still there
#[tokio::test(flavor = "multi_thread")]
async fn what_waits_for_the_main_thread_ends_with_it() {
    let conduit = Conduit::start();
    let (answers, answer) = mpsc::channel::<()>();
    let app = conduit.app.clone();
    let late = answers.clone();
    std::thread::spawn(move || app.on_main(move |_| answers.send(()).unwrap()))
        .join()
        .unwrap();
    conduit.app.finish();
    conduit
        .app
        .post(Main::Run(Box::new(move |_| late.send(()).unwrap())));
    assert_eq!(
        answer.try_recv(),
        Err(mpsc::TryRecvError::Disconnected),
        "both were let go"
    );
}

/// Waiting for the administrator's password, which only the main thread asks for
#[cfg(target_os = "macos")]
#[tokio::test(flavor = "multi_thread")]
async fn an_installation_that_has_begun_gets_to_its_end_and_no_other_begins() {
    for is_next in [false, true] {
        let mut conduit = Conduit::start();
        let (app, (waits, waiting)) = (conduit.app.clone(), mpsc::channel());
        let (ends, ended) = mpsc::channel();
        let installs = std::thread::spawn(move || {
            app.uninterrupted(|| {
                let (answers, answer) = mpsc::channel::<()>();
                app.on_main_alone(move |_| answers.send(()).unwrap());
                waits.send(()).unwrap();
                let answered = answer.recv().is_ok();
                // Put back as it was
                ends.send(()).unwrap();
                answered
            })
        });
        waiting.recv_timeout(GONE).unwrap();
        if is_next {
            assert!(conduit.turn());
        }
        conduit.app.post(Main::Quit);
        assert!(!conduit.turn());
        conduit.app.finish();
        ended.try_recv().expect("it ended before the app did");
        assert_eq!(installs.join().unwrap(), Some(false));
        assert_eq!(conduit.app.uninterrupted(|| panic!("it began")), None::<()>);
    }
}

/// Tao takes its events until there are none, and only then goes back to AppKit, which runs it
#[cfg(target_os = "macos")]
#[tokio::test(flavor = "multi_thread")]
async fn what_waits_to_run_alone_leaves_tao_nothing_to_take() {
    const MANY: usize = 100;
    let conduit = Conduit::start();
    let (runs, ran) = mpsc::channel();
    let take = || {
        let events = conduit.woken.try_iter().take(MANY);
        events
            .inspect(|()| assert!(conduit.app.hear(Event::UserEvent(()), |_| {})))
            .count()
    };
    assert_eq!(take(), 0);
    conduit.app.on_main_alone({
        let runs = runs.clone();
        move |_| runs.send(1).unwrap()
    });
    conduit.app.on_main_alone(move |_| runs.send(2).unwrap());
    assert_eq!(take(), 2, "it fed itself");
    // Nor does another event ask for it again
    conduit.app.post(Main::Run(Box::new(|_| {})));
    assert_eq!(take(), 1);
    assert!(ran.try_recv().is_err());

    // As AppKit does, once for each
    conduit.app.run_alone();
    assert_eq!((ran.try_iter().collect(), take()), (vec![1], 1));
    conduit.app.run_alone();
    assert_eq!((ran.try_iter().collect(), take()), (vec![2], 1));
    conduit.app.run_alone();
    assert_eq!((ran.recv(), take()), (Err(mpsc::RecvError), 0));
}

/// It had its turn asked for, but AppKit comes to it later than to the end
#[cfg(target_os = "macos")]
#[tokio::test(flavor = "multi_thread")]
async fn no_dialog_opens_once_the_end_is_asked() {
    let mut conduit = Conduit::start();
    let (answers, answer) = mpsc::channel::<()>();
    conduit
        .app
        .on_main_alone(move |_| answers.send(()).unwrap());
    assert!(conduit.turn());
    conduit.app.post(Main::Quit);
    conduit.app.run_alone();
    assert_eq!(answer.try_recv(), Err(mpsc::TryRecvError::Disconnected));
}

#[cfg(target_os = "macos")]
#[tokio::test(flavor = "multi_thread")]
async fn appkit_doesnt_end_it_in_the_middle_of_a_dialog() {
    let mut conduit = Conduit::start();
    let (says, said) = mpsc::channel();
    conduit
        .app
        .on_main_alone(move |app| says.send(app.may_terminate()).unwrap());
    assert!(conduit.turn());
    assert!(said.try_recv().is_err(), "not from the event loop");
    while conduit.woken.try_recv().is_ok() {}
    conduit.app.run_alone();
    assert_eq!(said.try_recv(), Ok(false));
    // It looks again, and ends then
    assert!(conduit.woken.try_recv().is_ok());
    assert!(!conduit.turn());

    let conduit = Conduit::start();
    conduit.app.run_alone();
    assert!(conduit.app.may_terminate());
}

#[test]
fn a_request_that_waits_as_it_ends_isnt_approved() {
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let entered = runtime.enter();
    let mut conduit = Conduit::start();
    let answer = conduit.ask();
    conduit.turn_until(|conduit| conduit.screen.visible.get());
    // An installation waits for the answer
    let app = conduit.app.clone();
    let closes = tokio::spawn(async move {
        let _closed = app.approvals().close().await;
        app.uninterrupted(|| ())
    });
    conduit.app.post(Main::Quit);
    assert!(!conduit.turn());
    conduit.app.finish();
    drop(entered);
    runtime.shutdown_timeout(GONE);
    let gone = tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap()
        .block_on(async { (answer.await, closes.await) });
    assert!(gone.0.unwrap_err().is_cancelled());
    assert!(gone.1.unwrap_err().is_cancelled());
}
