//! What the native window needs from the app it's in: `desktop/`, or Tauri's (`tauri_app.rs`) for the fixtures and tests.

use std::{ffi::c_void, ptr::NonNull, rc::Rc, sync::Arc};

use super::View;
use crate::{
    approvals::Approvals,
    manager::ConnectionManager,
    preferences::PreferencesFile,
    tray::Language,
    updates::{self, Updates},
};

pub type LogicalSize = tauri::LogicalSize<f64>;
pub type PhysicalSize = tauri::PhysicalSize<u32>;

/// The app, from any thread
pub trait App: Clone + Send + Sync + 'static {
    /// Runs `act` on the main thread: now if this is it. Once the app ends it's dropped without running.
    fn on_main(&self, act: impl FnOnce(&Self) + Send + 'static);
    /// Like `on_main`, for what has an event loop of its own meanwhile, as a dialog of the system
    #[cfg(target_os = "macos")]
    fn on_main_alone(&self, act: impl FnOnce(&Self) + Send + 'static) {
        self.on_main(act);
    }
    /// Runs `act`, which the app's end waits for. `None`, without running it, once the app ends.
    fn uninterrupted<T>(&self, act: impl FnOnce() -> T) -> Option<T> {
        Some(act())
    }
    /// Where the work that isn't the window's runs
    fn runtime(&self) -> tokio::runtime::Handle;
    /// The native window, while there's one. On the main thread.
    fn window(&self) -> Option<Rc<dyn Window>>;
    /// `None` before there's a window
    fn view(&self) -> Option<&View>;
    fn approvals(&self) -> &Approvals;
    fn preferences(&self) -> &PreferencesFile;
    fn manager(&self) -> Option<&ConnectionManager>;
    fn updates(&self) -> Option<&Arc<Updates<updates::App<Self>>>>;
    /// Keeps them for `updates`, once
    fn keep_updates(&self, updates: Arc<Updates<updates::App<Self>>>);
    fn starts_with_system(&self) -> Result<bool, String>;
    fn start_with_system(&self, enable: bool) -> Result<(), String>;
    /// The language the window speaks: as it starts, and each time it changes
    fn speaks(&self, _: Language) {}
    /// Ends the process for the update that is installed, or whose installer is open. On macOS it opens the new version,
    /// with the arguments this one has; on Windows the installer does.
    fn end_for_update(&self);
}

/// The window the view goes in, on the main thread
pub trait Window {
    /// The content view on macOS, and the `HWND` on Windows
    fn handle(&self) -> Option<NonNull<c_void>>;
    fn show(&self);
    fn hide(&self);
    /// As the user closes it
    fn close(&self);
    fn minimize(&self);
    fn unminimize(&self);
    fn focus(&self);
    fn is_focused(&self) -> bool;
    fn is_visible(&self) -> bool;
    fn is_minimized(&self) -> bool;
    fn drag(&self);
    fn center(&self);
    fn inner_size(&self) -> Option<PhysicalSize>;
    fn resize(&self, size: LogicalSize);
    /// What its screen leaves for windows
    fn room(&self) -> Option<LogicalSize>;
}

pub fn bring_to_front(window: &dyn Window) {
    window.show();
    window.unminimize();
    window.focus();
}

/// What happens to the window, which its app tells with `changed`
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Change {
    /// The user closes it, which only hides it
    Closing,
    /// Also as it's minimized or restored on Windows
    Resized(PhysicalSize),
    /// Another monitor may have less room, or more
    Rescaled,
}
