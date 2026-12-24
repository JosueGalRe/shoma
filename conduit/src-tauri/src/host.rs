//! What the connection needs from the app it runs in, and how Tauri gives it.

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_notification::NotificationExt;

use crate::webview_window;

pub type Result = std::result::Result<(), Box<dyn std::error::Error + Send + Sync>>;

/// Called from any thread. What one thread sends arrives in its order.
pub trait Host: Send + Sync + 'static {
    /// Tells everyone who listens in the app
    fn emit(&self, event: &str, payload: Value) -> Result;
    /// Shows a notification of the system
    fn notify(&self, title: &str, body: &str);
    /// A device is about to ask for approval, before its notification, which could otherwise come between the window
    /// and the focus
    fn approval_coming(&self);
    /// Only the main window hears of a request, so it's drawn and answered in one place
    fn send_approval(&self, event: &str, payload: Value);
    /// A request is over, however it ended
    fn approval_over(&self);
}

pub struct TauriHost<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> Host for TauriHost<R> {
    fn emit(&self, event: &str, payload: Value) -> Result {
        Ok(self.0.emit(event, payload)?)
    }

    fn notify(&self, title: &str, body: &str) {
        let _ = self
            .0
            .notification()
            .builder()
            .title(title)
            .body(body)
            .show();
    }

    /// The native window waits until it has drawn the request
    fn approval_coming(&self) {
        if webview_window::is_native(&self.0) {
            return;
        }
        if let Some(window) = self.0.get_webview_window("main") {
            webview_window::bring_to_front(&window.as_ref().window());
        }
    }

    fn send_approval(&self, event: &str, payload: Value) {
        #[cfg(native_window)]
        if webview_window::is_native(&self.0) {
            return crate::native::send_approval(&self.0, event, payload);
        }

        webview_window::send(&self.0, event, payload);
    }

    fn approval_over(&self) {
        #[cfg(native_window)]
        crate::native::request_over(&self.0);
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use tokio::sync::mpsc;

    use super::*;

    #[derive(Debug, PartialEq)]
    pub(crate) enum Seen {
        Emitted(String, Value),
        Notified(String, String),
        Coming,
        Approval(String, Value),
        Over,
    }

    /// Without an app: notes what it's asked, in order
    pub(crate) struct Recorder(mpsc::UnboundedSender<Seen>);

    impl Recorder {
        pub(crate) fn new() -> (Self, mpsc::UnboundedReceiver<Seen>) {
            let (sender, seen) = mpsc::unbounded_channel();

            (Self(sender), seen)
        }

        fn note(&self, seen: Seen) {
            let _ = self.0.send(seen);
        }
    }

    impl Host for Recorder {
        fn emit(&self, event: &str, payload: Value) -> Result {
            self.note(Seen::Emitted(event.into(), payload));
            Ok(())
        }

        fn notify(&self, title: &str, body: &str) {
            self.note(Seen::Notified(title.into(), body.into()));
        }

        fn approval_coming(&self) {
            self.note(Seen::Coming);
        }

        fn send_approval(&self, event: &str, payload: Value) {
            self.note(Seen::Approval(event.into(), payload));
        }

        fn approval_over(&self) {
            self.note(Seen::Over);
        }
    }
}
