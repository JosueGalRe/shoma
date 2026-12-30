//! For the tests: the app with a window that isn't there, and nothing of the system.

use std::{
    cell::Cell,
    ffi::c_void,
    ptr::NonNull,
    rc::Rc,
    sync::{Arc, Weak},
};

use nsh_engine::HostChannel;
use serde_json::Value;

use super::{Desktop, Inner};
use crate::{
    native::app::{App, LogicalSize, PhysicalSize, Window},
    preferences::PreferencesFile,
};

/// The app on this thread, whose window is on the `Screen`, hidden. What other threads leave for it waits for `turn`.
pub fn app(
    runtime: &tokio::runtime::Handle,
    channel: HostChannel,
    preferences: PreferencesFile,
) -> (Desktop, Rc<Screen>) {
    let app = Desktop::new(|| {}, runtime.clone(), channel, preferences);
    let screen = Rc::<Screen>::default();
    app.set_window(Some(Rc::new(FakeWindow::new(&app, screen.clone()))));

    (app, screen)
}

/// Has `take` hear what the view says as `name`. It doesn't hold the app, whose own channel it's in.
pub fn hear(
    app: &Desktop,
    channel: &HostChannel,
    name: &str,
    take: impl Fn(&Desktop, &Value) + Send + Sync + 'static,
) {
    let app = Handle::of(app);
    channel.handle(name, move |call| {
        if let Some(app) = app.app() {
            take(&app, call.data());
        }
    });
}

/// The app, for who mustn't keep it
#[derive(Clone)]
pub struct Handle(Weak<Inner>);

impl Handle {
    pub fn of(app: &Desktop) -> Self {
        Self(Arc::downgrade(&app.0))
    }

    /// `None` once nobody holds it
    pub fn app(&self) -> Option<Desktop> {
        self.0.upgrade().map(Desktop)
    }
}

/// As the event loop does with what was left for it; `false` once the app has to end
pub fn turn(app: &Desktop) -> bool {
    std::iter::from_fn(|| app.next()).all(|main| app.handle(main))
}

#[derive(Default)]
pub struct Screen {
    pub visible: Cell<bool>,
    pub minimized: Cell<bool>,
    pub focused: Cell<bool>,
    pub fronted: Cell<usize>,
    pub minimizes: Cell<usize>,
}

pub struct FakeWindow {
    screen: Rc<Screen>,
    app: Handle,
}

impl FakeWindow {
    /// It doesn't hold the app: the thread keeps its window until the next one's
    pub fn new(app: &Desktop, screen: Rc<Screen>) -> Self {
        Self {
            screen,
            app: Handle::of(app),
        }
    }

    /// The view hears that it goes before it does
    fn leaves(&self) {
        let shows_code = self
            .app
            .app()
            .unwrap()
            .view()
            .unwrap()
            .presence()
            .shows_code();
        assert!(!shows_code, "it goes with the view still showing the code");
        self.screen.focused.set(false);
    }
}

impl Window for FakeWindow {
    fn handle(&self) -> Option<NonNull<c_void>> {
        None
    }

    fn show(&self) {
        self.screen.visible.set(true);
    }

    /// One in the Dock stays there: AppKit takes it off the screen, where it no longer is
    fn hide(&self) {
        self.leaves();
        self.screen.visible.set(false);
    }

    fn close(&self) {
        self.app.app().unwrap().close();
    }

    fn minimize(&self) {
        self.leaves();
        self.screen.minimized.set(true);
        self.screen.minimizes.set(self.screen.minimizes.get() + 1);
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
