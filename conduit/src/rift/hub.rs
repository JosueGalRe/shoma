use std::{
    collections::{HashMap, VecDeque},
    future::Future,
    pin::Pin,
    sync::Arc,
};

use crate::protocol::{RiftErrorPayload, RiftFrame, RiftOpcode};
use futures::{FutureExt, SinkExt, Stream, StreamExt};
use serde_json::Value;
use thiserror::Error;
use tokio::sync::{mpsc, watch, Mutex};
use tokio_tungstenite::{connect_async, tungstenite::Message};
use url::Url;

pub const DEFAULT_HUB_WS_URL: &str = "ws://localhost:51001/conduit";
const HUB_WS_URL_ENV: &str = "LEYLINE_HUB_WS_URL";
/// How many frames may wait behind a message. With this many the socket isn't read, so a close could go unseen: the
/// message may not wait for the user any longer.
const MAX_WAITING_FRAMES: usize = 256;

pub fn default_hub_ws_url() -> String {
    hub_ws_url_or_default(std::env::var(HUB_WS_URL_ENV).ok())
}

fn hub_ws_url_or_default(value: Option<String>) -> String {
    value.unwrap_or_else(|| DEFAULT_HUB_WS_URL.to_string())
}

/// Whether a message may wait for the user
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Wait {
    Allowed,
    /// Too many frames came after it
    Crowded,
    /// Its peer closed, or the connection ended
    Left,
}

pub trait PeerHandler: Send + Sync {
    fn handle_message(
        &self,
        payload: Value,
        wait: watch::Receiver<Wait>,
    ) -> Pin<Box<dyn Future<Output = ()> + Send + '_>>;

    fn on_close(&self) {}

    fn on_client_closed(&self) {}

    fn identity(&self) -> Option<String> {
        None
    }
}

pub type PeerHandlerFactory = Arc<dyn Fn(&str) -> Arc<dyn PeerHandler> + Send + Sync>;

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum LifecycleEvent {
    Connected,
    Disconnected,
    Error(RiftErrorPayload),
    PeerOpened(String),
    PeerClosed(String),
}

#[derive(Debug, Error)]
pub enum RiftHubError {
    #[error("invalid hub URL: {0}")]
    InvalidUrl(#[from] url::ParseError),
    #[error("websocket error: {0}")]
    WebSocket(#[from] tokio_tungstenite::tungstenite::Error),
    #[error("invalid frame: {0}")]
    InvalidFrame(&'static str),
    #[error("hub writer is closed")]
    WriterClosed,
}

#[derive(Clone)]
pub struct RiftHubClient {
    peers: Arc<Mutex<HashMap<String, Arc<dyn PeerHandler>>>>,
    outbound: mpsc::UnboundedSender<RiftFrame>,
    peer_factory: PeerHandlerFactory,
    events: Option<mpsc::UnboundedSender<LifecycleEvent>>,
    writer_task: Arc<Mutex<Option<tokio::task::JoinHandle<()>>>>,
    reader_task: Arc<Mutex<Option<tokio::task::JoinHandle<()>>>>,
}

impl RiftHubClient {
    pub async fn connect(
        hub_url: impl AsRef<str>,
        jwt: impl AsRef<str>,
        public_key: impl AsRef<str>,
        peer_factory: PeerHandlerFactory,
        events: Option<mpsc::UnboundedSender<LifecycleEvent>>,
    ) -> Result<Self, RiftHubError> {
        let url = hub_url_with_auth(hub_url.as_ref(), jwt.as_ref(), public_key.as_ref())?;
        let (socket, _) = connect_async(url.as_str()).await?;
        let (mut writer, mut reader) = socket.split();
        let (outbound, mut outbound_rx) = mpsc::unbounded_channel::<RiftFrame>();

        let writer_task = tokio::spawn(async move {
            while let Some(frame) = outbound_rx.recv().await {
                let Ok(payload) = serde_json::to_string(&frame) else {
                    continue;
                };

                if writer.send(Message::Text(payload.into())).await.is_err() {
                    break;
                }
            }
        });

        let client = Self::from_parts(outbound, peer_factory, events, Some(writer_task));
        client.emit(LifecycleEvent::Connected);

        let peers = Arc::clone(&client.peers);
        let peer_factory = Arc::clone(&client.peer_factory);
        let events = client.events.clone();

        let reader_task = tokio::spawn(async move {
            // The relay's close is the end: the socket itself may stay open for longer
            let frames = reader
                .by_ref()
                .take_while(|message| std::future::ready(!matches!(message, Ok(Message::Close(_)))))
                .filter_map(|message| {
                    std::future::ready(match message {
                        Ok(Message::Text(text)) => serde_json::from_str::<RiftFrame>(&text).ok(),
                        _ => None,
                    })
                });
            read_frames(frames, &peers, &peer_factory, &events).await;
            // Reading once more sends the answer to its close
            let _ = reader.next().now_or_never();

            close_all_peers(&peers).await;
            emit(&events, LifecycleEvent::Disconnected);
        });

        *client.reader_task.lock().await = Some(reader_task);

        Ok(client)
    }

    pub fn reply(&self, peer_id: impl Into<String>, payload: Value) -> Result<(), RiftHubError> {
        let peer_id = peer_id.into();
        tracing::info!(
            peer_id,
            payload_len = payload.to_string().len(),
            "sending reply to Leyline"
        );
        let frame = build_reply_frame(peer_id, payload);
        self.outbound
            .send(frame)
            .map_err(|_| RiftHubError::WriterClosed)
    }

    pub fn disconnect_peer(&self, peer_id: impl Into<String>) -> Result<(), RiftHubError> {
        let peer_id = peer_id.into();
        tracing::info!(peer_id, "asking Leyline to disconnect peer");
        let frame = build_disconnect_frame(peer_id);
        self.outbound
            .send(frame)
            .map_err(|_| RiftHubError::WriterClosed)
    }

    /// Disconnects the peers whose identity is `revoked`
    pub async fn disconnect_peers(&self, revoked: impl Fn(&str) -> bool) {
        let peers = self.peers.lock().await;
        for (peer_id, handler) in peers.iter() {
            if handler.identity().as_deref().is_some_and(&revoked) {
                let _ = self.disconnect_peer(peer_id);
            }
        }
    }

    pub async fn notify_client_closed(&self) {
        for handler in self.peers.lock().await.values() {
            handler.on_client_closed();
        }
    }

    pub async fn close(&self) {
        if let Some(task) = self.writer_task.lock().await.take() {
            task.abort();
        }
        if let Some(task) = self.reader_task.lock().await.take() {
            task.abort();
        }
    }

    #[cfg(test)]
    pub(crate) async fn handle_frame(&self, frame: RiftFrame) -> Result<(), RiftHubError> {
        let wait = watch::channel(Wait::Allowed).1;
        handle_frame(&self.peers, &self.peer_factory, &self.events, frame, wait).await
    }

    pub(crate) fn from_parts(
        outbound: mpsc::UnboundedSender<RiftFrame>,
        peer_factory: PeerHandlerFactory,
        events: Option<mpsc::UnboundedSender<LifecycleEvent>>,
        writer_task: Option<tokio::task::JoinHandle<()>>,
    ) -> Self {
        Self {
            peers: Arc::new(Mutex::new(HashMap::new())),
            outbound,
            peer_factory,
            events,
            writer_task: Arc::new(Mutex::new(writer_task)),
            reader_task: Arc::new(Mutex::new(None)),
        }
    }

    fn emit(&self, event: LifecycleEvent) {
        emit(&self.events, event);
    }
}

pub fn hub_url_with_auth(hub_url: &str, jwt: &str, public_key: &str) -> Result<Url, RiftHubError> {
    let mut url = Url::parse(hub_url)?;
    let path = url.path();
    if !path.ends_with("/conduit") {
        url.set_path(&format!("{}/conduit", path.trim_end_matches('/')));
    }
    url.query_pairs_mut()
        .append_pair("token", jwt)
        .append_pair("publicKey", public_key);
    Ok(url)
}

fn build_reply_frame(peer_id: String, payload: Value) -> RiftFrame {
    RiftFrame::new(RiftOpcode::Reply, vec![Value::from(peer_id), payload])
}

fn build_disconnect_frame(peer_id: String) -> RiftFrame {
    RiftFrame::new(RiftOpcode::DisconnectPeer, vec![Value::from(peer_id)])
}

/// Handles the frames one at a time, in order. A message may wait for the user, so the ones behind it are read
/// meanwhile, to end its wait when its peer leaves.
async fn read_frames(
    mut frames: impl Stream<Item = RiftFrame> + Unpin,
    peers: &Arc<Mutex<HashMap<String, Arc<dyn PeerHandler>>>>,
    peer_factory: &PeerHandlerFactory,
    events: &Option<mpsc::UnboundedSender<LifecycleEvent>>,
) {
    let mut waiting = VecDeque::new();
    let mut ended = false;
    loop {
        let frame = match waiting.pop_front() {
            Some(frame) => frame,
            None if ended => return,
            None => match frames.next().await {
                Some(frame) => frame,
                None => return,
            },
        };
        let peer = frame.args.first().cloned();
        let leaves = |next: &RiftFrame| {
            next.opcode == RiftOpcode::Close && next.args.first() == peer.as_ref()
        };
        let left = ended || waiting.iter().any(leaves);
        let (wait, wait_rx) = watch::channel(if left { Wait::Left } else { Wait::Allowed });

        let handling = handle_frame(peers, peer_factory, events, frame, wait_rx);
        tokio::pin!(handling);
        loop {
            tokio::select! {
                // A close that already arrived counts before an answer
                biased;
                next = frames.next(), if !ended && waiting.len() < MAX_WAITING_FRAMES => {
                    ended = next.is_none();
                    if next.as_ref().is_none_or(leaves) {
                        wait.send_replace(Wait::Left);
                    }
                    waiting.extend(next);
                    if waiting.len() == MAX_WAITING_FRAMES && *wait.borrow() == Wait::Allowed {
                        wait.send_replace(Wait::Crowded);
                    }
                }
                _ = &mut handling => break,
            }
        }
    }
}

async fn handle_frame(
    peers: &Arc<Mutex<HashMap<String, Arc<dyn PeerHandler>>>>,
    peer_factory: &PeerHandlerFactory,
    events: &Option<mpsc::UnboundedSender<LifecycleEvent>>,
    frame: RiftFrame,
    wait: watch::Receiver<Wait>,
) -> Result<(), RiftHubError> {
    match frame.opcode {
        RiftOpcode::Open => {
            let peer_id = peer_id_arg(&frame)?;
            let mut peers = peers.lock().await;
            if peers.contains_key(&peer_id) {
                return Ok(());
            }

            peers.insert(peer_id.clone(), peer_factory(&peer_id));
            emit(events, LifecycleEvent::PeerOpened(peer_id));
            Ok(())
        }
        RiftOpcode::Msg => {
            let peer_id = peer_id_arg(&frame)?;
            let payload = frame
                .args
                .get(1)
                .cloned()
                .ok_or(RiftHubError::InvalidFrame("message frame missing payload"))?;
            tracing::info!(
                peer_id,
                payload_len = payload.to_string().len(),
                "received MSG from Leyline"
            );
            let handler = peers.lock().await.get(&peer_id).cloned();

            if let Some(handler) = handler {
                handler.handle_message(payload, wait).await;
            } else {
                tracing::warn!(peer_id, "no handler for Leyline peer");
            }

            Ok(())
        }
        RiftOpcode::Close => {
            let peer_id = peer_id_arg(&frame)?;
            let handler = peers.lock().await.remove(&peer_id);

            if let Some(handler) = handler {
                handler.on_close();
                emit(events, LifecycleEvent::PeerClosed(peer_id));
            }

            Ok(())
        }
        RiftOpcode::Error => {
            let payload = frame
                .args
                .first()
                .cloned()
                .ok_or(RiftHubError::InvalidFrame("error frame missing payload"))?;
            let payload = serde_json::from_value::<RiftErrorPayload>(payload)
                .map_err(|_| RiftHubError::InvalidFrame("error frame payload is invalid"))?;
            emit(events, LifecycleEvent::Error(payload));
            Ok(())
        }
        _ => Ok(()),
    }
}

fn peer_id_arg(frame: &RiftFrame) -> Result<String, RiftHubError> {
    frame
        .args
        .first()
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
        .ok_or(RiftHubError::InvalidFrame("frame missing peer id"))
}

async fn close_all_peers(peers: &Arc<Mutex<HashMap<String, Arc<dyn PeerHandler>>>>) {
    let peers = std::mem::take(&mut *peers.lock().await);
    for handler in peers.into_values() {
        handler.on_close();
    }
}

fn emit(events: &Option<mpsc::UnboundedSender<LifecycleEvent>>, event: LifecycleEvent) {
    if let Some(events) = events {
        let _ = events.send(event);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::{Arc as StdArc, Mutex as StdMutex};

    #[derive(Default)]
    struct RecordingPeerHandler {
        messages: StdArc<StdMutex<Vec<Value>>>,
        closes: StdArc<StdMutex<usize>>,
    }

    impl PeerHandler for RecordingPeerHandler {
        fn handle_message(
            &self,
            payload: Value,
            _: watch::Receiver<Wait>,
        ) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
            self.messages.lock().unwrap().push(payload);
            Box::pin(async {})
        }

        fn on_close(&self) {
            *self.closes.lock().unwrap() += 1;
        }
    }

    #[tokio::test]
    async fn handles_open_message_and_close_frames() {
        let messages = StdArc::new(StdMutex::new(Vec::new()));
        let closes = StdArc::new(StdMutex::new(0));
        let (events_tx, mut events_rx) = mpsc::unbounded_channel();
        let (_outbound_tx, _outbound_rx) = mpsc::unbounded_channel();
        let factory_messages = StdArc::clone(&messages);
        let factory_closes = StdArc::clone(&closes);
        let client = RiftHubClient::from_parts(
            _outbound_tx,
            Arc::new(move |_| {
                Arc::new(RecordingPeerHandler {
                    messages: StdArc::clone(&factory_messages),
                    closes: StdArc::clone(&factory_closes),
                })
            }),
            Some(events_tx),
            None,
        );

        client
            .handle_frame(RiftFrame::new(RiftOpcode::Open, vec![json!("peer-1")]))
            .await
            .unwrap();
        client
            .handle_frame(RiftFrame::new(
                RiftOpcode::Msg,
                vec![json!("peer-1"), json!({ "hello": "rift" })],
            ))
            .await
            .unwrap();
        client
            .handle_frame(RiftFrame::new(RiftOpcode::Close, vec![json!("peer-1")]))
            .await
            .unwrap();

        assert_eq!(*messages.lock().unwrap(), vec![json!({ "hello": "rift" })]);
        assert_eq!(*closes.lock().unwrap(), 1);
        assert_eq!(
            events_rx.recv().await,
            Some(LifecycleEvent::PeerOpened("peer-1".into()))
        );
        assert_eq!(
            events_rx.recv().await,
            Some(LifecycleEvent::PeerClosed("peer-1".into()))
        );
    }

    /// A peer whose messages wait for an answer while they may, except "now"
    struct WaitingPeer {
        id: String,
        log: Arc<StdMutex<Vec<String>>>,
        answer: Arc<tokio::sync::Notify>,
    }

    impl WaitingPeer {
        fn note(&self, what: impl std::fmt::Display) {
            self.log.lock().unwrap().push(format!("{} {what}", self.id));
        }
    }

    impl PeerHandler for WaitingPeer {
        fn handle_message(
            &self,
            payload: Value,
            mut wait: watch::Receiver<Wait>,
        ) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
            Box::pin(async move {
                self.note(payload.as_str().unwrap());
                if payload == "now" {
                    return;
                }
                tokio::select! {
                    biased;
                    ended = async { wait.wait_for(|wait| *wait != Wait::Allowed).await.map(|wait| *wait) } => {
                        self.note(format!("{:?}", ended.unwrap()));
                    }
                    () = self.answer.notified() => self.note("answered"),
                }
            })
        }

        fn on_close(&self) {
            self.note("closed");
        }
    }

    struct Reading {
        frames: mpsc::UnboundedSender<RiftFrame>,
        log: Arc<StdMutex<Vec<String>>>,
        answer: Arc<tokio::sync::Notify>,
        task: tokio::task::JoinHandle<()>,
    }

    impl Reading {
        fn start() -> Self {
            let (frames, mut frames_rx) = mpsc::unbounded_channel();
            let log = Arc::new(StdMutex::new(Vec::new()));
            let answer = Arc::new(tokio::sync::Notify::new());
            let (peer_log, peer_answer) = (log.clone(), answer.clone());
            let factory: PeerHandlerFactory = Arc::new(move |id| {
                Arc::new(WaitingPeer {
                    id: id.into(),
                    log: peer_log.clone(),
                    answer: peer_answer.clone(),
                })
            });
            let task = tokio::spawn(async move {
                let frames = futures::stream::poll_fn(move |cx| frames_rx.poll_recv(cx));
                read_frames(frames, &Arc::default(), &factory, &None).await;
            });
            Self {
                frames,
                log,
                answer,
                task,
            }
        }

        fn open(&self, peer: &str) {
            self.send(RiftOpcode::Open, vec![json!(peer)]);
        }

        fn message(&self, peer: &str, message: &str) {
            self.send(RiftOpcode::Msg, vec![json!(peer), json!(message)]);
        }

        fn close(&self, peer: &str) {
            self.send(RiftOpcode::Close, vec![json!(peer)]);
        }

        fn send(&self, opcode: RiftOpcode, args: Vec<Value>) {
            self.frames.send(RiftFrame::new(opcode, args)).unwrap();
        }

        /// What happened since the last time, once nothing more can
        async fn log(&self) -> Vec<String> {
            for _ in 0..2 * MAX_WAITING_FRAMES {
                tokio::task::yield_now().await;
            }
            std::mem::take(&mut *self.log.lock().unwrap())
        }
    }

    #[tokio::test]
    async fn a_peer_that_leaves_ends_its_own_wait_and_the_next_one_follows_in_order() {
        let reading = Reading::start();
        for peer in ["a", "b", "c"] {
            reading.open(peer);
        }
        reading.message("a", "asks");
        reading.message("b", "asks");
        reading.message("c", "now");
        assert_eq!(reading.log().await, ["a asks"]);

        reading.close("c");
        assert_eq!(reading.log().await, Vec::<String>::new());
        reading.close("a");
        assert_eq!(
            reading.log().await,
            ["a Left", "b asks"],
            "b's wait doesn't end with a's"
        );
        reading.answer.notify_waiters();
        assert_eq!(
            reading.log().await,
            ["b answered", "c now", "c closed", "a closed"]
        );
    }

    #[tokio::test]
    async fn a_connection_that_ends_leaves_nobody_waiting() {
        let reading = Reading::start();
        reading.open("a");
        reading.open("b");
        reading.message("a", "asks");
        reading.message("b", "asks");
        assert_eq!(reading.log().await, ["a asks"]);

        let Reading {
            frames, log, task, ..
        } = reading;
        drop(frames);
        tokio::time::timeout(std::time::Duration::from_secs(5), task)
            .await
            .expect("it still waits")
            .unwrap();
        assert_eq!(*log.lock().unwrap(), ["a Left", "b asks", "b Left"]);
    }

    #[tokio::test]
    async fn a_message_stops_waiting_once_too_many_are_behind_it_and_none_is_lost() {
        let reading = Reading::start();
        for peer in ["a", "b"] {
            reading.open(peer);
        }
        reading.message("a", "asks");
        for _ in 1..MAX_WAITING_FRAMES {
            reading.message("b", "now");
        }
        assert_eq!(reading.log().await, ["a asks"], "there's still room");

        // The one that fills it, and a's close, which can't be seen
        reading.message("b", "now");
        reading.close("a");
        reading.answer.notify_one();
        let log = reading.log().await;
        assert_eq!(log[0], "a Crowded", "no answer counts after that");
        assert_eq!(log[1..=MAX_WAITING_FRAMES], ["b now"; MAX_WAITING_FRAMES]);
        assert_eq!(log[MAX_WAITING_FRAMES + 1..], ["a closed"]);

        // Only that message: the next one waits as any other
        reading.message("b", "asks");
        assert_eq!(reading.log().await, ["b asks", "b answered"]);
    }

    #[tokio::test]
    async fn ignores_message_and_close_for_unknown_peer() {
        let (outbound_tx, _outbound_rx) = mpsc::unbounded_channel();
        let (events_tx, mut events_rx) = mpsc::unbounded_channel();
        let client = RiftHubClient::from_parts(
            outbound_tx,
            Arc::new(|_| Arc::new(RecordingPeerHandler::default())),
            Some(events_tx),
            None,
        );

        client
            .handle_frame(RiftFrame::new(
                RiftOpcode::Msg,
                vec![json!("missing"), json!("payload")],
            ))
            .await
            .unwrap();
        client
            .handle_frame(RiftFrame::new(RiftOpcode::Close, vec![json!("missing")]))
            .await
            .unwrap();

        assert!(events_rx.try_recv().is_err());
    }

    #[tokio::test]
    async fn forwards_error_frame_to_lifecycle_events() {
        let (outbound_tx, _outbound_rx) = mpsc::unbounded_channel();
        let (events_tx, mut events_rx) = mpsc::unbounded_channel();
        let client = RiftHubClient::from_parts(
            outbound_tx,
            Arc::new(|_| Arc::new(RecordingPeerHandler::default())),
            Some(events_tx),
            None,
        );

        client
            .handle_frame(RiftFrame::new(
                RiftOpcode::Error,
                vec![json!({ "code": "relay_unreachable", "message": "hub unavailable" })],
            ))
            .await
            .unwrap();

        assert_eq!(
            events_rx.recv().await,
            Some(LifecycleEvent::Error(RiftErrorPayload {
                code: "relay_unreachable".to_string(),
                message: Some("hub unavailable".to_string()),
            }))
        );
    }

    #[test]
    fn formats_reply_messages_as_rift_reply_frames() {
        let (outbound_tx, mut outbound_rx) = mpsc::unbounded_channel();
        let client = RiftHubClient::from_parts(
            outbound_tx,
            Arc::new(|_| Arc::new(RecordingPeerHandler::default())),
            None,
            None,
        );

        client.reply("peer-1", json!({ "ok": true })).unwrap();

        let frame = outbound_rx.try_recv().unwrap();
        assert_eq!(frame.opcode, RiftOpcode::Reply);
        assert_eq!(frame.args, vec![json!("peer-1"), json!({ "ok": true })]);
        assert_eq!(
            serde_json::to_value(frame).unwrap(),
            json!([7, "peer-1", { "ok": true }])
        );
    }

    #[test]
    fn adds_token_and_public_key_to_hub_url() {
        let url = hub_url_with_auth(DEFAULT_HUB_WS_URL, "jwt token", "abc+/=").unwrap();

        assert_eq!(url.scheme(), "ws");
        assert_eq!(
            url.query_pairs().find(|(key, _)| key == "token").unwrap().1,
            "jwt token"
        );
        assert_eq!(
            url.query_pairs()
                .find(|(key, _)| key == "publicKey")
                .unwrap()
                .1,
            "abc+/="
        );
    }

    #[test]
    fn hub_ws_url_uses_env_value_when_present() {
        assert_eq!(
            hub_ws_url_or_default(Some("ws://172.25.208.230:51001/conduit".to_string())),
            "ws://172.25.208.230:51001/conduit"
        );
    }

    #[test]
    fn hub_ws_url_defaults_to_localhost() {
        assert_eq!(hub_ws_url_or_default(None), DEFAULT_HUB_WS_URL);
    }

    #[test]
    fn parses_open_message_and_close_frames_with_protocol_types() {
        let open: RiftFrame = serde_json::from_value(json!([1, "peer-1"])).unwrap();
        let message: RiftFrame =
            serde_json::from_value(json!([2, "peer-1", { "body": 1 }])).unwrap();
        let close: RiftFrame = serde_json::from_value(json!([3, "peer-1"])).unwrap();

        assert_eq!(
            open,
            RiftFrame::new(RiftOpcode::Open, vec![json!("peer-1")])
        );
        assert_eq!(
            message,
            RiftFrame::new(RiftOpcode::Msg, vec![json!("peer-1"), json!({ "body": 1 })])
        );
        assert_eq!(
            close,
            RiftFrame::new(RiftOpcode::Close, vec![json!("peer-1")])
        );
    }
}
