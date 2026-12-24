//! The native window in Tauri's app, for the fixtures and the tests: a Tauri window, and what it needs in Tauri's state.
//! It has no connection, no updates of its own and no entry in the system.

use std::{ffi::c_void, ptr::NonNull, rc::Rc, sync::Arc};

use tauri::{AppHandle, Manager, Runtime};

use super::{
    app::{App, LogicalSize, PhysicalSize, Window},
    View,
};
use crate::{
    approvals::Approvals,
    manager::ConnectionManager,
    preferences::PreferencesFile,
    updates::{self, Updates},
};

pub const LABEL: &str = "native";

impl<R: Runtime> App for AppHandle<R> {
    fn on_main(&self, act: impl FnOnce(&Self) + Send + 'static) {
        let app = self.clone();
        let _ = self.run_on_main_thread(move || act(&app));
    }

    fn runtime(&self) -> tokio::runtime::Handle {
        tauri::async_runtime::handle().inner().clone()
    }

    fn window(&self) -> Option<Rc<dyn Window>> {
        Some(Rc::new(self.get_window(LABEL)?))
    }

    fn view(&self) -> Option<&View> {
        self.try_state::<View>().map(|view| view.inner())
    }

    fn approvals(&self) -> &Approvals {
        self.state::<Approvals>().inner()
    }

    fn preferences(&self) -> &PreferencesFile {
        self.state::<PreferencesFile>().inner()
    }

    fn manager(&self) -> Option<&ConnectionManager> {
        None
    }

    fn updates(&self) -> Option<&Arc<Updates<updates::App<Self>>>> {
        None
    }

    fn keep_updates(&self, _: Arc<Updates<updates::App<Self>>>) {}

    fn starts_with_system(&self) -> Result<bool, String> {
        Err("only Conduit starts with the system".into())
    }

    fn start_with_system(&self, _: bool) -> Result<(), String> {
        self.starts_with_system().map(drop)
    }

    fn end_for_update(&self) {
        self.exit(0);
    }
}

impl<R: Runtime> Window for tauri::Window<R> {
    #[cfg(target_os = "macos")]
    fn handle(&self) -> Option<NonNull<c_void>> {
        NonNull::new(self.ns_view().ok()?)
    }

    #[cfg(windows)]
    fn handle(&self) -> Option<NonNull<c_void>> {
        NonNull::new(self.hwnd().ok()?.0)
    }

    fn show(&self) {
        let _ = Self::show(self);
    }

    fn hide(&self) {
        let _ = Self::hide(self);
    }

    fn close(&self) {
        let _ = Self::close(self);
    }

    fn minimize(&self) {
        let _ = Self::minimize(self);
    }

    fn unminimize(&self) {
        let _ = Self::unminimize(self);
    }

    fn focus(&self) {
        let _ = self.set_focus();
    }

    fn is_focused(&self) -> bool {
        Self::is_focused(self).unwrap_or(false)
    }

    fn is_visible(&self) -> bool {
        Self::is_visible(self).unwrap_or(true)
    }

    fn is_minimized(&self) -> bool {
        Self::is_minimized(self).unwrap_or(false)
    }

    fn drag(&self) {
        let _ = self.start_dragging();
    }

    fn center(&self) {
        let _ = Self::center(self);
    }

    fn inner_size(&self) -> Option<PhysicalSize> {
        Self::inner_size(self).ok()
    }

    fn resize(&self, size: LogicalSize) {
        let _ = self.set_size(size);
    }

    fn room(&self) -> Option<LogicalSize> {
        let monitor = self.current_monitor().ok().flatten();
        let monitor = monitor.or_else(|| self.primary_monitor().ok().flatten())?;

        Some(monitor.work_area().size.to_logical(monitor.scale_factor()))
    }
}
