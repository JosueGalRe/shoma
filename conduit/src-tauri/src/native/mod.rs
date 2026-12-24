//! The main window drawn with NSH, in this process and on the same `ConnectionManager` (feature `nsh`, flag `--nsh`).
//!
//! The webview window draws what this one doesn't (updates) and shows only for them. It also stores the language.

#[cfg(target_os = "macos")]
pub mod app_hiding;
mod approval;
mod art;
#[cfg(target_os = "macos")]
pub mod close_menu;
mod controls;
mod copy;
mod devices;
mod dialog;
pub mod host;
mod presence;
mod qr;
mod settings;
mod state;
mod view;

#[cfg(feature = "nsh-fixtures")]
pub mod fixtures;

use std::{
    cell::RefCell,
    error::Error,
    mem::ManuallyDrop,
    rc::Rc,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex, PoisonError,
    },
};

#[cfg(target_os = "macos")]
use nsh_platform_macos::{AppOptions, AppView};
#[cfg(windows)]
use nsh_platform_windows::{AppOptions, AppView};

use nsh_engine::{HostCall, HostChannel, Root};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{
    window::WindowBuilder, AppHandle, Emitter, Listener, LogicalSize, Manager, Runtime, Window,
    WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;

use crate::{
    approvals::{self, Approvals},
    manager::ConnectionManager,
    persistence,
    webview_window::{self, bring_to_front},
};
use presence::{Leave, Presence};
use view::ConduitWindow;

const LABEL: &str = "native";
const REQUESTS: [(&str, Request); 12] = [
    (host::RETRY, Request::Retry),
    (host::CLOSE, Request::Close),
    (host::DRAG, Request::Drag),
    (host::TEXT_SCALE, Request::TextScale),
    (host::APPROVAL_ANSWER, Request::ApprovalAnswer),
    (host::PRESENTABLE, Request::Presentable),
    (host::LIST_DEVICES, Request::ListDevices),
    (host::REVOKE_DEVICE, Request::RevokeDevice),
    (host::SET_LANGUAGE, Request::SetLanguage),
    (host::READ_AUTOSTART, Request::ReadAutostart),
    (host::SET_AUTOSTART, Request::SetAutostart),
    (host::CHECK_UPDATE, Request::CheckUpdate),
];

/// What the window asks of the app
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Request {
    Retry,
    Close,
    Drag,
    TextScale,
    ApprovalAnswer,
    Presentable,
    ListDevices,
    RevokeDevice,
    SetLanguage,
    ReadAutostart,
    SetAutostart,
    CheckUpdate,
}

#[derive(Deserialize)]
struct ConnectionChanged {
    state: Value,
}

#[derive(Deserialize)]
struct CodeChanged {
    code: Option<String>,
}

/// The user's answer to a device approval
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApprovalAnswer {
    approval_id: String,
    approved: bool,
}

/// The device to revoke, and which of the view's attempts it is
#[derive(Deserialize)]
struct Revocation {
    identity: String,
    attempt: u64,
}

/// Whether to start with the system, and which of the view's attempts to change it this is
#[derive(Clone, Copy, Deserialize)]
struct AutostartChange {
    enable: bool,
    attempt: u64,
}

/// What the view has drawn: the request `approval_id`, and all that was sent until `revision`
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Drawn {
    approval_id: String,
    revision: u64,
}

/// The way to the view, for what doesn't come as an event of the app, and who has its window open
pub struct View {
    channel: HostChannel,
    presence: Mutex<Presence>,
    /// Counts what a window shown for a request must have drawn first
    revision: AtomicU64,
    /// Held to read the devices and send them, so the last list sent is the last one read
    devices: Mutex<()>,
    /// Held to change how the app starts, read it and send it, for the same
    autostart: Mutex<()>,
}

impl View {
    pub fn new(channel: HostChannel) -> Self {
        Self {
            channel,
            presence: Mutex::default(),
            revision: AtomicU64::default(),
            devices: Mutex::default(),
            autostart: Mutex::default(),
        }
    }

    pub fn presence(&self) -> Presence {
        *self.presence.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The view hears whether it draws the code before the window shows or hides
    fn update<T>(&self, change: impl FnOnce(&mut Presence) -> T) -> T {
        let mut presence = self.presence.lock().unwrap_or_else(PoisonError::into_inner);
        let showed = presence.shows_code();
        let changed = change(&mut presence);
        if presence.shows_code() != showed {
            self.send_drawn(host::CODE_VISIBLE, (!showed).into());
        }

        changed
    }

    fn send_drawn(&self, name: &str, data: Value) {
        send(&self.channel, name, data);
        // Afterwards, so a revision never stands for something not yet sent
        self.revision.fetch_add(1, Ordering::SeqCst);
    }

    /// `presentable` follows, once the view has drawn all of this revision. The request `id` was sent before.
    fn ask_to_present(&self, id: &str) {
        let revision = self.revision.load(Ordering::SeqCst);
        let drawn = json!({ "approvalId": id, "revision": revision });
        send(&self.channel, host::PRESENT, drawn);
    }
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

/// The view, granted only the clipboard, web links and the names in `REQUESTS`: NSH drops any other post without an error
pub fn root() -> Root {
    let capabilities = json!({
        "clipboard": true,
        "openUrl": { "schemes": ["https"] },
        "host": REQUESTS.map(|(name, _)| name),
    });

    Root::of::<ConduitWindow>().capabilities_json(&capabilities.to_string())
}

/// Acts on the window and its `Presence` one change after another
fn on_main<R: Runtime>(
    app: &AppHandle<R>,
    act: impl FnOnce(&AppHandle<R>, &Window<R>, &View) + Send + 'static,
) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let (Some(window), Some(view)) = (handle.get_window(LABEL), handle.try_state::<View>()) {
            act(&handle, &window, &view);
        }
    });
}

/// Brings the native window to the front because the user asks for it; `false` when the app runs without it
pub fn show<R: Runtime>(app: &AppHandle<R>) -> bool {
    if app.get_window(LABEL).is_none() {
        return false;
    }
    on_main(app, |app, window, view| {
        view.update(Presence::opened);
        present(window);
        // The webview window comes back with what it had open, which would cover a request
        let holds = app
            .try_state::<Approvals>()
            .is_some_and(|approvals| approvals.holds_webview());
        if !holds {
            let _ = app.emit("native-window-shown", ());
        }
    });

    true
}

/// The view has drawn a device approval: the window comes to the front, until `request_over`. Not before, as a window
/// that was just closed still has the code; and not for another request, which the view may not have drawn yet.
pub fn presentable<R: Runtime>(app: &AppHandle<R>, drawn: &Value) {
    let drawn = match Drawn::deserialize(drawn) {
        Ok(drawn) => drawn,
        Err(error) => {
            tracing::error!(%error, "unexpected word from the native window");
            return;
        }
    };
    on_main(app, move |app, window, view| {
        if !app.state::<Approvals>().is_waiting_for(&drawn.approval_id) {
            return;
        }
        // Something changed meanwhile, such as the user closing the window
        if drawn.revision != view.revision.load(Ordering::SeqCst) {
            view.ask_to_present(&drawn.approval_id);
            return;
        }
        let covers = webview_on_screen(app).is_some() && !is_in_front(window);
        #[cfg(windows)]
        let elsewhere = is_user_elsewhere();
        #[cfg(target_os = "macos")]
        let elsewhere = {
            let front = app_hiding::front_app().filter(|app| *app != app_hiding::own_process());
            view.update(|presence| presence.interrupts(front));
            front.is_some()
        };
        view.update(|presence| presence.request_shown(covers, elsewhere));
        present(window);
    });
}

fn webview_on_screen<R: Runtime>(app: &AppHandle<R>) -> Option<Window<R>> {
    let window = app.get_webview_window("main")?.as_ref().window();
    let shows = window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false);

    shows.then_some(window)
}

#[cfg(not(windows))]
fn is_in_front<R: Runtime>(window: &Window<R>) -> bool {
    window.is_focused().unwrap_or(false)
}

/// Tauri's `is_focused` is false while the view, a child window, has the keyboard
#[cfg(windows)]
fn is_in_front<R: Runtime>(window: &Window<R>) -> bool {
    use nsh_platform_windows::windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    // SAFETY: a plain query
    let front = unsafe { GetForegroundWindow() };
    window.hwnd().is_ok_and(|hwnd| hwnd.0 == front.0)
}

/// Whether the user is in another app, which a window coming back would take the focus from
#[cfg(windows)]
fn is_user_elsewhere() -> bool {
    use nsh_platform_windows::windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };

    let mut process = 0;
    // SAFETY: plain queries, the second with a local out value
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&raw mut process)) };
    process != std::process::id()
}

#[cfg(target_os = "macos")]
use app_hiding::is_user_elsewhere;

/// A device approval ended. After the last one the window goes back to how the user had it, and the webview's shows what
/// it kept meanwhile if this one is still open.
pub fn request_over<R: Runtime>(app: &AppHandle<R>) {
    on_main(app, |app, window, view| {
        let approvals = app.state::<Approvals>();
        if approvals.is_waiting() {
            return;
        }
        // A user who went to another window of the app, such as the webview's or About, stays there
        #[cfg(target_os = "macos")]
        let in_other_window = app_hiding::has_key_window() && !is_in_front(window);
        #[cfg(target_os = "macos")]
        let interrupted = view.update(|presence| {
            let front = app_hiding::front_app();
            presence.returns_to(front, app_hiding::own_process(), in_other_window)
        });
        let covered = view.update(Presence::uncovers) && !is_user_elsewhere();
        let covered = webview_on_screen(app).filter(|_| covered);
        #[cfg(target_os = "macos")]
        let covered = covered.filter(|webview| !in_other_window || is_in_front(webview));
        let _ = match view.update(Presence::requests_over) {
            Some(Leave::Hide) => window.hide(),
            Some(Leave::Minimize) => window.minimize(),
            None => Ok(()),
        };
        // Before the app hides, which lets macOS choose the next one
        #[cfg(target_os = "macos")]
        if let Some(interrupted) = interrupted {
            app_hiding::give_back(interrupted);
        }
        #[cfg(target_os = "macos")]
        if view.update(Presence::hides_app) {
            let _ = app.hide();
        }
        match covered {
            Some(_) if view.presence().is_open() => approvals.hold_webview(),
            Some(webview) => bring_to_front(&webview),
            None => {}
        }
        // It would bring a hidden app back
        if !view.presence().is_app_hidden() {
            show_held(app, view);
        }
    });
}

fn show_held<R: Runtime>(app: &AppHandle<R>, view: &View) {
    if app.state::<Approvals>().take_held() && view.presence().is_open() {
        let _ = app.emit("native-window-shown", ());
    }
}

/// The whole app hid or came back, by the user or for a device approval
#[cfg(target_os = "macos")]
fn app_hidden<R: Runtime>(app: &AppHandle<R>, hidden: bool) {
    on_main(app, move |app, _, view| {
        view.update(|presence| presence.app_hidden(hidden));
        if !view.presence().is_app_hidden() {
            show_held(app, view);
        }
    });
}

/// The user went to another app
#[cfg(target_os = "macos")]
fn app_left<R: Runtime>(app: &AppHandle<R>) {
    on_main(app, |_, _, view| view.update(Presence::left));
}

/// The user closed the window: the next time it opens, it does without the dialog it had
pub fn closed<R: Runtime>(app: &AppHandle<R>) {
    on_main(app, |_, _, view| {
        view.update(Presence::closed);
        view.send_drawn(host::CLOSED, Value::Null);
    });
}

/// The window was minimized or restored, by the user or for a device approval. On macOS Tauri doesn't tell
/// (`app_hiding::follow_minimizing`).
pub fn resized<R: Runtime>(app: &AppHandle<R>, minimized: bool) {
    on_main(app, move |_, _, view| {
        view.update(|presence| presence.resized(minimized));
    });
}

#[cfg(not(windows))]
fn present<R: Runtime>(window: &Window<R>) {
    #[cfg(target_os = "macos")]
    app_hiding::unhide(window.app_handle());
    bring_to_front(window);
}

/// A window that comes back shows its last frame, which may have the code, until it draws again: it stays out of the
/// screen meanwhile. NSH drops the window's buffers as it hides, so `redraw` always presents a frame of what is mounted.
#[cfg(windows)]
fn present<R: Runtime>(window: &Window<R>) {
    let stale = !window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false);
    if stale {
        cloak(window, true);
        let _ = window.show();
        let _ = window.unminimize();
        // Tao keeps the `Resized` of these for after this call, and NSH draws nothing in a view without a size
        if let Ok(size) = window.inner_size() {
            with_native(|native| native.place(size));
        }
        with_native(Native::redraw);
        cloak(window, false);
    }
    bring_to_front(window);
}

#[cfg(windows)]
fn cloak<R: Runtime>(window: &Window<R>, cloaked: bool) {
    use nsh_platform_windows::windows::Win32::{
        Foundation::HWND,
        Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CLOAK},
    };

    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let value = i32::from(cloaked);
    // SAFETY: a BOOL, which is what the attribute takes, that outlives the call
    let set =
        unsafe { DwmSetWindowAttribute(HWND(hwnd.0), DWMWA_CLOAK, (&raw const value).cast(), 4) };
    if let Err(error) = set {
        tracing::error!(%error, cloaked, "failed to cloak the native window");
    }
}

/// Brings the webview window with what it has open, unless a device approval waits: then once it's over. All on the main
/// thread, where the window of a request comes up too, so one that comes meanwhile still ends in front.
pub fn show_webview<R: Runtime>(app: &AppHandle<R>) {
    on_main(app, |app, _, _| {
        if app.state::<Approvals>().holds_webview() {
            return;
        }
        if let Some(window) = app.get_webview_window("main") {
            bring_to_front(&window.as_ref().window());
        }
    });
}

/// Sends the view a change of the device approvals; a new one brings the window to the front. Not through the app's
/// events: Tauri may leave one for later while another thread emits.
pub fn send_approval<R: Runtime>(app: &AppHandle<R>, event: &str, payload: Value) {
    let view = app.state::<View>();
    let id = payload["approvalId"].as_str().map(str::to_string);
    view.send_drawn(event, payload);
    if let (approvals::REQUESTED, Some(id)) = (event, id) {
        view.ask_to_present(&id);
    }
}

/// Takes the user's answer from the view
pub fn answer_approval<R: Runtime>(app: &AppHandle<R>, answer: &Value) {
    match ApprovalAnswer::deserialize(answer) {
        Ok(answer) => {
            app.state::<Approvals>()
                .resolve(&answer.approval_id, answer.approved);
        }
        Err(error) => tracing::error!(%error, "unexpected answer to a device approval"),
    }
}

fn send_devices<R: Runtime>(app: &AppHandle<R>) {
    let view = app.state::<View>();
    let _reading = view.devices.lock().unwrap_or_else(PoisonError::into_inner);
    let devices = persistence::list_approved_devices()
        .inspect_err(|error| tracing::error!(%error, "failed to read the approved devices"))
        .ok();
    send(&view.channel, host::DEVICES, json!(devices));
}

/// Makes the `change` and sends the view how the app starts now
fn send_autostart<R: Runtime>(app: &AppHandle<R>, change: Option<AutostartChange>) {
    let view = app.state::<View>();
    let _changing = view
        .autostart
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    let autolaunch = app.autolaunch();
    let read = || autolaunch.is_enabled().map_err(|error| error.to_string());
    let switch = |enable| {
        let switched = if enable {
            autolaunch.enable()
        } else {
            autolaunch.disable()
        };
        switched.map_err(|error| error.to_string())
    };
    send(
        &view.channel,
        host::AUTOSTART,
        autostart(change, switch, read),
    );
}

/// What `host::AUTOSTART` says once `change` is made. The system decides: Windows may keep off what the user turned off
/// in the Task Manager, without an error.
fn autostart(
    change: Option<AutostartChange>,
    switch: impl Fn(bool) -> Result<(), String>,
    read: impl Fn() -> Result<bool, String>,
) -> Value {
    let switched = change.map(|change| switch(change.enable));
    if let Some(Err(error)) = &switched {
        tracing::error!(%error, "failed to change whether Conduit starts with the system");
    }
    let enabled = read()
        .inspect_err(|error| tracing::error!(%error, "failed to read whether Conduit starts with the system"))
        .ok();
    let Some(AutostartChange { enable, attempt }) = change else {
        return json!({ "enabled": enabled });
    };
    let failed = enabled != Some(enable) || matches!(switched, Some(Err(_)));

    json!({ "enabled": enabled, "attempt": attempt, "failed": failed })
}

/// Whether the user has the window open: a device approval that shows it doesn't count
pub fn is_visible<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<View>()
        .is_some_and(|view| view.presence().is_open())
}

/// Opens the window on the manager's events. Call it before the manager starts, so it misses none.
pub fn setup(app: &AppHandle, web_url: &str) -> Result<(), Box<dyn Error>> {
    let channel = open(app, |app, call, request| match request {
        Request::Retry => {
            let manager = app.state::<ConnectionManager>().inner().clone();
            tauri::async_runtime::spawn(async move { manager.reconnect_now().await });
        }
        // The webview stores it and shares it with `language-changed`
        Request::SetLanguage => webview_window::send(app, "set-language", call.data().clone()),
        Request::ReadAutostart => {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || send_autostart(&app, None));
        }
        Request::SetAutostart => match AutostartChange::deserialize(call.data()) {
            Ok(change) => {
                let app = app.clone();
                tauri::async_runtime::spawn_blocking(move || send_autostart(&app, Some(change)));
            }
            Err(error) => tracing::error!(%error, "unexpected change of autostart"),
        },
        // The webview has the updater. It shows itself if there's an update, and answers with `update-checked`.
        Request::CheckUpdate => webview_window::send(app, "check-update", call.data().clone()),
        // `main.rs` hides the windows that close
        Request::Close => {
            if let Some(window) = app.get_window(LABEL) {
                let _ = window.close();
            }
        }
        Request::ApprovalAnswer => answer_approval(app, call.data()),
        Request::Presentable => presentable(app, call.data()),
        Request::ListDevices => {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || send_devices(&app));
        }
        Request::RevokeDevice => {
            let Revocation { identity, attempt } = match Revocation::deserialize(call.data()) {
                Ok(revocation) => revocation,
                Err(error) => {
                    tracing::error!(%error, "unexpected device to revoke");
                    return;
                }
            };
            let (app, sender) = (app.clone(), call.sender());
            tauri::async_runtime::spawn(async move {
                let manager = app.state::<ConnectionManager>().inner().clone();
                let revoked = manager
                    .revoke_device(&identity)
                    .await
                    .inspect_err(|error| tracing::error!(%error, "failed to revoke a device"))
                    .is_ok();
                let ended = json!({ "attempt": attempt, "revoked": revoked });
                let _ = sender.send(host::REVOKE_ENDED, ended);
            });
        }
        Request::Drag | Request::TextScale => {}
    })?;
    send(&channel, host::WEB_URL, web_url.into());
    let version = app.package_info().version.to_string();
    send(&channel, host::VERSION, version.into());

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
    let devices_app = app.clone();
    app.listen("approved-devices-changed", move |_| {
        send_devices(&devices_app)
    });
    // Before anyone opens the list, which would have nothing to show at first
    send_devices(app);
    let generating = channel.clone();
    app.listen("access-code-generating", move |_| {
        send(&generating, host::CODE, Value::Null)
    });
    let updates = channel.clone();
    app.listen("update-checked", move |event| {
        match serde_json::from_str(event.payload()) {
            Ok(checked) => send(&updates, host::UPDATE_CHECKED, checked),
            Err(error) => tracing::error!(%error, "unexpected update-checked payload"),
        }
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
    app.manage(View::new(channel.clone()));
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
            Request::Retry
            | Request::Close
            | Request::ApprovalAnswer
            | Request::Presentable
            | Request::ListDevices
            | Request::RevokeDevice
            | Request::SetLanguage
            | Request::ReadAutostart
            | Request::SetAutostart
            | Request::CheckUpdate => {}
        }
        on_request(&app, call, request);
    });

    let native = embed(&window, channel.clone())?;
    native.view.load(root().into());
    NATIVE.set(Some(ManuallyDrop::new(native)));
    #[cfg(target_os = "macos")]
    {
        app_hiding::follow(window.app_handle());
        // SAFETY: the window is alive, and this is the main thread
        let ns_window = unsafe {
            window
                .ns_window()?
                .cast::<nsh_platform_macos::objc2::runtime::AnyObject>()
                .as_ref()
        };
        if let Some(ns_window) = ns_window {
            app_hiding::follow_minimizing(window.app_handle(), ns_window);
        }
    }
    let resized_window = window.clone();
    window.on_window_event(move |event| {
        #[cfg(windows)]
        if let WindowEvent::Resized(size) = event {
            with_native(|native| native.place(*size));
        }
        match event {
            WindowEvent::CloseRequested { .. } => closed(resized_window.app_handle()),
            WindowEvent::Resized(_) => {
                let minimized = resized_window.is_minimized().unwrap_or(false);
                resized(resized_window.app_handle(), minimized);
            }
            _ => {}
        }
        // Another monitor may have less room, or more
        if let WindowEvent::ScaleFactorChanged { .. } = event {
            with_native(|native| native.fit(&resized_window));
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

/// Fits the view in its window. A minimized one has no size, and tells it late: the view keeps the one it had.
#[cfg(windows)]
fn place(
    view: nsh_platform_windows::windows::Win32::Foundation::HWND,
    size: tauri::PhysicalSize<u32>,
) {
    use nsh_platform_windows::windows::Win32::UI::WindowsAndMessaging::MoveWindow;

    let (Ok(width @ 1..), Ok(height @ 1..)) =
        (i32::try_from(size.width), i32::try_from(size.height))
    else {
        return;
    };
    // SAFETY: the view's own window, on its thread
    if let Err(error) = unsafe { MoveWindow(view, 0, 0, width, height, true) } {
        tracing::error!(%error, "failed to resize the native window's view");
    }
}

#[cfg(windows)]
impl Native {
    fn place(&self, size: tauri::PhysicalSize<u32>) {
        place(self.view.hwnd(), size);
    }

    /// Draws the view as it is now, and waits until that is what the screen would show
    fn redraw(&self) {
        use nsh_platform_windows::windows::Win32::Graphics::{
            Dwm::DwmFlush,
            Gdi::{RedrawWindow, RDW_INVALIDATE, RDW_UPDATENOW},
        };

        // SAFETY: the view's own window, on its thread
        unsafe {
            let _ = RedrawWindow(
                Some(self.view.hwnd()),
                None,
                None,
                RDW_INVALIDATE | RDW_UPDATENOW,
            );
            let _ = DwmFlush();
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

    #[test]
    fn autostart_says_what_the_system_has_and_not_what_was_asked() {
        let system = RefCell::new(Ok(false));
        let read = || system.borrow().clone();
        let works = |enable| {
            *system.borrow_mut() = Ok(enable);
            Ok(())
        };
        let refuses = |_| Err("denied".to_string());
        let ignores = |_| Ok(());
        let change = |enable, attempt| Some(AutostartChange { enable, attempt });

        assert_eq!(autostart(None, refuses, read), json!({ "enabled": false }));
        for (change, switch, enabled, failed) in [
            (change(true, 1), &works as &dyn Fn(bool) -> _, true, false),
            (change(false, 2), &refuses, true, true),
            (change(false, 3), &works, false, false),
            (change(true, 4), &ignores, false, true),
        ] {
            let attempt = change.map(|change| change.attempt);
            assert_eq!(
                autostart(change, switch, read),
                json!({ "enabled": enabled, "attempt": attempt, "failed": failed })
            );
        }
        *system.borrow_mut() = Err("denied".to_string());
        assert_eq!(
            autostart(change(true, 5), ignores, read),
            json!({ "enabled": null, "attempt": 5, "failed": true })
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn an_app_the_user_leaves_gives_nobody_the_front() {
        use nsh_platform_macos::{
            objc2_app_kit::NSApplicationDidResignActiveNotification,
            objc2_foundation::NSNotificationCenter,
        };

        let app = tauri::test::mock_app();
        app.manage(View::new(HostChannel::new()));
        WindowBuilder::new(&app, LABEL).build().unwrap();
        app_hiding::follow(app.handle());
        let view = app.state::<View>();
        let interrupt = || view.update(|presence| presence.interrupts(Some(2)));
        let returns_to = || view.update(|presence| presence.returns_to(Some(1), 1, false));

        interrupt();
        assert_eq!(returns_to(), Some(2));
        interrupt();
        // SAFETY: AppKit's own name, and the center takes posts from any thread
        unsafe {
            NSNotificationCenter::defaultCenter()
                .postNotificationName_object(NSApplicationDidResignActiveNotification, None);
        }
        assert_eq!(returns_to(), None);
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

    #[cfg(windows)]
    #[test]
    fn a_minimized_window_leaves_the_view_its_size() {
        use nsh_platform_windows::windows::{
            core::w,
            Win32::{
                Foundation::RECT,
                UI::WindowsAndMessaging::{
                    CreateWindowExW, DestroyWindow, GetClientRect, WINDOW_EX_STYLE, WS_POPUP,
                },
            },
        };

        // SAFETY: a system class with no data of its own, on this thread
        let view = unsafe {
            CreateWindowExW(
                WINDOW_EX_STYLE(0),
                w!("STATIC"),
                w!(""),
                WS_POPUP,
                0,
                0,
                10,
                10,
                None,
                None,
                None,
                None,
            )
        }
        .unwrap();
        let after = |width, height| {
            place(view, tauri::PhysicalSize::new(width, height));
            let mut rect = RECT::default();
            // SAFETY: this thread's window, with a local out value
            unsafe { GetClientRect(view, &raw mut rect) }.unwrap();
            (rect.right, rect.bottom)
        };

        assert_eq!(after(608, 400), (608, 400));
        assert_eq!(after(0, 0), (608, 400));
        assert_eq!(after(760, 500), (760, 500));
        // SAFETY: this thread's window
        let _ = unsafe { DestroyWindow(view) };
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
