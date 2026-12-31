//! The window of the native view, a Tao window

use std::{ffi::c_void, ptr::NonNull};

#[cfg(target_os = "macos")]
use tao::platform::macos::{WindowBuilderExtMacOS, WindowExtMacOS};
#[cfg(windows)]
use tao::platform::windows::{WindowBuilderExtWindows, WindowExtWindows};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    error::OsError,
    event_loop::EventLoopWindowTarget,
    monitor::MonitorHandle,
    window::WindowBuilder,
};

use super::Desktop;
use crate::native::{app, WINDOW_SIZE};
use crate::{host::Host, i18n::text};

pub struct Window {
    window: tao::window::Window,
    app: Desktop,
}

impl Window {
    /// Hidden and still empty
    pub fn new<T>(target: &EventLoopWindowTarget<T>, app: Desktop) -> Result<Self, OsError> {
        let builder = WindowBuilder::new()
            .with_title(text(app.language(), "app-name"))
            .with_inner_size(WINDOW_SIZE)
            .with_resizable(false)
            .with_maximizable(false)
            .with_decorations(false)
            .with_visible(false);
        // The view draws the rounded corners there
        #[cfg(target_os = "macos")]
        let builder = builder
            .with_transparent(true)
            .with_has_shadow(true)
            .with_fullsize_content_view(true)
            .with_automatic_window_tabbing(false);
        #[cfg(windows)]
        let builder = {
            use tao::{platform::windows::IconExtWindows, window::Icon};

            let icon = Icon::from_resource(super::ICON, None)
                .inspect_err(|error| tracing::error!(%error, "Conduit has no icon"))
                .ok();
            builder.with_undecorated_shadow(true).with_window_icon(icon)
        };
        let window = Self {
            window: builder.build(target)?,
            app,
        };
        app::Window::center(&window);

        Ok(window)
    }

    fn monitor(&self) -> Option<MonitorHandle> {
        let current = self.window.current_monitor();

        current.or_else(|| self.window.primary_monitor())
    }
}

impl app::Window for Window {
    #[cfg(target_os = "macos")]
    fn handle(&self) -> Option<NonNull<c_void>> {
        NonNull::new(self.window.ns_view())
    }

    #[cfg(windows)]
    fn handle(&self) -> Option<NonNull<c_void>> {
        NonNull::new(self.window.hwnd() as *mut c_void)
    }

    fn show(&self) {
        self.window.set_visible(true);
    }

    fn hide(&self) {
        self.window.set_visible(false);
    }

    fn close(&self) {
        self.app.close();
    }

    fn minimize(&self) {
        self.window.set_minimized(true);
    }

    fn unminimize(&self) {
        self.window.set_minimized(false);
    }

    fn focus(&self) {
        self.window.set_focus();
    }

    fn is_focused(&self) -> bool {
        self.window.is_focused()
    }

    fn is_visible(&self) -> bool {
        self.window.is_visible()
    }

    fn is_minimized(&self) -> bool {
        self.window.is_minimized()
    }

    fn drag(&self) {
        let _ = self.window.drag_window();
    }

    fn center(&self) {
        let Some(monitor) = self.monitor() else {
            return;
        };
        let (corner, room) = work_area(&monitor);
        self.window
            .set_outer_position(centered(corner, room, self.window.outer_size()));
    }

    fn inner_size(&self) -> Option<PhysicalSize<u32>> {
        Some(self.window.inner_size())
    }

    fn resize(&self, size: LogicalSize<f64>) {
        self.window.set_inner_size(size);
    }

    fn room(&self) -> Option<LogicalSize<f64>> {
        let monitor = self.monitor()?;
        let (_, room) = work_area(&monitor);

        Some(room.to_logical(monitor.scale_factor()))
    }
}

/// The middle of a `room` with its `corner` there, which may be left of the main screen, or above it
fn centered(
    corner: PhysicalPosition<i32>,
    room: PhysicalSize<u32>,
    size: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    #[allow(clippy::cast_possible_wrap)]
    let middle = |room: u32, size: u32| (room as i32 - size as i32) / 2;

    PhysicalPosition::new(
        corner.x + middle(room.width, size.width),
        corner.y + middle(room.height, size.height),
    )
}

/// What the menu bar and the Dock leave
#[cfg(target_os = "macos")]
fn work_area(monitor: &MonitorHandle) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    use nsh_platform_macos::objc2_app_kit::NSScreen;
    use tao::platform::macos::MonitorHandleExtMacOS;

    let Some(screen) = monitor.ns_screen() else {
        return (monitor.position(), monitor.size());
    };
    // SAFETY: an `NSScreen` that AppKit has, used on the main thread at once
    let screen = unsafe { &*screen.cast::<NSScreen>() };
    let (whole, visible) = (screen.frame(), screen.visibleFrame());
    let scale = monitor.scale_factor();
    let mut corner = monitor.position().to_logical::<f64>(scale);
    corner.x += visible.origin.x - whole.origin.x;
    // AppKit counts from the bottom
    corner.y += (whole.origin.y + whole.size.height) - (visible.origin.y + visible.size.height);
    let room = LogicalSize::new(visible.size.width, visible.size.height);

    (corner.to_physical(scale), room.to_physical(scale))
}

/// What the taskbar leaves
#[cfg(windows)]
fn work_area(monitor: &MonitorHandle) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    use tao::platform::windows::MonitorHandleExtWindows;
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MONITORINFO};

    // SAFETY: a monitor's handle, and a local value that knows its size
    let info = unsafe {
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..std::mem::zeroed()
        };
        (GetMonitorInfoW(monitor.hmonitor() as *mut c_void, &raw mut info) != 0).then_some(info)
    };
    let Some(MONITORINFO { rcWork: room, .. }) = info else {
        return (monitor.position(), monitor.size());
    };

    (
        PhysicalPosition::new(room.left, room.top),
        PhysicalSize::new(
            (room.right - room.left).unsigned_abs(),
            (room.bottom - room.top).unsigned_abs(),
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_opens_in_the_middle_of_what_its_screen_leaves() {
        let center = |corner: (i32, i32), room: (u32, u32), size: (u32, u32)| {
            let place = centered(corner.into(), room.into(), size.into());
            (place.x, place.y)
        };
        assert_eq!(center((0, 0), (1920, 1040), (608, 400)), (656, 320));
        assert_eq!(center((0, 76), (3024, 1888), (1216, 800)), (904, 620));
        // On a screen to the left, and larger than what there is
        assert_eq!(center((-1920, 0), (1920, 1040), (608, 400)), (-1264, 320));
        assert_eq!(center((0, 0), (500, 300), (608, 400)), (-54, -50));
    }
}
