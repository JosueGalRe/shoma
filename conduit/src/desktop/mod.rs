//! Conduit's app: the native window, the tray, the menu bar and the services on one event loop.
//!
//! `Desktop` is the app to everyone else: `native::app::App` for the window, and `host::Host` for the connection.

#[cfg(feature = "nsh-fixtures")]
pub mod fixture;
pub mod instance;
#[cfg(target_os = "macos")]
pub mod menu;
mod system;
#[cfg(target_os = "macos")]
pub mod termination;
#[cfg(any(test, feature = "nsh-fixtures"))]
pub mod testing;
mod tray;
mod window;

use std::{
    cell::{Cell, RefCell},
    collections::VecDeque,
    error::Error,
    rc::Rc,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError,
    },
    thread::ThreadId,
    time::Duration,
};

use nsh_engine::HostChannel;
use serde_json::Value;
use tao::{
    event::{Event, StartCause, WindowEvent},
    event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopWindowTarget},
};
use tokio::{runtime::Runtime, time::MissedTickBehavior};
use tracing_appender::non_blocking::WorkerGuard;
use tray_icon::{menu::MenuEvent, TrayIconEvent};

use crate::{
    approvals::Approvals,
    host::{self, Host},
    manager::ConnectionManager,
    native::{
        self,
        app::{App, Change, Window},
        View,
    },
    persistence,
    preferences::PreferencesFile,
    tray::Language,
    updates::{self, Updates},
};
use instance::{Claim, Instance};
use tray::Tray;

/// As in `app.json`: other Conduits, the system's entry and the notifications go by them
const IDENTIFIER: &str = "com.shoma.conduit";
const NAME: &str = "Shoma Conduit";
/// The executable's icon, where `build.rs` puts it
#[cfg(windows)]
const ICON: u16 = 32512;

/// The items of the menus that are Conduit's own
const SHOW: &str = "show";
const QUIT: &str = "quit";
const CLOSE: &str = "close-window";
#[cfg(target_os = "macos")]
const MINIMIZE: &str = "minimize-window";

const UPDATES_EVERY: Duration = Duration::from_secs(24 * 60 * 60);
/// For how long what still runs may hold the end
const ENDING: Duration = Duration::from_secs(1);

pub fn version() -> String {
    env!("CARGO_PKG_VERSION").into()
}

/// What `main.rs` found out before
pub struct Start {
    pub is_autostart: bool,
    pub hub_http_url: String,
    pub hub_ws_url: String,
    pub loom_web_url: String,
    /// Kept until the end, which it writes down
    pub log: Option<WorkerGuard>,
}

type Act = Box<dyn FnOnce(&Desktop) + Send>;

/// For the main thread
pub enum Main {
    Run(Act),
    /// Out of Tao's event loop, which takes nothing of AppKit's while it handles an event
    #[cfg(target_os = "macos")]
    RunAlone(Act),
    /// The user wants the window: from the tray, the Dock or by opening Conduit again
    Show,
    /// "Close Window", for the one with the keyboard
    CloseFocused,
    /// "Minimize", for the same one
    #[cfg(target_os = "macos")]
    MinimizeFocused,
    /// The window speaks this language, for the tray and the menu bar
    Speaks(Language),
    /// Something happened in the connection, for the tray
    Heard(String, Value),
    Quit,
    /// The end is for an update, whose version opens next
    Relaunch,
}

impl Main {
    fn of_menu(id: &str) -> Option<Self> {
        match id {
            SHOW => Some(Self::Show),
            QUIT => Some(Self::Quit),
            CLOSE => Some(Self::CloseFocused),
            #[cfg(target_os = "macos")]
            MINIMIZE => Some(Self::MinimizeFocused),
            _ => None,
        }
    }
}

/// The app, from any thread
#[derive(Clone)]
pub struct Desktop(Arc<Inner>);

/// What the others leave for the main thread
#[derive(Default)]
struct Queue {
    left: VecDeque<Main>,
    /// The most recent `Speaks`, also used by notifications off the main thread.
    language: Option<Language>,
    /// Something in it ends the app, so the window won't be shown any more
    ends: bool,
    /// Nobody takes from it
    is_closed: bool,
    /// How many can't be cut short now, which the end waits for
    uninterrupted: usize,
}

struct Inner {
    queue: Mutex<Queue>,
    /// Has the event loop look at the queue
    wake: Box<dyn Fn() + Send + Sync>,
    /// Tells when one less can't be cut short
    interruptible: Condvar,
    main: ThreadId,
    runtime: tokio::runtime::Handle,
    view: View,
    approvals: Approvals,
    preferences: PreferencesFile,
    manager: OnceLock<ConnectionManager>,
    updates: OnceLock<Arc<Updates<updates::App<Desktop>>>>,
    relaunches: AtomicBool,
}

thread_local! {
    /// The main thread's, from the start to the end
    static WINDOW: RefCell<Option<Rc<dyn Window>>> = const { RefCell::new(None) };
    /// The main thread is in the middle of something, whatever event loop it has
    static IS_BUSY: Cell<bool> = const { Cell::new(false) };
    /// What waits to run alone, each with its own turn already asked for
    #[cfg(target_os = "macos")]
    static ALONE: RefCell<VecDeque<Act>> = const { RefCell::new(VecDeque::new()) };
}

/// One that can't be cut short, until it's dropped
struct Uninterrupted<'a>(&'a Desktop);

impl Drop for Uninterrupted<'_> {
    fn drop(&mut self) {
        self.0.queue().uninterrupted -= 1;
        self.0 .0.interruptible.notify_all();
    }
}

/// Tells `act` whether the main thread already was
fn while_busy<T>(act: impl FnOnce(bool) -> T) -> T {
    let was_busy = IS_BUSY.replace(true);
    let done = act(was_busy);
    IS_BUSY.set(was_busy);

    done
}

impl Desktop {
    /// On the main thread. `wake` tells it, from any other, that there's something `next`.
    pub fn new(
        wake: impl Fn() + Send + Sync + 'static,
        runtime: tokio::runtime::Handle,
        channel: HostChannel,
        preferences: PreferencesFile,
    ) -> Self {
        Self(Arc::new(Inner {
            queue: Mutex::default(),
            wake: Box::new(wake),
            interruptible: Condvar::new(),
            main: std::thread::current().id(),
            runtime,
            view: View::new(channel),
            approvals: Approvals::default(),
            preferences,
            manager: OnceLock::new(),
            updates: OnceLock::new(),
            relaunches: AtomicBool::default(),
        }))
    }

    /// The window from here on, or none at the end. On the main thread.
    pub fn set_window(&self, window: Option<Rc<dyn Window>>) {
        WINDOW.set(window);
    }

    /// The window goes, with its view. Tao can't hear of it at the end of its loop: its own goes with the process.
    fn release_window(&self) {
        let window = self.window();
        if let Some(window) = &window {
            window.hide();
        }
        native::shutdown();
        self.set_window(None);
        std::mem::forget(window);
    }

    /// Conduit's own items of any menu
    fn hear_menus(&self) {
        let asks = self.clone();
        MenuEvent::set_event_handler(Some(Arc::new(move |event: MenuEvent| {
            if let Some(main) = Main::of_menu(event.id().as_ref()) {
                asks.post(main);
            }
        })));
    }

    fn queue(&self) -> MutexGuard<'_, Queue> {
        self.0.queue.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// What the main thread has to `handle` now
    pub fn next(&self) -> Option<Main> {
        self.queue().left.pop_front()
    }

    /// `false`, and `main` is dropped, if it's too late for it: the app is ending
    pub fn post(&self, main: Main) -> bool {
        {
            let mut queue = self.queue();
            if queue.is_closed || queue.ends && matches!(main, Main::Show) {
                return false;
            }
            queue.ends |= matches!(main, Main::Quit | Main::Relaunch);
            if let Main::Speaks(language) = main {
                queue.language = Some(language);
            }
            queue.left.push_back(main);
        }
        self.wake();

        true
    }

    /// The main thread takes nothing else, and whoever waits for it is told so. An installation that has begun gets to its
    /// end, and no other begins.
    pub fn finish(&self) {
        let left = {
            let mut queue = self.queue();
            queue.is_closed = true;
            std::mem::take(&mut queue.left)
        };
        drop(left);
        #[cfg(target_os = "macos")]
        drop(ALONE.take());
        let ended = self
            .0
            .interruptible
            .wait_while(self.queue(), |queue| queue.uninterrupted > 0);
        drop(ended);
    }

    /// Whether AppKit may end the app right now, for the Dock, the end of the session or ⌘Q. Otherwise it ends as soon as
    /// the main thread is done with what it's in the middle of.
    #[cfg(target_os = "macos")]
    pub fn may_terminate(&self) -> bool {
        self.post(Main::Quit);

        !IS_BUSY.get()
    }

    fn wake(&self) {
        (self.0.wake)();
    }

    /// Runs the next one that `handle` left to run alone, unless the end was asked since: whoever waits is told so
    #[cfg(target_os = "macos")]
    pub fn run_alone(&self) {
        let act = ALONE.with_borrow_mut(VecDeque::pop_front);
        let Some(act) = act.filter(|_| !self.queue().ends) else {
            return;
        };
        while_busy(|_| act(self));
        // What came meanwhile. Tao isn't taking its events here, so this one is only another.
        self.wake();
    }

    /// What the app does with an event of Tao's, but for the start and the end of its loop. `hears` sees before anyone
    /// what the others left for the main thread. `false` once the app has to end.
    pub fn hear(&self, event: Event<()>, mut hears: impl FnMut(&Main)) -> bool {
        while_busy(|was_busy| {
            match event {
                // Not over what runs alone: it looks again once it's done
                Event::UserEvent(()) if !was_busy => {
                    while let Some(main) = self.next() {
                        hears(&main);
                        if !self.handle(main) {
                            return false;
                        }
                    }
                }
                Event::WindowEvent { event, .. } => match event {
                    WindowEvent::CloseRequested => self.close(),
                    WindowEvent::Resized(size) => native::changed(self, Change::Resized(size)),
                    WindowEvent::ScaleFactorChanged { .. } => {
                        native::changed(self, Change::Rescaled);
                    }
                    _ => {}
                },
                // A click on the Dock's icon. Not from here, where Tao can't take what AppKit says meanwhile.
                #[cfg(target_os = "macos")]
                Event::Reopen { .. } => {
                    self.post(Main::Show);
                }
                _ => {}
            }

            true
        })
    }

    /// `false` once the app has to end
    pub fn handle(&self, main: Main) -> bool {
        match main {
            Main::Run(act) => act(self),
            #[cfg(target_os = "macos")]
            Main::RunAlone(act) => {
                ALONE.with_borrow_mut(|alone| alone.push_back(act));
                termination::ask_for_a_turn(self);
            }
            Main::Show => {
                native::show(self);
            }
            Main::CloseFocused => {
                if self.window().is_some_and(|window| window.is_focused()) {
                    self.close();
                } else {
                    #[cfg(target_os = "macos")]
                    menu::perform_close();
                }
            }
            // What isn't the window's, such as About, does what AppKit says
            #[cfg(target_os = "macos")]
            Main::MinimizeFocused => {
                if self.window().is_some_and(|window| window.is_focused()) {
                    native::minimize(self);
                } else {
                    menu::perform_miniaturize();
                }
            }
            Main::Heard(..) | Main::Speaks(_) => {}
            Main::Quit => return false,
            Main::Relaunch => {
                self.0.relaunches.store(true, Ordering::SeqCst);
                return false;
            }
        }

        true
    }

    /// The user closes the window, which only hides it
    pub fn close(&self) {
        native::changed(self, Change::Closing);
        if let Some(window) = self.window() {
            window.hide();
        }
        tracing::info!("main window hidden to system tray");
    }

    pub fn relaunches(&self) -> bool {
        self.0.relaunches.load(Ordering::SeqCst)
    }
}

impl App for Desktop {
    fn on_main(&self, act: impl FnOnce(&Self) + Send + 'static) {
        if std::thread::current().id() == self.0.main {
            act(self);
        } else {
            self.post(Main::Run(Box::new(act)));
        }
    }

    #[cfg(target_os = "macos")]
    fn on_main_alone(&self, act: impl FnOnce(&Self) + Send + 'static) {
        self.post(Main::RunAlone(Box::new(act)));
    }

    fn uninterrupted<T>(&self, act: impl FnOnce() -> T) -> Option<T> {
        {
            let mut queue = self.queue();
            if queue.ends || queue.is_closed {
                return None;
            }
            queue.uninterrupted += 1;
        }
        let _uninterrupted = Uninterrupted(self);

        Some(act())
    }

    fn runtime(&self) -> tokio::runtime::Handle {
        self.0.runtime.clone()
    }

    fn window(&self) -> Option<Rc<dyn Window>> {
        WINDOW.with_borrow(Clone::clone)
    }

    fn view(&self) -> Option<&View> {
        Some(&self.0.view)
    }

    fn approvals(&self) -> &Approvals {
        &self.0.approvals
    }

    fn preferences(&self) -> &PreferencesFile {
        &self.0.preferences
    }

    fn manager(&self) -> Option<&ConnectionManager> {
        self.0.manager.get()
    }

    fn updates(&self) -> Option<&Arc<Updates<updates::App<Self>>>> {
        self.0.updates.get()
    }

    fn keep_updates(&self, updates: Arc<Updates<updates::App<Self>>>) {
        let _ = self.0.updates.set(updates);
    }

    fn starts_with_system(&self) -> Result<bool, String> {
        system::starts_with_system()
    }

    fn start_with_system(&self, enable: bool) -> Result<(), String> {
        system::start_with_system(enable)
    }

    fn speaks(&self, language: Language) {
        self.post(Main::Speaks(language));
    }

    fn end_for_update(&self) {
        self.post(Main::Relaunch);
    }
}

impl Host for Desktop {
    fn language(&self) -> Language {
        self.queue()
            .language
            .unwrap_or_else(crate::tray::detect_language)
    }

    fn emit(&self, event: &str, payload: Value) -> host::Result {
        native::emitted(self, event, &payload);
        self.post(Main::Heard(event.into(), payload));

        Ok(())
    }

    fn notify(&self, title: &str, body: &str) {
        let (title, body) = (title.to_string(), body.to_string());
        self.0
            .runtime
            .spawn_blocking(move || system::notify(&title, &body));
    }

    /// The window waits until it has drawn the request
    fn approval_coming(&self) {}

    fn send_approval(&self, event: &str, payload: Value) {
        native::send_approval(self, event, payload);
    }

    fn approval_over(&self) {
        native::request_over(self);
    }
}

/// What the main thread keeps until the end
struct Running {
    app: Desktop,
    start: Start,
    instance: Instance,
    runtime: Option<Runtime>,
    tray: Option<Tray>,
    /// Its items work while it's here
    #[cfg(target_os = "macos")]
    menu: Option<menu::MenuBar>,
    is_ending: bool,
}

/// Becomes the only Conduit, before it starts anything two of them would share. Otherwise gives the code to exit with.
pub fn claim() -> Result<Instance, i32> {
    match instance::claim(IDENTIFIER) {
        Ok(Claim::Owner(instance)) => Ok(instance),
        Ok(Claim::Taken) => {
            tracing::info!("Conduit is already running, and shows its window");
            Err(0)
        }
        Err(error) => {
            tracing::error!(%error, "Conduit can't tell whether it's the only one");
            eprintln!("Conduit can't start: {error}");
            Err(1)
        }
    }
}

/// Tao's event loop, and the app that wakes it. On the main thread.
pub fn create(
    runtime: tokio::runtime::Handle,
    preferences: PreferencesFile,
) -> (EventLoop<()>, Desktop) {
    create_from(EventLoopBuilder::with_user_event(), runtime, preferences)
}

fn create_from(
    mut builder: EventLoopBuilder<()>,
    runtime: tokio::runtime::Handle,
    preferences: PreferencesFile,
) -> (EventLoop<()>, Desktop) {
    let event_loop = builder.build();
    let proxy = event_loop.create_proxy();
    let app = Desktop::new(
        // Nobody is left to hear it after the end
        move || {
            let _ = proxy.send_event(());
        },
        runtime,
        HostChannel::new(),
        preferences,
    );
    #[cfg(target_os = "macos")]
    termination::ask(&app);

    (event_loop, app)
}

/// Runs Conduit until the user quits
pub fn run(start: Start, instance: Instance) -> ! {
    tracing::info!("running on Tao");
    let runtime = Runtime::new().expect("the threads of the services start");
    let preferences = PreferencesFile::new(persistence::preferences_path().ok());
    let (event_loop, app) = create(runtime.handle().clone(), preferences);
    let mut running = Running {
        app,
        start,
        instance,
        runtime: Some(runtime),
        tray: None,
        // The app exists since its event loop does
        #[cfg(target_os = "macos")]
        menu: menu::install()
            .inspect_err(|error| tracing::error!(%error, "Conduit has no menu bar"))
            .ok(),
        is_ending: false,
    };

    event_loop.run(move |event, target, flow| running.hear(event, target, flow))
}

impl Running {
    fn hear(
        &mut self,
        event: Event<()>,
        target: &EventLoopWindowTarget<()>,
        flow: &mut ControlFlow,
    ) {
        match event {
            Event::NewEvents(StartCause::Init) => {
                *flow = ControlFlow::Wait;
                if let Err(error) = while_busy(|_| self.open(target)) {
                    tracing::error!(%error, "Conduit can't start");
                    eprintln!("Conduit can't start: {error}");
                    self.is_ending = true;
                    *flow = ControlFlow::ExitWithCode(1);
                }
            }
            Event::LoopDestroyed => while_busy(|_| self.end()),
            event if !self.is_ending => {
                let goes_on = self.app.hear(event, |main| match main {
                    Main::Heard(event, payload) => {
                        if let Some(tray) = &mut self.tray {
                            tray.hear(event, payload.clone());
                        }
                    }
                    Main::Speaks(language) => {
                        if let Some(tray) = &mut self.tray {
                            tray.speak(*language);
                        }
                        #[cfg(target_os = "macos")]
                        if let Some(menu) = &self.menu {
                            menu.speak(*language);
                        }
                    }
                    _ => {}
                });
                if !goes_on {
                    self.is_ending = true;
                    *flow = ControlFlow::Exit;
                }
            }
            _ => {}
        }
    }

    /// The window, the tray and then the services, which find both there
    fn open(&mut self, target: &EventLoopWindowTarget<()>) -> Result<(), Box<dyn Error>> {
        let Self { app, start, .. } = self;
        if !self.instance.is_heard()? {
            return Err("an older Conduit started at the same time, and shows its window".into());
        }
        app.set_window(Some(Rc::new(window::Window::new(target, app.clone())?)));
        let manager = ConnectionManager::with_urls(
            app.clone(),
            app.approvals().clone(),
            &*start.hub_http_url,
            &*start.hub_ws_url,
            &*start.loom_web_url,
        );
        let _ = app.0.manager.set(manager.clone());
        native::setup(app, &start.loom_web_url, &version())?;
        self.tray = Some(Tray::new(app.language())?);

        app.hear_menus();
        let asks = app.clone();
        TrayIconEvent::set_event_handler(Some(move |event| {
            if tray::shows(&event) {
                asks.post(Main::Show);
            }
        }));
        let asks = app.clone();
        self.instance.listen(move || asks.post(Main::Show));
        if !start.is_autostart {
            native::show(app);
        }

        let registering = manager.clone();
        app.runtime().spawn(async move {
            if let Err(error) = registering.ensure_registered_access_code().await {
                tracing::error!("failed to register Leyline access code on startup: {error}");
            }
        });
        app.runtime().spawn(manager.run());
        if !cfg!(debug_assertions) {
            let app = app.clone();
            app.runtime().spawn(async move {
                let mut ticker = tokio::time::interval(UPDATES_EVERY);
                ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
                loop {
                    ticker.tick().await;
                    native::check_updates(&app).await;
                }
            });
        }

        Ok(())
    }

    /// Releases everything, and the instance last: the next Conduit may start as soon as it's free
    fn end(&mut self) {
        let Some(runtime) = self.runtime.take() else {
            return;
        };
        self.is_ending = true;
        self.app.release_window();
        self.tray = None;
        self.app.finish();
        runtime.shutdown_timeout(ENDING);
        self.instance.release();
        tracing::info!("Conduit ended");
        #[cfg(target_os = "macos")]
        if self.app.relaunches() {
            system::relaunch();
        }
        self.start.log = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn notifications_follow_the_language_the_window_reports() {
        let (app, _screen) = testing::app(
            &tokio::runtime::Handle::current(),
            HostChannel::new(),
            PreferencesFile::new(None),
        );
        for (tag, language) in [
            ("ES_sv", Language::Es),
            ("fr-FR", Language::Fr),
            ("ja-JP", Language::Ja),
            ("sv-SE", Language::En),
        ] {
            native::speaks(&app, &Value::from(tag));
            assert_eq!(app.language(), language);
            assert!(matches!(app.next(), Some(Main::Speaks(sent)) if sent == language));
        }
    }

    #[test]
    fn its_names_are_the_apps() {
        let app: Value = serde_json::from_str(include_str!("../../app.json")).unwrap();
        assert_eq!(app["identifier"], IDENTIFIER);
        assert_eq!(app["name"], NAME);
    }

    #[test]
    fn the_menus_have_only_what_they_say() {
        assert!(matches!(Main::of_menu("show"), Some(Main::Show)));
        assert!(matches!(Main::of_menu("quit"), Some(Main::Quit)));
        assert!(matches!(
            Main::of_menu("close-window"),
            Some(Main::CloseFocused)
        ));
        #[cfg(target_os = "macos")]
        assert!(matches!(
            Main::of_menu("minimize-window"),
            Some(Main::MinimizeFocused)
        ));
        assert!(Main::of_menu("other").is_none());
    }
}
