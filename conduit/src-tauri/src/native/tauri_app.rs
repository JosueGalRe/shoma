//! The native window in Tauri's app (`--nsh`): a Tauri window, and what the app keeps in Tauri's state.

use std::{error::Error, ffi::c_void, ptr::NonNull, rc::Rc, sync::Arc};

use nsh_engine::HostChannel;
use tauri::{window::WindowBuilder, AppHandle, Listener, Manager, Runtime, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

use super::{
    app::{App, Change, LogicalSize, PhysicalSize, Window},
    art, changed, emitted, View, EVENTS,
};
use crate::{
    approvals::Approvals,
    manager::ConnectionManager,
    preferences::PreferencesFile,
    updates::{self, Updates},
};

const LABEL: &str = "native";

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
        self.try_state::<ConnectionManager>()
            .map(|manager| manager.inner())
    }

    fn updates(&self) -> Option<&Arc<Updates<updates::App<Self>>>> {
        self.try_state::<Arc<Updates<updates::App<Self>>>>()
            .map(|updates| updates.inner())
    }

    fn keep_updates(&self, updates: Arc<Updates<updates::App<Self>>>) {
        self.manage(updates);
    }

    fn starts_with_system(&self) -> Result<bool, String> {
        self.autolaunch()
            .is_enabled()
            .map_err(|error| error.to_string())
    }

    fn start_with_system(&self, enable: bool) -> Result<(), String> {
        let autolaunch = self.autolaunch();
        let switched = if enable {
            autolaunch.enable()
        } else {
            autolaunch.disable()
        };

        switched.map_err(|error| error.to_string())
    }

    /// With the arguments it has now, `--nsh` among them
    fn end_for_update(&self) {
        #[cfg(feature = "nsh-fixtures")]
        crate::desktop::in_tauri::ends(self);
        #[cfg(target_os = "macos")]
        self.request_restart();
        #[cfg(windows)]
        std::process::exit(0);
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

/// The window, hidden and still empty, for `open`. Main thread only.
pub fn create(app: &AppHandle) -> Result<(), Box<dyn Error>> {
    let builder = WindowBuilder::new(app, LABEL)
        .title("Sho'ma Conduit")
        .inner_size(f64::from(art::WIDTH), f64::from(art::HEIGHT))
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .shadow(true)
        .center()
        .visible(false);
    // The view draws the rounded corners there
    #[cfg(target_os = "macos")]
    let builder = builder.transparent(true);
    let window = builder.build()?;
    app.manage(View::new(HostChannel::new()));

    let handle = app.clone();
    window.on_window_event(move |event| {
        let change = match event {
            WindowEvent::CloseRequested { .. } => Change::Closing,
            WindowEvent::Resized(size) => Change::Resized(*size),
            WindowEvent::ScaleFactorChanged { .. } => Change::Rescaled,
            _ => return,
        };
        changed(&handle, change);
    });

    Ok(())
}

/// Opens the window on the manager's events. Call it before the manager starts, so it misses none.
pub fn setup(app: &AppHandle, web_url: &str) -> Result<(), Box<dyn Error>> {
    create(app)?;
    super::setup(app, web_url, &app.package_info().version.to_string())?;
    for event in EVENTS {
        let handle = app.clone();
        app.listen(event, move |sent| {
            match serde_json::from_str(sent.payload()) {
                Ok(payload) => emitted(&handle, event, &payload),
                Err(error) => tracing::error!(%error, event, "unexpected payload"),
            }
        });
    }

    Ok(())
}
