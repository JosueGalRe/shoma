//! The main window drawn with NSH, in this process and on the same `ConnectionManager` (feature `nsh`, flag `--nsh`).
//!
//! The webview window draws what this one doesn't (settings, devices, approvals and updates) and shows only for them.

mod art;
#[cfg(target_os = "macos")]
pub mod close_menu;
mod controls;
mod copy;
pub mod host;
mod qr;
mod state;
mod view;

#[cfg(feature = "nsh-fixtures")]
pub mod fixtures;

use std::{cell::RefCell, error::Error, mem::ManuallyDrop, rc::Rc};

#[cfg(target_os = "macos")]
use nsh_platform_macos::{AppOptions, AppView};
#[cfg(windows)]
use nsh_platform_windows::{AppOptions, AppView};

use nsh_engine::{HostCall, HostChannel, Root};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{
    window::WindowBuilder, AppHandle, Emitter, Listener, LogicalSize, Manager, Window, WindowEvent,
};

use crate::{
    manager::ConnectionManager,
    webview_window::{self, bring_to_front},
};
use view::ConduitWindow;

const LABEL: &str = "native";
const REQUESTS: [(&str, Request); 5] = [
    (host::RETRY, Request::Retry),
    (host::SETTINGS, Request::Settings),
    (host::CLOSE, Request::Close),
    (host::DRAG, Request::Drag),
    (host::TEXT_SCALE, Request::TextScale),
];

/// What the window asks of the app
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Request {
    Retry,
    Settings,
    Close,
    Drag,
    TextScale,
}

#[derive(Deserialize)]
struct ConnectionChanged {
    state: Value,
}

#[derive(Deserialize)]
struct CodeChanged {
    code: Option<String>,
}

/// The view in the window. `AppView` belongs to the main thread.
struct Native {
    view: Rc<AppView>,
    text_scale: f64,
    #[cfg(windows)]
    ole: Ole,
}

thread_local! {
    // Never dropped by the thread: past the event loop, the graphics devices can no longer be released (`shutdown` does)
    static NATIVE: RefCell<Option<ManuallyDrop<Native>>> = const { RefCell::new(None) };
}

/// The view, granted only the clipboard and the names in `REQUESTS`: NSH drops any other post without an error
pub fn root() -> Root {
    let capabilities = json!({
        "clipboard": true,
        "host": REQUESTS.map(|(name, _)| name),
    });

    Root::of::<ConduitWindow>().capabilities_json(&capabilities.to_string())
}

/// Brings the native window to the front; `false` when the app runs without it
pub fn show(app: &AppHandle) -> bool {
    let Some(window) = app.get_window(LABEL) else {
        return false;
    };
    bring_to_front(&window);
    let _ = app.emit("native-window-shown", ());

    true
}

pub fn is_visible(app: &AppHandle) -> bool {
    app.get_window(LABEL)
        .is_some_and(|window| window.is_visible().unwrap_or(false))
}

/// Opens the window on the manager's events. Call it before the manager starts, so it misses none.
pub fn setup(app: &AppHandle, web_url: &str) -> Result<(), Box<dyn Error>> {
    let channel = open(app, |app, _, request| match request {
        Request::Retry => {
            let manager = app.state::<ConnectionManager>().inner().clone();
            tauri::async_runtime::spawn(async move { manager.reconnect_now().await });
        }
        // The webview window shows itself once it draws them
        Request::Settings => webview_window::send(app, "open-settings", Value::Null),
        // `main.rs` hides the windows that close
        Request::Close => {
            if let Some(window) = app.get_window(LABEL) {
                let _ = window.close();
            }
        }
        Request::Drag | Request::TextScale => {}
    })?;
    send(&channel, host::WEB_URL, web_url.into());

    let connection = channel.clone();
    app.listen(
        "connection-state-changed",
        move |event| match serde_json::from_str::<ConnectionChanged>(event.payload()) {
            Ok(changed) => send(&connection, host::CONNECTION, changed.state),
            Err(error) => tracing::error!(%error, "unexpected connection-state-changed payload"),
        },
    );
    let code = channel.clone();
    app.listen(
        "access-code-changed",
        move |event| match serde_json::from_str::<CodeChanged>(event.payload()) {
            Ok(changed) => send(&code, host::CODE, changed.code.into()),
            Err(error) => tracing::error!(%error, "unexpected access-code-changed payload"),
        },
    );
    let generating = channel.clone();
    app.listen("access-code-generating", move |_| {
        send(&generating, host::CODE, Value::Null)
    });
    app.listen(
        "language-changed",
        move |event| match serde_json::from_str::<String>(event.payload()) {
            Ok(language) => send(&channel, host::LANGUAGE, language.into()),
            Err(error) => tracing::error!(%error, "unexpected language-changed payload"),
        },
    );

    Ok(())
}

fn send(channel: &HostChannel, name: &str, data: Value) {
    if let Err(error) = channel.send(name, data) {
        tracing::error!(%error, name, "failed to update the native window");
    }
}

/// The window, hidden, with the app's view in it. Main thread only.
fn open(
    app: &AppHandle,
    on_request: impl Fn(&AppHandle, &HostCall, Request) + Clone + Send + Sync + 'static,
) -> Result<HostChannel, Box<dyn Error>> {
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

    let channel = HostChannel::new();
    let app = app.clone();
    handle_requests(&channel, move |call, request| {
        match request {
            Request::Drag => {
                if let Some(window) = app.get_window(LABEL) {
                    let _ = window.start_dragging();
                }
            }
            Request::TextScale => {
                let text_scale = call.data().as_f64().unwrap_or(1.0);
                let window = app.get_window(LABEL);
                let _ = app.run_on_main_thread(move || {
                    if let Some(window) = window {
                        set_text_scale(&window, text_scale);
                    }
                });
            }
            Request::Retry | Request::Settings | Request::Close => {}
        }
        on_request(&app, call, request);
    });

    let native = embed(&window, channel.clone())?;
    native.view.load(root().into());
    NATIVE.set(Some(ManuallyDrop::new(native)));
    let resized = window.clone();
    window.on_window_event(move |event| {
        #[cfg(windows)]
        if let WindowEvent::Resized(size) = event {
            with_native(|native| native.place(*size));
        }
        // Another monitor may have less room, or more
        if let WindowEvent::ScaleFactorChanged { .. } = event {
            with_native(|native| native.fit(&resized));
        }
    });

    Ok(channel)
}

/// The handlers live in the channel, so none may hold it: it would never be dropped
fn handle_requests(
    channel: &HostChannel,
    on_request: impl Fn(&HostCall, Request) + Clone + Send + Sync + 'static,
) {
    for (name, request) in REQUESTS {
        let on_request = on_request.clone();
        channel.handle(name, move |call| on_request(&call, request));
    }
}

/// Stops the view and releases it. On the main thread, as the event loop ends.
pub fn shutdown() {
    let Some(native) = NATIVE.take() else {
        return;
    };
    let native = ManuallyDrop::into_inner(native);
    let channel = native.view.host();
    for (name, _) in REQUESTS {
        channel.remove_handler(name);
    }
    native.view.stop();
    native.detach();
}

fn with_native(act: impl FnOnce(&Native)) {
    NATIVE.with_borrow(|native| {
        if let Some(native) = native {
            act(native);
        }
    });
}

fn set_text_scale(window: &Window, text_scale: f64) {
    let changed = NATIVE.with_borrow_mut(|native| {
        native.as_mut().is_some_and(|native| {
            std::mem::replace(&mut native.text_scale, text_scale) != text_scale
        })
    });
    if changed {
        with_native(|native| native.fit(window));
        let _ = window.center();
    }
}

/// How much larger than its design the window is drawn: the system's text size, as far as a screen of `room` holds it
fn window_scale(text_scale: f64, room: Option<LogicalSize<f64>>) -> f64 {
    let fits = room.map_or(f64::INFINITY, |room| {
        (room.width / f64::from(art::WIDTH)).min(room.height / f64::from(art::HEIGHT))
    });

    text_scale.min(fits).max(1.0)
}

impl Native {
    /// The whole window follows the text size, not only its text, so everything keeps its place
    fn fit(&self, window: &Window) {
        let monitor = window
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| window.primary_monitor().ok().flatten());
        let room = monitor.map(|monitor| {
            monitor
                .work_area()
                .size
                .to_logical::<f64>(monitor.scale_factor())
        });
        let scale = window_scale(self.text_scale, room);
        #[allow(clippy::cast_possible_truncation)]
        self.view.set_ui_scale(scale as f32);
        let _ = window.set_size(LogicalSize::new(
            f64::from(art::WIDTH) * scale,
            f64::from(art::HEIGHT) * scale,
        ));
    }
}

#[cfg(target_os = "macos")]
fn embed(window: &Window, host: HostChannel) -> Result<Native, Box<dyn Error>> {
    use nsh_platform_macos::{objc2::MainThreadMarker, objc2_app_kit::NSView};

    let mtm = MainThreadMarker::new().ok_or("the native window opens on the main thread")?;
    let view = AppView::new(
        mtm,
        AppOptions {
            host,
            // Or it paints a background behind the rounded corners
            transparent: true,
            ..AppOptions::default()
        },
    );
    let native = view.view();
    let parent = window.ns_view()?.cast::<NSView>();
    // SAFETY: the content view of a window that is alive, used on the main thread
    let parent = unsafe { parent.as_ref() }.ok_or("the native window has no content view")?;
    native.setFrame(parent.bounds());
    parent.addSubview(&native);
    // The keyboard goes to NSH's root view instead of the window's own
    if let (Some(window), Some(root)) = (native.window(), native.subviews().firstObject()) {
        window.makeFirstResponder(Some(&root));
    }

    Ok(Native {
        view,
        text_scale: 1.0,
    })
}

#[cfg(target_os = "macos")]
impl Native {
    fn detach(self) {
        self.view.view().removeFromSuperview();
    }
}

/// OLE on this thread, which NSH's clipboard needs
#[cfg(windows)]
struct Ole;

#[cfg(windows)]
impl Ole {
    fn start() -> nsh_platform_windows::windows::core::Result<Self> {
        // SAFETY: a plain call, paired with the one in `drop`
        unsafe { nsh_platform_windows::windows::Win32::System::Ole::OleInitialize(None)? };
        Ok(Self)
    }
}

#[cfg(windows)]
impl Drop for Ole {
    fn drop(&mut self) {
        // SAFETY: pairs the `OleInitialize` of `start`, on the same thread
        unsafe { nsh_platform_windows::windows::Win32::System::Ole::OleUninitialize() };
    }
}

#[cfg(windows)]
fn embed(window: &Window, host: HostChannel) -> Result<Native, Box<dyn Error>> {
    use nsh_platform_windows::windows::Win32::Foundation::HWND;

    let ole = Ole::start()?;
    let view = AppView::new(
        Some(HWND(window.hwnd()?.0)),
        AppOptions {
            host,
            ..AppOptions::default()
        },
    )?;
    let native = Native {
        view,
        text_scale: 1.0,
        ole,
    };
    native.place(window.inner_size()?);
    forward_focus(HWND(window.hwnd()?.0), native.view.hwnd())?;

    Ok(native)
}

/// Passes the keyboard on to `child` whenever Windows gives it to `host`, and only then, so it takes it from no other
/// window. Tauri's `Focused` isn't enough: it can miss the first activation, which leaves the keyboard in `host`.
#[cfg(windows)]
fn forward_focus(
    host: nsh_platform_windows::windows::Win32::Foundation::HWND,
    child: nsh_platform_windows::windows::Win32::Foundation::HWND,
) -> nsh_platform_windows::windows::core::Result<()> {
    use nsh_platform_windows::windows::Win32::UI::Shell::SetWindowSubclass;

    // SAFETY: both windows are this thread's, and `host` stops forwarding before `child` goes (`stop_forwarding`)
    unsafe { SetWindowSubclass(host, Some(focus_proc), 0, child.0 as usize) }.ok()
}

#[cfg(windows)]
fn stop_forwarding(host: nsh_platform_windows::windows::Win32::Foundation::HWND) {
    use nsh_platform_windows::windows::Win32::UI::Shell::RemoveWindowSubclass;

    // SAFETY: a plain call on this thread; it fails harmlessly when there is nothing to remove
    let _ = unsafe { RemoveWindowSubclass(host, Some(focus_proc), 0) };
}

#[cfg(windows)]
unsafe extern "system" fn focus_proc(
    host: nsh_platform_windows::windows::Win32::Foundation::HWND,
    message: u32,
    wparam: nsh_platform_windows::windows::Win32::Foundation::WPARAM,
    lparam: nsh_platform_windows::windows::Win32::Foundation::LPARAM,
    _id: usize,
    child: usize,
) -> nsh_platform_windows::windows::Win32::Foundation::LRESULT {
    use nsh_platform_windows::windows::Win32::{
        Foundation::HWND,
        UI::{
            Input::KeyboardAndMouse::SetFocus,
            Shell::DefSubclassProc,
            WindowsAndMessaging::{WM_NCDESTROY, WM_SETFOCUS},
        },
    };

    if message == WM_NCDESTROY {
        stop_forwarding(host);
    }
    // SAFETY: the arguments as they came. Tauri's window goes first, so it still tracks its focus
    let result = unsafe { DefSubclassProc(host, message, wparam, lparam) };
    if message == WM_SETFOCUS {
        // SAFETY: `child` is a window of this thread (`forward_focus`)
        let _ = unsafe { SetFocus(Some(HWND(child as *mut _))) };
    }

    result
}

#[cfg(windows)]
impl Native {
    fn place(&self, size: tauri::PhysicalSize<u32>) {
        use nsh_platform_windows::windows::Win32::UI::WindowsAndMessaging::MoveWindow;

        let (Ok(width), Ok(height)) = (i32::try_from(size.width), i32::try_from(size.height))
        else {
            return;
        };
        // SAFETY: the view's own window, on its thread
        if let Err(error) = unsafe { MoveWindow(self.view.hwnd(), 0, 0, width, height, true) } {
            tracing::error!(%error, "failed to resize the native window's view");
        }
    }

    fn detach(self) {
        use nsh_platform_windows::windows::Win32::UI::WindowsAndMessaging::{
            DestroyWindow, GetParent,
        };

        let Self { view, ole, .. } = self;
        // SAFETY: as in `place`
        if let Ok(host) = unsafe { GetParent(view.hwnd()) } {
            stop_forwarding(host);
        }
        // SAFETY: as in `place`; nothing uses the window afterwards
        let _ = unsafe { DestroyWindow(view.hwnd()) };
        // The view's COM objects go before OLE does
        drop(view);
        drop(ole);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;

    #[test]
    fn the_requests_die_with_their_channel() {
        let held = Arc::new(());
        let channel = HostChannel::new();
        let inside = held.clone();
        handle_requests(&channel, move |_, _| {
            let _ = &inside;
        });
        assert!(Arc::strong_count(&held) > 1);

        drop(channel);
        assert_eq!(Arc::strong_count(&held), 1);
    }

    #[cfg(windows)]
    #[test]
    fn the_host_passes_its_focus_to_the_view_until_it_stops() {
        use nsh_platform_windows::windows::{
            core::w,
            Win32::UI::{
                Input::KeyboardAndMouse::{GetFocus, SetFocus},
                WindowsAndMessaging::{
                    CreateWindowExW, DestroyWindow, WINDOW_EX_STYLE, WINDOW_STYLE, WS_CHILD,
                    WS_POPUP,
                },
            },
        };

        let window = |style: WINDOW_STYLE, parent| {
            // SAFETY: a system class with no data of its own, on this thread
            unsafe {
                CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    w!("STATIC"),
                    w!(""),
                    style,
                    0,
                    0,
                    10,
                    10,
                    parent,
                    None,
                    None,
                    None,
                )
            }
            .unwrap()
        };
        let host = window(WS_POPUP, None);
        let child = window(WS_CHILD, Some(host));
        let other = window(WS_POPUP, None);
        // SAFETY: plain calls on this thread's windows
        let focus = |target| unsafe {
            let _ = SetFocus(Some(target));
            GetFocus()
        };

        assert_eq!(focus(other), other);
        forward_focus(host, child).unwrap();
        // SAFETY: a plain query
        assert_eq!(unsafe { GetFocus() }, other, "it took the focus unasked");
        assert_eq!(focus(host), child);
        assert_eq!(focus(other), other);
        assert_eq!(focus(host), child);

        stop_forwarding(host);
        assert_eq!(focus(host), host);
        // SAFETY: this thread's windows, `child` with its parent
        unsafe {
            let _ = DestroyWindow(host);
            let _ = DestroyWindow(other);
        }
    }

    #[test]
    fn the_window_grows_with_the_text_as_far_as_the_screen_holds_it() {
        let screen = |width, height| Some(LogicalSize::new(width, height));

        assert_eq!(window_scale(1.0, screen(1920.0, 1040.0)), 1.0);
        assert_eq!(window_scale(1.25, screen(1920.0, 1040.0)), 1.25);
        assert_eq!(window_scale(2.25, screen(1920.0, 1040.0)), 2.25);
        assert_eq!(window_scale(2.25, screen(1216.0, 1040.0)), 2.0);
        assert_eq!(window_scale(2.25, screen(1920.0, 600.0)), 1.5);
        assert_eq!(window_scale(1.5, screen(500.0, 300.0)), 1.0);
        assert_eq!(window_scale(1.5, None), 1.5);
    }
}
