//! The device approvals waiting for the user, each gone with whoever asked for it.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::{oneshot, Notify};

use crate::webview_window;

pub const REQUESTED: &str = "device-approval-requested";
pub const EXPIRED: &str = "device-approval-expired";
const TIMEOUT: Duration = Duration::from_secs(60);

/// Asks the user in the main window, the native one or the webview's, and waits for the answer. `notify` announces it
/// outside the window.
pub async fn request<R: Runtime>(
    app: &AppHandle<R>,
    device: &str,
    browser: &str,
    notify: impl FnOnce(),
) -> bool {
    let requested = |id: &str| {
        let request = json!({ "approvalId": id, "device": device, "browser": browser });
        // Before the notification, which could otherwise come between the window and the focus
        if !webview_window::is_native(app) {
            if let Some(window) = app.get_webview_window("main") {
                webview_window::bring_to_front(&window.as_ref().window());
            }
        }
        notify();
        tell(app, REQUESTED, request);
    };
    let approvals = app.state::<Approvals>();
    let _leaves_the_window = LeavesTheWindow(app);

    approvals
        .ask(TIMEOUT, requested, |id| tell(app, EXPIRED, json!(id)))
        .await
}

/// Once a request is over, however it ends, the native window goes back to how it was
struct LeavesTheWindow<'a, R: Runtime>(&'a AppHandle<R>);

impl<R: Runtime> Drop for LeavesTheWindow<'_, R> {
    fn drop(&mut self) {
        #[cfg(native_window)]
        crate::native::request_over(self.0);
        #[cfg(not(native_window))]
        let _ = self.0;
    }
}

/// Only the main window hears of a request, so it's drawn and answered in one place
fn tell<R: Runtime>(app: &AppHandle<R>, event: &str, payload: Value) {
    #[cfg(native_window)]
    if webview_window::is_native(app) {
        return crate::native::send_approval(app, event, payload);
    }

    webview_window::send(app, event, payload);
}

#[derive(Clone, Default)]
pub struct Approvals(Arc<Shared>);

#[derive(Default)]
struct Shared {
    state: Mutex<State>,
    /// Tells `close` that a pairing ended
    ended: Notify,
}

#[derive(Default)]
struct State {
    waiting: HashMap<String, oneshot::Sender<bool>>,
    pairings: usize,
    closed: bool,
}

/// A phone that isn't approved yet, from before it asks until its approval is stored and its answer on its way
pub struct Pairing(Approvals);

impl Drop for Pairing {
    fn drop(&mut self) {
        self.0.state().pairings -= 1;
        self.0 .0.ended.notify_waiters();
    }
}

/// While it lives nobody can ask
pub struct Closed(Approvals);

impl Drop for Closed {
    fn drop(&mut self) {
        self.0.state().closed = false;
        self.0 .0.ended.notify_waiters();
    }
}

impl Approvals {
    /// `None` while they are closed
    pub fn pair(&self) -> Option<Pairing> {
        let mut state = self.state();
        if state.closed {
            return None;
        }
        state.pairings += 1;

        Some(Pairing(self.clone()))
    }

    /// Waits for the pairings under way, and for the ones that start meanwhile, and lets no more in
    pub async fn close(&self) -> Closed {
        loop {
            // Before looking, so one that ends meanwhile isn't missed
            let ended = self.0.ended.notified();
            {
                let mut state = self.state();
                if state.pairings == 0 && !state.closed {
                    state.closed = true;
                    return Closed(self.clone());
                }
            }
            ended.await;
        }
    }

    /// Waits for the answer to a new request. `requested` gets its id; `expired` too, when it ends without an answer:
    /// at the `timeout`, or as soon as this future is dropped, which is how a connection that closes cancels it.
    /// While they are closed it's a rejection the user never hears of.
    pub async fn ask(
        &self,
        timeout: Duration,
        requested: impl FnOnce(&str),
        expired: impl FnOnce(&str),
    ) -> bool {
        let Some(_pairing) = self.pair() else {
            return false;
        };
        let id = uuid::Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();
        self.state().waiting.insert(id.clone(), tx);
        let request = Request {
            approvals: self,
            id,
            expired: Some(expired),
        };
        requested(&request.id);

        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(approved)) => approved,
            Ok(Err(_)) => false,
            Err(_) => {
                tracing::warn!("device approval expired without an answer");
                false
            }
        }
    }

    /// Answers the request `id`; `false` when it's no longer waiting
    pub fn resolve(&self, id: &str, approved: bool) -> bool {
        let sender = self.state().waiting.remove(id);
        let resolved = sender.is_some_and(|sender| sender.send(approved).is_ok());
        if resolved {
            tracing::info!(approval_id = id, approved, "device approval resolved");
        } else {
            tracing::warn!(approval_id = id, "no pending approval found for resolution");
        }

        resolved
    }

    pub fn is_waiting(&self) -> bool {
        !self.state().waiting.is_empty()
    }

    #[cfg(native_window)]
    pub fn is_waiting_for(&self, id: &str) -> bool {
        self.state().waiting.contains_key(id)
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.0.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

struct Request<'a, F: FnOnce(&str)> {
    approvals: &'a Approvals,
    id: String,
    expired: Option<F>,
}

impl<F: FnOnce(&str)> Drop for Request<'_, F> {
    fn drop(&mut self) {
        let unanswered = self.approvals.state().waiting.remove(&self.id).is_some();
        if let (true, Some(expired)) = (unanswered, self.expired.take()) {
            expired(&self.id);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{future::Future, pin::Pin, sync::Arc};

    use futures::{SinkExt, StreamExt};
    use serde_json::{json, Value};
    use tokio::{
        net::TcpListener,
        sync::{mpsc, watch},
    };
    use tokio_tungstenite::{accept_async, tungstenite::Message};

    use super::*;
    use crate::rift::hub::{PeerHandler, RiftHubClient, Wait};

    #[derive(Debug, PartialEq)]
    enum Seen {
        Requested(String, String),
        Expired(String),
        Answered(String, bool),
    }

    /// Asks for approval as a phone's session does: in the hub's reader
    struct Phone {
        name: String,
        approvals: Arc<Approvals>,
        seen: mpsc::UnboundedSender<Seen>,
    }

    impl PeerHandler for Phone {
        fn handle_message(
            &self,
            _: Value,
            _: watch::Receiver<Wait>,
        ) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
            Box::pin(async move {
                let approved = self
                    .approvals
                    .ask(
                        Duration::from_secs(60),
                        |id| {
                            let _ = self
                                .seen
                                .send(Seen::Requested(self.name.clone(), id.into()));
                        },
                        |id| {
                            let _ = self.seen.send(Seen::Expired(id.into()));
                        },
                    )
                    .await;
                let _ = self.seen.send(Seen::Answered(self.name.clone(), approved));
            })
        }
    }

    /// A relay on which the phones of `names` ask to connect, one per connection
    async fn relay(names: &'static [&'static str]) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}/conduit", listener.local_addr().unwrap());
        tokio::spawn(async move {
            for name in names {
                let (stream, _) = listener.accept().await.unwrap();
                let mut socket = accept_async(stream).await.unwrap();
                for frame in [json!([1, name]), json!([2, name, "secret"])] {
                    socket
                        .send(Message::Text(frame.to_string().into()))
                        .await
                        .unwrap();
                }
                tokio::spawn(async move { while socket.next().await.is_some() {} });
            }
        });
        url
    }

    async fn next(seen: &mut mpsc::UnboundedReceiver<Seen>) -> Seen {
        tokio::time::timeout(Duration::from_secs(5), seen.recv())
            .await
            .expect("nothing happened")
            .unwrap()
    }

    #[tokio::test]
    async fn a_closed_connections_request_goes_and_the_next_one_gets_its_own_answer() {
        let approvals = Arc::new(Approvals::default());
        let (seen_tx, mut seen) = mpsc::unbounded_channel();
        let url = relay(&["a", "b"]).await;
        let connect = || {
            let (approvals, seen) = (approvals.clone(), seen_tx.clone());
            RiftHubClient::connect(
                url.clone(),
                "jwt",
                "key",
                Arc::new(move |name: &str| {
                    Arc::new(Phone {
                        name: name.into(),
                        approvals: approvals.clone(),
                        seen: seen.clone(),
                    }) as Arc<dyn PeerHandler>
                }),
                None,
            )
        };

        let hub = connect().await.unwrap();
        let Seen::Requested(_, a) = next(&mut seen).await else {
            panic!("a didn't ask");
        };
        hub.close().await;
        assert_eq!(next(&mut seen).await, Seen::Expired(a.clone()));
        assert!(!approvals.is_waiting());

        let _hub = connect().await.unwrap();
        let Seen::Requested(name, b) = next(&mut seen).await else {
            panic!("b didn't ask");
        };
        assert_eq!(name, "b");
        assert!(!approvals.resolve(&a, true), "a's answer still counted");
        assert!(seen.try_recv().is_err(), "a's answer reached b");
        assert!(approvals.resolve(&b, true));
        assert_eq!(next(&mut seen).await, Seen::Answered("b".into(), true));
        assert!(seen.try_recv().is_err(), "an answered request expired");
    }

    #[tokio::test(start_paused = true)]
    async fn a_request_nobody_answers_expires_as_rejected() {
        let approvals = Approvals::default();
        let expired = std::cell::Cell::new(0);

        let approved = approvals
            .ask(
                Duration::from_secs(60),
                |_| {},
                |_| expired.set(expired.get() + 1),
            )
            .await;

        assert!(!approved);
        assert_eq!(expired.get(), 1);
        assert!(!approvals.is_waiting());
    }

    #[tokio::test(start_paused = true)]
    async fn closing_waits_for_every_pairing_however_it_ends() {
        let approvals = Approvals::default();
        let minute = Duration::from_secs(60);
        let id = std::cell::RefCell::new(String::new());
        let requested = |new: &str| *id.borrow_mut() = new.into();

        for approved in [true, false] {
            let pairing = approvals.pair().unwrap();
            let mut ask = Box::pin(approvals.ask(minute, requested, |_| {}));
            let mut closing = Box::pin(approvals.close());
            assert!(futures::poll!(&mut ask).is_pending());
            assert!(futures::poll!(&mut closing).is_pending());
            // One that comes meanwhile is still asked
            let other = approvals.pair().expect("closed before its time");
            assert!(approvals.resolve(&id.borrow(), approved));
            assert_eq!(ask.await, approved);
            drop(other);
            assert!(!approvals.is_waiting());
            // The answer isn't the end: its approval is still to be stored
            assert!(futures::poll!(&mut closing).is_pending());
            drop(pairing);
            drop(closing.await);
        }

        let expires = approvals.ask(minute, requested, |_| {});
        let (approved, closed) = tokio::join!(expires, approvals.close());
        assert!(!approved);
        drop(closed);

        // A connection that drops
        let mut ask = Box::pin(approvals.ask(minute, requested, |_| {}));
        assert!(futures::poll!(&mut ask).is_pending());
        let mut closing = Box::pin(approvals.close());
        assert!(futures::poll!(&mut closing).is_pending());
        drop(ask);
        assert!(futures::poll!(&mut closing).is_ready());
    }

    #[tokio::test]
    async fn nobody_asks_while_they_are_closed_and_they_open_again() {
        let approvals = Approvals::default();
        let minute = Duration::from_secs(60);
        let closed = approvals.close().await;
        assert!(approvals.pair().is_none());
        let refused = approvals.ask(minute, |_| panic!("the user heard of it"), |_| {});
        assert!(!refused.await);
        let mut second = Box::pin(approvals.close());
        assert!(futures::poll!(&mut second).is_pending());

        drop(closed);
        drop(second.await);
        let answers = |id: &str| assert!(approvals.resolve(id, true));
        assert!(approvals.ask(minute, answers, |_| {}).await);
    }
}
