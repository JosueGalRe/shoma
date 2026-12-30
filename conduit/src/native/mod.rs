//! The main window drawn with NSH, in this process and on the same `ConnectionManager` (feature `nsh`). It knows its app
//! only as `app::App`, which `desktop/` is.

pub mod app;
#[cfg(target_os = "macos")]
pub mod app_hiding;
mod approval;
mod art;
mod controls;
mod copy;
mod devices;
mod dialog;
#[cfg(target_os = "macos")]
pub mod double_click;
pub mod host;
mod presence;
mod qr;
mod settings;
mod state;
mod update;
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
        Arc, Mutex, PoisonError,
    },
};

#[cfg(target_os = "macos")]
use nsh_platform_macos::{AppOptions, AppView};
#[cfg(windows)]
use nsh_platform_windows::{AppOptions, AppView};

use nsh_engine::{HostCall, HostChannel, Root};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    approvals,
    persistence::{self, DeviceEntry},
    preferences::Preference,
    tray::Language,
    updates::{self, Status, Updates},
};
use app::{bring_to_front, App, Change, LogicalSize, Window};
use presence::{Leave, Presence};
use view::ConduitWindow;

const CONNECTION_CHANGED: &str = "connection-state-changed";
const CODE_CHANGED: &str = "access-code-changed";
const CODE_GENERATING: &str = "access-code-generating";
const DEVICES_CHANGED: &str = "approved-devices-changed";
/// At the system's usual text size
pub const WINDOW_SIZE: LogicalSize = LogicalSize::new(art::WIDTH as f64, art::HEIGHT as f64);
/// What `host::PRESENT` is for when it isn't for a request: the user minimizes the window, with which time it is
#[cfg(target_os = "macos")]
const MINIMIZE: &str = "minimize";
const REQUESTS: [(&str, Request); 15] = [
    (host::RETRY, Request::Retry),
    (host::CLOSE, Request::Close),
    (host::DRAG, Request::Drag),
    (host::TEXT_SCALE, Request::TextScale),
    (host::SPEAKS, Request::Speaks),
    (host::APPROVAL_ANSWER, Request::ApprovalAnswer),
    (host::PRESENTABLE, Request::Presentable),
    (host::LIST_DEVICES, Request::ListDevices),
    (host::REVOKE_DEVICE, Request::RevokeDevice),
    (host::SET_LANGUAGE, Request::SetLanguage),
    (host::READ_AUTOSTART, Request::ReadAutostart),
    (host::SET_AUTOSTART, Request::SetAutostart),
    (host::CHECK_UPDATE, Request::CheckUpdate),
    (host::INSTALL_UPDATE, Request::InstallUpdate),
    (host::DISMISS_UPDATE, Request::DismissUpdate),
];

/// What the window asks of the app
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Request {
    Retry,
    Close,
    Drag,
    TextScale,
    Speaks,
    ApprovalAnswer,
    Presentable,
    ListDevices,
    RevokeDevice,
    SetLanguage,
    ReadAutostart,
    SetAutostart,
    CheckUpdate,
    InstallUpdate,
    DismissUpdate,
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
    /// Held to change the language, read it and send it, for the same
    language: Mutex<()>,
    #[cfg(feature = "nsh-fixtures")]
    turns: Mutex<Turns>,
}

/// Counts each time the window opens or closes, for the user or for a request, for the fixtures: how it is now doesn't
/// tell what it went through
#[cfg(feature = "nsh-fixtures")]
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct Turns {
    last: u64,
    closed: u64,
}

#[cfg(feature = "nsh-fixtures")]
impl Turns {
    /// Which of them was the last time it closed
    pub fn closed(self) -> u64 {
        self.closed
    }

    pub fn has_opened_since(self) -> bool {
        self.last != self.closed
    }
}

impl View {
    pub fn new(channel: HostChannel) -> Self {
        Self {
            channel,
            presence: Mutex::default(),
            revision: AtomicU64::default(),
            devices: Mutex::default(),
            autostart: Mutex::default(),
            language: Mutex::default(),
            #[cfg(feature = "nsh-fixtures")]
            turns: Mutex::default(),
        }
    }

    #[cfg(feature = "nsh-fixtures")]
    pub fn turns(&self) -> Turns {
        *self.turns.lock().unwrap_or_else(PoisonError::into_inner)
    }

    #[cfg(feature = "nsh-fixtures")]
    fn turned(&self, closes: bool) {
        let mut turns = self.turns.lock().unwrap_or_else(PoisonError::into_inner);
        turns.last += 1;
        if closes {
            turns.closed = turns.last;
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
fn on_main<A: App>(app: &A, act: impl FnOnce(&A, &dyn Window, &View) + Send + 'static) {
    app.on_main(move |app| {
        if let (Some(window), Some(view)) = (app.window(), app.view()) {
            act(app, &*window, view);
        }
    });
}

/// Brings the native window to the front because the user asks for it
pub fn show<A: App>(app: &A) {
    on_main(app, |_, window, view| {
        view.update(Presence::opened);
        #[cfg(feature = "nsh-fixtures")]
        view.turned(false);
        present(window);
    });
}

/// The view has drawn a device approval: the window comes to the front, until `request_over`. Not before, as a window
/// that was just closed still has the code; and not for another request, which the view may not have drawn yet.
pub fn presentable<A: App>(app: &A, drawn: &Value) {
    #[cfg(target_os = "macos")]
    if let Some(time) = drawn[MINIMIZE].as_u64() {
        minimizable(app, time);
        return;
    }
    let drawn = match Drawn::deserialize(drawn) {
        Ok(drawn) => drawn,
        Err(error) => {
            tracing::error!(%error, "unexpected word from the native window");
            return;
        }
    };
    on_main(app, move |app, window, view| {
        if !app.approvals().is_waiting_for(&drawn.approval_id) {
            return;
        }
        // Something changed meanwhile, such as the user closing the window
        if drawn.revision != view.revision.load(Ordering::SeqCst) {
            view.ask_to_present(&drawn.approval_id);
            return;
        }
        #[cfg(target_os = "macos")]
        {
            let front = app_hiding::front_app().filter(|app| *app != app_hiding::own_process());
            view.update(|presence| presence.interrupts(front));
        }
        view.update(Presence::request_shown);
        #[cfg(feature = "nsh-fixtures")]
        view.turned(false);
        present(window);
    });
}

/// A device approval ended. After the last one the window goes back to how the user had it.
pub fn request_over<A: App>(app: &A) {
    on_main(app, |app, window, view| {
        if app.approvals().is_waiting() {
            return;
        }
        // A user who went to another window of the app, such as About, stays there
        #[cfg(target_os = "macos")]
        let in_other_window = app_hiding::has_key_window() && !window.is_focused();
        #[cfg(target_os = "macos")]
        let interrupted = view.update(|presence| {
            let front = app_hiding::front_app();
            presence.returns_to(front, app_hiding::own_process(), in_other_window)
        });
        match view.update(Presence::requests_over) {
            Some(Leave::Hide) => {
                window.hide();
                #[cfg(feature = "nsh-fixtures")]
                view.turned(true);
            }
            Some(Leave::Minimize) => window.minimize(),
            None => {}
        }
        // Before the app hides, which lets macOS choose the next one
        #[cfg(target_os = "macos")]
        if let Some(interrupted) = interrupted {
            app_hiding::give_back(interrupted);
        }
        #[cfg(target_os = "macos")]
        if view.update(Presence::hides_app) {
            app_hiding::hide();
        }
    });
}

/// The user minimizes the window, which has the keyboard. The Dock may show the window as it was when it went, so the
/// view first takes the code off the screen, and says so in `minimizable`. One that only a request shows closes instead:
/// AppKit can't take it out of the Dock after the request without showing it again.
#[cfg(target_os = "macos")]
pub fn minimize<A: App>(app: &A) {
    on_main(app, |_, window, view| {
        if !view.presence().is_open() {
            window.close();
            return;
        }
        let time = view.revision.fetch_add(1, Ordering::SeqCst) + 1;
        if view.update(|presence| presence.minimizes(time)) {
            send(&view.channel, host::PRESENT, json!({ MINIMIZE: time }));
        }
    });
}

/// The code is off the screen: the window goes, if it still has to
#[cfg(target_os = "macos")]
fn minimizable<A: App>(app: &A, time: u64) {
    on_main(app, move |_, window, view| {
        let is_focused = window.is_focused();
        if view.update(|presence| presence.minimizes_now(time, is_focused)) {
            window.minimize();
        }
    });
}

/// The whole app hid or came back, by the user or for a device approval
#[cfg(target_os = "macos")]
fn app_hidden<A: App>(app: &A, hidden: bool) {
    on_main(app, move |_, _, view| {
        view.update(|presence| presence.app_hidden(hidden));
    });
}

/// The user went to another app
#[cfg(target_os = "macos")]
fn app_left<A: App>(app: &A) {
    on_main(app, |_, _, view| view.update(Presence::left));
}

/// Something happened to the window. On the main thread.
pub fn changed<A: App>(app: &A, change: Change) {
    match change {
        Change::Closing => closed(app),
        Change::Resized(size) => {
            #[cfg(windows)]
            with_native(|native| native.place(size));
            #[cfg(not(windows))]
            let _ = size;
            let minimized = app.window().is_some_and(|window| window.is_minimized());
            resized(app, minimized);
        }
        Change::Rescaled => {
            if let Some(window) = app.window() {
                with_native(|native| native.fit(&*window));
            }
        }
    }
}

/// The user closed the window: the next time it opens, it does without the dialog it had
pub fn closed<A: App>(app: &A) {
    on_main(app, |_, _, view| {
        view.update(Presence::closed);
        #[cfg(feature = "nsh-fixtures")]
        view.turned(true);
        view.send_drawn(host::CLOSED, Value::Null);
    });
}

/// The window was minimized or restored, by the user or for a device approval. On macOS Tao doesn't tell
/// (`app_hiding::follow_minimizing`).
pub fn resized<A: App>(app: &A, minimized: bool) {
    on_main(app, move |_, _, view| {
        view.update(|presence| presence.resized(minimized));
    });
}

#[cfg(not(windows))]
fn present(window: &dyn Window) {
    #[cfg(target_os = "macos")]
    app_hiding::unhide();
    bring_to_front(window);
}

/// A window that comes back shows its last frame, which may have the code, until it draws again: it stays out of the
/// screen meanwhile. NSH drops the window's buffers as it hides, so `redraw` always presents a frame of what is mounted.
#[cfg(windows)]
fn present(window: &dyn Window) {
    let stale = !window.is_visible() || window.is_minimized();
    if stale {
        cloak(window, true);
        window.show();
        window.unminimize();
        // Tao keeps the `Resized` of these for after this call, and NSH draws nothing in a view without a size
        if let Some(size) = window.inner_size() {
            with_native(|native| native.place(size));
        }
        with_native(Native::redraw);
        cloak(window, false);
    }
    bring_to_front(window);
}

#[cfg(windows)]
fn cloak(window: &dyn Window, cloaked: bool) {
    use nsh_platform_windows::windows::Win32::{
        Foundation::HWND,
        Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CLOAK},
    };

    let Some(hwnd) = window.handle() else {
        return;
    };
    let value = i32::from(cloaked);
    // SAFETY: a BOOL, which is what the attribute takes, that outlives the call
    let set = unsafe {
        DwmSetWindowAttribute(
            HWND(hwnd.as_ptr()),
            DWMWA_CLOAK,
            (&raw const value).cast(),
            4,
        )
    };
    if let Err(error) = set {
        tracing::error!(%error, cloaked, "failed to cloak the native window");
    }
}

/// Sends the view a change of the device approvals; a new one brings the window to the front.
pub fn send_approval<A: App>(app: &A, event: &str, payload: Value) {
    let Some(view) = app.view() else {
        return;
    };
    let id = payload["approvalId"].as_str().map(str::to_string);
    #[cfg(target_os = "macos")]
    if event == approvals::REQUESTED {
        view.update(Presence::stays);
    }
    view.send_drawn(event, payload);
    if let (approvals::REQUESTED, Some(id)) = (event, id) {
        view.ask_to_present(&id);
    }
}

/// The view tells which language it speaks, so the rest of the app speaks the same
pub fn speaks<A: App>(app: &A, tag: &Value) {
    if let Some(tag) = tag.as_str() {
        app.speaks(Language::from_tag(tag));
    }
}

/// Takes the user's answer from the view
pub fn answer_approval<A: App>(app: &A, answer: &Value) {
    match ApprovalAnswer::deserialize(answer) {
        Ok(answer) => {
            app.approvals()
                .resolve(&answer.approval_id, answer.approved);
        }
        Err(error) => tracing::error!(%error, "unexpected answer to a device approval"),
    }
}

/// Shows how the update goes. The view keeps it for when the user has the window open.
pub fn send_update<A: App>(app: &A, status: Option<&Status>) {
    if let Some(view) = app.view() {
        send(&view.channel, host::UPDATE, json!(status));
    }
}

/// Looks for an update, which is offered unless the user dismissed it
pub async fn check_updates<A: App>(app: &A) {
    if let Some(updates) = app.updates() {
        updates.check().await;
    }
}

/// Takes the `chosen` language, if there's one, and sends the view the one that counts, stored or not. Without any the
/// view speaks the system's.
pub fn send_language<A: App>(app: &A, chosen: Option<&str>) {
    let Some(view) = app.view() else {
        return;
    };
    let _changing = view.language.lock().unwrap_or_else(PoisonError::into_inner);
    let preferences = app.preferences();
    let stored = chosen.map(|language| preferences.choose(Preference::Language, language));
    if let Some(Err(error)) = stored {
        tracing::error!(%error, "failed to store the language");
    }
    if let Some(language) = preferences.read().language {
        send(&view.channel, host::LANGUAGE, language.value.into());
    }
}

/// What the view asks of the updates
fn answer_update<S: updates::System>(
    runtime: &tokio::runtime::Handle,
    updates: &Arc<Updates<S>>,
    call: &HostCall,
    request: Request,
) {
    let (updates, data) = (updates.clone(), call.data().clone());
    let version = || data.as_str().unwrap_or_default().to_string();
    match request {
        Request::CheckUpdate => {
            let sender = call.sender();
            runtime.spawn(async move {
                let checked = updates::checked(&updates, &data).await;
                let _ = sender.send(host::UPDATE_CHECKED, checked);
            });
        }
        Request::InstallUpdate => {
            let version = version();
            runtime.spawn(async move { updates.install(&version).await });
        }
        Request::DismissUpdate => updates.dismiss(&version()),
        _ => {}
    }
}

fn send_devices<A: App>(app: &A) {
    let Some(view) = app.view() else {
        return;
    };
    read_and_send(view, persistence::list_approved_devices, |list| {
        send(&view.channel, host::DEVICES, list);
    });
}

/// Nobody else reads the devices from before `read` until `send` ends
fn read_and_send(
    view: &View,
    read: impl FnOnce() -> persistence::Result<Vec<DeviceEntry>>,
    send: impl FnOnce(Value),
) {
    let _reading = view.devices.lock().unwrap_or_else(PoisonError::into_inner);
    let devices = read()
        .inspect_err(|error| tracing::error!(%error, "failed to read the approved devices"))
        .ok();
    send(json!(devices));
}

/// Makes the `change` and sends the view how the app starts now
fn send_autostart<A: App>(app: &A, change: Option<AutostartChange>) {
    let Some(view) = app.view() else {
        return;
    };
    let _changing = view
        .autostart
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    let switch = |enable| app.start_with_system(enable);
    let read = || app.starts_with_system();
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

/// Puts the view in the app's window, on the connection's state, which `emitted` follows. Call it before the manager
/// starts, so it misses nothing.
pub fn setup<A: App>(app: &A, web_url: &str, version: &str) -> Result<(), Box<dyn Error>> {
    let system = updates::App::new(app.clone()).map_err(|error| -> Box<dyn Error> { error })?;
    let updates = Arc::new(Updates::new(system));
    app.keep_updates(updates.clone());
    let channel = open(app, move |app, call, request| match request {
        Request::Retry => {
            if let Some(manager) = app.manager().cloned() {
                app.runtime()
                    .spawn(async move { manager.reconnect_now().await });
            }
        }
        Request::SetLanguage => send_language(app, call.data().as_str()),
        Request::ReadAutostart => {
            let handle = app.clone();
            app.runtime()
                .spawn_blocking(move || send_autostart(&handle, None));
        }
        Request::SetAutostart => match AutostartChange::deserialize(call.data()) {
            Ok(change) => {
                let handle = app.clone();
                app.runtime()
                    .spawn_blocking(move || send_autostart(&handle, Some(change)));
            }
            Err(error) => tracing::error!(%error, "unexpected change of autostart"),
        },
        Request::CheckUpdate | Request::InstallUpdate | Request::DismissUpdate => {
            answer_update(&app.runtime(), &updates, call, request);
        }
        // The app only hides the windows that close
        Request::Close => on_main(app, |_, window, _| window.close()),
        Request::ApprovalAnswer => answer_approval(app, call.data()),
        Request::Presentable => presentable(app, call.data()),
        Request::ListDevices => {
            let handle = app.clone();
            app.runtime().spawn_blocking(move || send_devices(&handle));
        }
        Request::RevokeDevice => {
            let Revocation { identity, attempt } = match Revocation::deserialize(call.data()) {
                Ok(revocation) => revocation,
                Err(error) => {
                    tracing::error!(%error, "unexpected device to revoke");
                    return;
                }
            };
            let Some(manager) = app.manager().cloned() else {
                return;
            };
            let sender = call.sender();
            app.runtime().spawn(async move {
                let revoked = manager
                    .revoke_device(&identity)
                    .await
                    .inspect_err(|error| tracing::error!(%error, "failed to revoke a device"))
                    .is_ok();
                let ended = json!({ "attempt": attempt, "revoked": revoked });
                let _ = sender.send(host::REVOKE_ENDED, ended);
            });
        }
        Request::Drag | Request::TextScale | Request::Speaks => {}
    })?;
    send(&channel, host::WEB_URL, web_url.into());
    send(&channel, host::VERSION, version.into());
    send_language(app, None);
    // Before anyone opens the list, which would have nothing to show at first
    send_devices(app);

    Ok(())
}

/// Passes one of the connection's events on to the view
pub fn emitted<A: App>(app: &A, event: &str, payload: &Value) {
    let Some(View { channel, .. }) = app.view() else {
        return;
    };
    match event {
        CONNECTION_CHANGED => match ConnectionChanged::deserialize(payload) {
            Ok(changed) => send(channel, host::CONNECTION, changed.state),
            Err(error) => tracing::error!(%error, event, "unexpected payload"),
        },
        CODE_CHANGED => match CodeChanged::deserialize(payload) {
            Ok(changed) => send(channel, host::CODE, changed.code.into()),
            Err(error) => tracing::error!(%error, event, "unexpected payload"),
        },
        CODE_GENERATING => send(channel, host::CODE, Value::Null),
        DEVICES_CHANGED => send_devices(app),
        _ => {}
    }
}

fn send(channel: &HostChannel, name: &str, data: Value) {
    if let Err(error) = channel.send(name, data) {
        tracing::error!(%error, name, "failed to update the native window");
    }
}

/// Puts the view in the app's window, which is still hidden. Main thread only.
fn open<A: App>(
    app: &A,
    on_request: impl Fn(&A, &HostCall, Request) + Clone + Send + Sync + 'static,
) -> Result<HostChannel, Box<dyn Error>> {
    let channel = answer(app, on_request)?;
    put_view(app)?;

    Ok(channel)
}

/// Hears the view from before there's one: what's the window's here, and the rest in `on_request`
fn answer<A: App>(
    app: &A,
    on_request: impl Fn(&A, &HostCall, Request) + Clone + Send + Sync + 'static,
) -> Result<HostChannel, Box<dyn Error>> {
    let view = app.view().ok_or("the native window has no view")?;
    let channel = view.channel.clone();
    let handle = app.clone();
    handle_requests(&channel, move |call, request| {
        match request {
            Request::Drag => on_main(&handle, |_, window, _| window.drag()),
            Request::TextScale => {
                let text_scale = call.data().as_f64().unwrap_or(1.0);
                on_main(&handle, move |_, window, _| {
                    set_text_scale(window, text_scale)
                });
            }
            Request::Speaks => speaks(&handle, call.data()),
            Request::Retry
            | Request::Close
            | Request::ApprovalAnswer
            | Request::Presentable
            | Request::ListDevices
            | Request::RevokeDevice
            | Request::SetLanguage
            | Request::ReadAutostart
            | Request::SetAutostart
            | Request::CheckUpdate
            | Request::InstallUpdate
            | Request::DismissUpdate => {}
        }
        on_request(&handle, call, request);
    });

    Ok(channel)
}

/// The view itself, on NSH. Main thread only.
pub(crate) fn put_view<A: App>(app: &A) -> Result<(), Box<dyn Error>> {
    let window = app.window().ok_or("the native window has no window")?;
    let view = app.view().ok_or("the native window has no view")?;
    let options = AppOptions {
        host: view.channel.clone(),
        // Or it paints a background behind the rounded corners
        #[cfg(target_os = "macos")]
        transparent: true,
        #[cfg(target_os = "macos")]
        components: {
            let app = app.clone();
            double_click::components(move || minimize(&app))
        },
        ..AppOptions::default()
    };
    let native = embed(&*window, options)?;
    native.view.load(root().into());
    NATIVE.set(Some(ManuallyDrop::new(native)));
    #[cfg(target_os = "macos")]
    {
        app_hiding::follow(app);
        if let Some(ns_window) = content_view(&*window)?.window() {
            app_hiding::follow_minimizing(app, &ns_window);
        }
    }

    Ok(())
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
    stop_answering(&native.view.host());
    native.view.stop();
    native.detach();
}

/// The handlers hold the app, and the app the channel they're in: neither would go
pub fn stop_answering(channel: &HostChannel) {
    for (name, _) in REQUESTS {
        channel.remove_handler(name);
    }
}

fn with_native(act: impl FnOnce(&Native)) {
    NATIVE.with_borrow(|native| {
        if let Some(native) = native {
            act(native);
        }
    });
}

fn set_text_scale(window: &dyn Window, text_scale: f64) {
    let changed = NATIVE.with_borrow_mut(|native| {
        native.as_mut().is_some_and(|native| {
            std::mem::replace(&mut native.text_scale, text_scale) != text_scale
        })
    });
    if changed {
        with_native(|native| native.fit(window));
        window.center();
    }
}

/// How much larger than its design the window is drawn: the system's text size, as far as a screen of `room` holds it
fn window_scale(text_scale: f64, room: Option<LogicalSize>) -> f64 {
    let fits = room.map_or(f64::INFINITY, |room| {
        (room.width / f64::from(art::WIDTH)).min(room.height / f64::from(art::HEIGHT))
    });

    text_scale.min(fits).max(1.0)
}

impl Native {
    /// The whole window follows the text size, not only its text, so everything keeps its place
    fn fit(&self, window: &dyn Window) {
        let scale = window_scale(self.text_scale, window.room());
        #[allow(clippy::cast_possible_truncation)]
        self.view.set_ui_scale(scale as f32);
        window.resize(LogicalSize::new(
            f64::from(art::WIDTH) * scale,
            f64::from(art::HEIGHT) * scale,
        ));
    }
}

#[cfg(target_os = "macos")]
fn content_view(
    window: &dyn Window,
) -> Result<&nsh_platform_macos::objc2_app_kit::NSView, Box<dyn Error>> {
    let view = window
        .handle()
        .ok_or("the native window has no content view")?;

    // SAFETY: the content view of a window that is alive, used on the main thread
    Ok(unsafe { view.cast().as_ref() })
}

#[cfg(target_os = "macos")]
fn embed(window: &dyn Window, options: AppOptions) -> Result<Native, Box<dyn Error>> {
    use nsh_platform_macos::objc2::MainThreadMarker;

    let mtm = MainThreadMarker::new().ok_or("the native window opens on the main thread")?;
    let view = AppView::new(mtm, options);
    let native = view.view();
    let parent = content_view(window)?;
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
fn embed(window: &dyn Window, options: AppOptions) -> Result<Native, Box<dyn Error>> {
    use nsh_platform_windows::windows::Win32::Foundation::HWND;

    let hwnd = HWND(window.handle().ok_or("the native window is gone")?.as_ptr());
    let ole = Ole::start()?;
    let view = AppView::new(Some(hwnd), options)?;
    let native = Native {
        view,
        text_scale: 1.0,
        ole,
    };
    if let Some(size) = window.inner_size() {
        native.place(size);
    }
    forward_focus(hwnd, native.view.hwnd())?;

    Ok(native)
}

/// Passes the keyboard on to `child` whenever Windows gives it to `host`, and only then, so it takes it from no other
/// window. The `Focused` of Tao isn't enough: it can miss the first activation, which leaves the keyboard in `host`.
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
    // SAFETY: the arguments as they came. Tao's window goes first, so it still tracks its focus
    let result = unsafe { DefSubclassProc(host, message, wparam, lparam) };
    if message == WM_SETFOCUS {
        // SAFETY: `child` is a window of this thread (`forward_focus`)
        let _ = unsafe { SetFocus(Some(HWND(child as *mut _))) };
    }

    result
}

/// Fits the view in its window. A minimized one has no size, and tells it late: the view keeps the one it had.
#[cfg(windows)]
fn place(view: nsh_platform_windows::windows::Win32::Foundation::HWND, size: app::PhysicalSize) {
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
    fn place(&self, size: app::PhysicalSize) {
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

        use crate::{desktop::testing, preferences::PreferencesFile};

        let runtime = tokio::runtime::Runtime::new().unwrap();
        let preferences = PreferencesFile::new(None);
        let (app, _) = testing::app(runtime.handle(), HostChannel::new(), preferences);
        app_hiding::follow(&app);
        let view = app.view().unwrap();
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
            place(view, app::PhysicalSize::new(width, height));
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
