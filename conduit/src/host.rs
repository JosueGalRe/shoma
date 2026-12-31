//! What the connection needs from the app it runs in.

use serde_json::Value;

use crate::i18n::Language;

pub type Result = std::result::Result<(), Box<dyn std::error::Error + Send + Sync>>;

/// Called from any thread. What one thread sends arrives in its order.
pub trait Host: Send + Sync + 'static {
    /// Tells everyone who listens in the app
    fn emit(&self, event: &str, payload: Value) -> Result;
    /// The language the view last reported, for system notifications.
    fn language(&self) -> Language {
        Language::En
    }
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
