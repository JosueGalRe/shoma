//! The webview window: what the app asks of it, and how it comes to the front.

use std::{collections::HashSet, sync::Mutex};

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Runtime, Window};

/// How the app started
#[derive(Clone, Copy, Default)]
pub struct Startup {
    pub autostart: bool,
    /// The main window is the native one, and the webview's only shows for its overlays
    pub native: bool,
}

pub fn is_native<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<Startup>()
        .is_some_and(|startup| startup.native)
}

pub fn bring_to_front<R: Runtime>(window: &Window<R>) {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

/// Events for the webview window, kept until it listens for them: it loads after the app starts
#[derive(Default)]
pub struct Requests(Mutex<Queue>);

#[derive(Default)]
struct Queue {
    listening: HashSet<String>,
    waiting: Vec<(String, Value)>,
}

impl Queue {
    fn send(&mut self, event: &str, payload: Value, emit: impl Fn(&str, Value)) {
        if self.listening.contains(event) {
            emit(event, payload);
        } else {
            self.waiting.push((event.to_string(), payload));
        }
    }

    fn listen(&mut self, events: Vec<String>, emit: impl Fn(&str, Value)) {
        self.listening.extend(events);
        for (event, payload) in std::mem::take(&mut self.waiting) {
            self.send(&event, payload, &emit);
        }
    }
}

pub fn send<R: Runtime>(app: &AppHandle<R>, event: &str, payload: Value) {
    with_queue(app, |queue, emit| queue.send(event, payload, emit));
}

/// The window has its listeners for `events`: it gets the ones that waited, in order
pub fn listening<R: Runtime>(app: &AppHandle<R>, events: Vec<String>) {
    with_queue(app, |queue, emit| queue.listen(events, emit));
}

fn with_queue<R: Runtime>(app: &AppHandle<R>, act: impl FnOnce(&mut Queue, &dyn Fn(&str, Value))) {
    let requests = app.state::<Requests>();
    let mut queue = requests
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    act(&mut queue, &|event, payload| {
        if let Err(error) = app.emit(event, payload) {
            tracing::error!(%error, event, "failed to reach the webview window");
        }
    });
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use serde_json::json;

    use super::*;

    #[test]
    fn requests_wait_for_their_listener_and_arrive_once_in_order() {
        let sent = RefCell::new(Vec::new());
        let emit =
            |event: &str, payload: Value| sent.borrow_mut().push((event.to_string(), payload));
        let mut queue = Queue::default();

        queue.send("open-settings", Value::Null, emit);
        queue.send("requested", json!(1), emit);
        queue.send("closed", json!(1), emit);
        assert!(sent.borrow().is_empty());

        queue.listen(vec!["requested".into(), "closed".into()], emit);
        assert_eq!(
            sent.take(),
            [
                ("requested".to_string(), json!(1)),
                ("closed".to_string(), json!(1))
            ]
        );

        queue.listen(vec!["open-settings".into()], emit);
        queue.send("requested", json!(2), emit);
        assert_eq!(
            sent.take(),
            [
                ("open-settings".to_string(), Value::Null),
                ("requested".to_string(), json!(2))
            ]
        );
    }
}
