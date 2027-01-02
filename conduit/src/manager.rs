use std::{sync::Arc, time::Duration};

use reqwest::Client;
use rsa::PrivateKey;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use thiserror::Error;
use tokio::{
    sync::{mpsc, watch, Mutex},
    task::{JoinHandle, JoinSet},
};

use crate::{
    approvals::{self, Approvals},
    crypto::CryptoError,
    host::Host,
    i18n::{format, text},
    lcu::{
        http::LcuHttpClient,
        lockfile::{self, LockfileEvent, LockfileInfo},
        websocket::LcuWebSocketClient,
    },
    live_client::http::LiveClientHttpClient,
    mobile::session::{MobileHttpClient, MobileSession},
    persistence,
    registration::{Credentials, Registration},
    rift::hub::{default_hub_ws_url, LifecycleEvent, PeerHandlerFactory, RiftHubClient},
};

const DEFAULT_HUB_HTTP_URL: &str = "http://localhost:51001";
const HUB_HTTP_URL_ENV: &str = "LEYLINE_HUB_HTTP_URL";
// A registration that hangs would hold back every connection after it
const HUB_HTTP_TIMEOUT: Duration = Duration::from_secs(15);
const LOCKFILE_POLL_INTERVAL: Duration = Duration::from_secs(2);
const RECONNECT_BASE_DELAY: Duration = Duration::from_secs(5);
const RECONNECT_MAX_DELAY: Duration = Duration::from_secs(60);

#[derive(Clone)]
pub struct ConnectionManager {
    inner: Arc<ConnectionManagerInner>,
}

struct ConnectionManagerInner {
    host: Arc<dyn Host>,
    approvals: Approvals,
    registration: Registration,
    hub_http_url: String,
    hub_ws_url: String,
    loom_web_url: String,
    state: Mutex<ConnectionState>,
    events_tx: Mutex<Option<mpsc::UnboundedSender<ManagerEvent>>>,
}

enum ManagerEvent {
    Lockfile(LockfileEvent),
    /// Connects again to the client that is open by the time it's handled, unless the reconnection is no longer the
    /// one scheduled: cancelling its timer doesn't take back the event it already sent
    Reconnect(u64),
}

#[derive(Default)]
struct ConnectionState {
    /// The relay connection in use, whose events are the only ones that count
    connection: Option<u64>,
    last_connection: u64,
    current_lockfile: Option<LockfileInfo>,
    lcu_http: Option<Arc<LcuHttpClient>>,
    live_client: Option<Arc<LiveClientHttpClient>>,
    lcu_websocket: Option<LcuWebSocketClient>,
    rift_hub: Option<RiftHubClient>,
    rift_events_task: Option<JoinHandle<()>>,
    /// Passes the sessions' replies on to the hub. It has both ends of them, so it only ends when it's dropped.
    rift_replies: JoinSet<()>,
    /// The reconnection scheduled
    reconnect: Option<u64>,
    last_reconnect: u64,
    reconnect_task: Option<JoinHandle<()>>,
    reconnect_cancel: Option<watch::Sender<bool>>,
    is_new_launch: bool,
    reconnect_attempt: u32,
    conduit: ConduitState,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ConduitState {
    pub relay: RelayState,
    pub lcu: LcuState,
    pub error: Option<ConduitErrorCode>,
    pub reconnect_attempt: u32,
}

impl Default for ConduitState {
    fn default() -> Self {
        Self {
            relay: RelayState::Waiting,
            lcu: LcuState::Waiting,
            error: None,
            reconnect_attempt: 0,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RelayState {
    Waiting,
    Connecting,
    Connected,
    Paired,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LcuState {
    Waiting,
    Connecting,
    Connected,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ConduitErrorCode {
    LcuUnavailable,
    RelayUnreachable,
    RegistrationFailed,
    ServerError,
}

#[derive(Serialize)]
pub struct ConnectionSnapshot {
    state: ConduitState,
    code: Option<String>,
    url: String,
    #[serde(rename = "webUrl")]
    web_url: String,
}

#[derive(Debug, Error)]
pub enum ConnectionManagerError {
    #[error("failed to create LCU HTTP client: {0}")]
    LcuHttp(String),
    #[error("failed to create Live Client HTTP client: {0}")]
    LiveClientHttp(#[from] crate::live_client::http::LiveClientHttpError),
    #[error("failed to connect to LCU websocket: {0}")]
    LcuWebSocket(#[from] crate::lcu::websocket::LcuWebSocketError),
    #[error("failed to access persisted data: {0}")]
    Persistence(#[from] persistence::PersistenceError),
    #[error("cryptographic operation failed: {0}")]
    Crypto(#[from] CryptoError),
    #[error("Leyline HTTP request failed: {0}")]
    RiftHttp(#[source] reqwest::Error),
    #[error("Leyline registration response was missing a valid token")]
    InvalidRegisterResponse,
    #[error("failed to connect to Leyline: {0}")]
    RiftHub(#[from] crate::rift::hub::RiftHubError),
}

impl From<crate::lcu::http::LcuHttpError> for ConnectionManagerError {
    fn from(error: crate::lcu::http::LcuHttpError) -> Self {
        ConnectionManagerError::LcuHttp(error.to_string())
    }
}

impl From<reqwest::Error> for ConnectionManagerError {
    fn from(error: reqwest::Error) -> Self {
        // The URL of `/check` carries the token, and these errors are logged
        Self::RiftHttp(error.without_url())
    }
}

pub type Result<T> = std::result::Result<T, ConnectionManagerError>;

#[derive(Deserialize)]
struct RegisterResponse {
    ok: bool,
    token: Option<String>,
}

impl ConnectionManager {
    pub fn new(host: impl Host, approvals: Approvals) -> Self {
        Self::with_urls(
            host,
            approvals,
            default_hub_http_url(),
            default_hub_ws_url(),
            default_loom_web_url(),
        )
    }

    pub fn with_urls(
        host: impl Host,
        approvals: Approvals,
        hub_http_url: impl Into<String>,
        hub_ws_url: impl Into<String>,
        loom_web_url: impl Into<String>,
    ) -> Self {
        let hub_http_url = hub_http_url.into();
        let http_client = Client::builder()
            .timeout(HUB_HTTP_TIMEOUT)
            .build()
            .expect("the HTTP client's settings are valid");

        Self {
            inner: Arc::new(ConnectionManagerInner {
                host: Arc::new(host),
                approvals,
                registration: Registration::new(http_client, hub_http_url.clone()),
                hub_http_url,
                hub_ws_url: hub_ws_url.into(),
                loom_web_url: loom_web_url.into(),
                state: Mutex::new(ConnectionState {
                    is_new_launch: true,
                    ..ConnectionState::default()
                }),
                events_tx: Mutex::new(None),
            }),
        }
    }

    pub async fn connection_snapshot(&self) -> ConnectionSnapshot {
        let state = {
            let state = self.inner.state.lock().await;
            state.status()
        };
        let code = persistence::get_hub_code().unwrap_or(None);
        let url = self.inner.hub_http_url.clone();
        let web_url = self.inner.loom_web_url.clone();

        ConnectionSnapshot { state, code, url, web_url }
    }

    pub async fn ensure_registered_access_code(&self) -> Result<()> {
        self.inner
            .registration
            .at_startup(|code| match code {
                Some(code) => self.emit_access_code_changed(code),
                None => self.emit_access_code_generating(),
            })
            .await
    }

    /// Follows the League client until the process ends
    pub async fn run(self) {
        let (events_tx, mut events_rx) = mpsc::unbounded_channel();
        *self.inner.events_tx.lock().await = Some(events_tx.clone());
        let watcher_tx = events_tx.clone();
        tokio::spawn(async move {
            lockfile::watch_lockfile(LOCKFILE_POLL_INTERVAL, move |event| {
                let _ = watcher_tx.send(ManagerEvent::Lockfile(event));
            })
            .await;
        });

        while let Some(event) = events_rx.recv().await {
            match event {
                ManagerEvent::Lockfile(event) => self.handle_lockfile_event(event).await,
                ManagerEvent::Reconnect(reconnect) => {
                    let lockfile = self.inner.state.lock().await.take_reconnect(reconnect);
                    if let Some(lockfile) = lockfile {
                        self.handle_lockfile_event(LockfileEvent::Changed(lockfile))
                            .await;
                    }
                }
            }
        }
    }

    async fn handle_lockfile_event(&self, event: LockfileEvent) {
        match event {
            LockfileEvent::Appeared(lockfile) => {
                tracing::info!("League client detected, connecting...");
                if let Err(error) = self.connect_for_lockfile(lockfile).await {
                    tracing::error!("failed to connect after lockfile event: {error}");
                    self.set_error_from_manager_error(&error).await;
                    self.close_and_reconnect().await;
                }
            }
            LockfileEvent::Changed(lockfile) => {
                tracing::info!("League client lockfile changed, reconnecting...");
                if let Err(error) = self.connect_for_lockfile(lockfile).await {
                    tracing::error!("failed to connect after lockfile event: {error}");
                    self.set_error_from_manager_error(&error).await;
                    self.close_and_reconnect().await;
                }
            }
            LockfileEvent::Disappeared => {
                tracing::info!("League client closed");
                self.notify_client_closed().await;
                self.close_without_reconnect().await;
            }
        }
    }

    async fn connect_for_lockfile(&self, lockfile: LockfileInfo) -> Result<()> {
        self.cancel_pending_reconnect().await;
        self.close_active_connections().await;

        {
            let mut state = self.inner.state.lock().await;
            state.current_lockfile = Some(lockfile.clone());
            state.conduit.lcu = LcuState::Connecting;
            state.conduit.relay = RelayState::Waiting;
            state.conduit.error = None;
        }
        self.emit_connection_state_changed().await;

        let http_client = Arc::new(LcuHttpClient::new(lockfile.clone())?);
        let live_client = Arc::new(LiveClientHttpClient::new()?);
        let websocket_client = Self::connect_websocket_with_retry(&lockfile).await?;

        {
            let mut state = self.inner.state.lock().await;
            state.current_lockfile = Some(lockfile);
            state.lcu_http = Some(http_client.clone());
            state.live_client = Some(live_client.clone());
            state.lcu_websocket = Some(websocket_client);
            state.conduit.lcu = LcuState::Connected;
            state.conduit.relay = RelayState::Connecting;
            state.conduit.error = None;
        }
        self.emit_connection_state_changed().await;

        self.connect_to_rift(http_client, live_client).await
    }

    async fn connect_websocket_with_retry(lockfile: &LockfileInfo) -> Result<LcuWebSocketClient> {
        let mut last_error = None;
        let mut delay = Duration::from_millis(500);

        for attempt in 1..=5 {
            match LcuWebSocketClient::connect(lockfile).await {
                Ok(client) => {
                    if attempt > 1 {
                        tracing::info!(
                            port = lockfile.port,
                            attempt,
                            "LCU WebSocket connected after retry"
                        );
                    }
                    return Ok(client);
                }
                Err(e) => {
                    tracing::warn!(attempt, "LCU WebSocket not ready, retrying in {:?}", delay);
                    last_error = Some(e);
                    tokio::time::sleep(delay).await;
                    delay *= 2;
                }
            }
        }

        Err(last_error.unwrap().into())
    }

    async fn connect_to_rift(
        &self,
        http_client: Arc<LcuHttpClient>,
        live_client: Arc<LiveClientHttpClient>,
    ) -> Result<()> {
        let Credentials {
            private_key,
            public_key,
            jwt,
        } = self
            .inner
            .registration
            .for_connection(|code| self.emit_access_code_changed(code))
            .await?;
        let (events_tx, events_rx) = mpsc::unbounded_channel();
        let (reply_tx, mut reply_rx) = mpsc::unbounded_channel::<(String, Value)>();
        let peer_factory = self.peer_factory(private_key, http_client, live_client, reply_tx);

        let hub = RiftHubClient::connect(
            &self.inner.hub_ws_url,
            &jwt,
            &public_key,
            peer_factory,
            Some(events_tx),
        )
        .await?;
        tracing::info!("connected to Leyline");

        let hub_for_replies = hub.clone();
        let mut replies = JoinSet::new();
        replies.spawn(async move {
            while let Some((peer_id, payload)) = reply_rx.recv().await {
                tracing::info!(
                    peer_id,
                    payload_len = payload.to_string().len(),
                    "manager forwarding reply to hub"
                );
                if let Err(e) = hub_for_replies.reply(peer_id, payload) {
                    tracing::error!(error = %e, "manager failed to forward reply");
                }
            }
        });

        let mut state = self.inner.state.lock().await;
        let connection = state.open_connection();
        let events_manager = self.clone();
        state.rift_events_task = Some(tokio::spawn(async move {
            events_manager.handle_rift_events(connection, events_rx).await;
        }));
        state.rift_replies = replies;
        state.rift_hub = Some(hub.clone());
        state.reconnect_attempt = 0;
        state.conduit.reconnect_attempt = 0;
        state.conduit.relay = RelayState::Connected;
        state.conduit.lcu = LcuState::Connected;
        state.conduit.error = None;

        if state.is_new_launch {
            show_connected_notification(&*self.inner.host);
            state.is_new_launch = false;
        }
        drop(state);
        // A device revoked before the hub was there to be found
        hub.disconnect_peers(|identity| !persistence::is_device_approved(identity))
            .await;
        self.emit_connection_state_changed().await;

        Ok(())
    }

    fn peer_factory(
        &self,
        private_key: PrivateKey,
        http_client: Arc<LcuHttpClient>,
        live_client: Arc<LiveClientHttpClient>,
        reply_tx: mpsc::UnboundedSender<(String, Value)>,
    ) -> PeerHandlerFactory {
        let manager = self.clone();
        Arc::new(move |peer_id| {
            let peer_id = peer_id.to_string();
            let reply_tx = reply_tx.clone();
            let send = Arc::new(move |payload: Value| {
                tracing::info!(
                    peer_id,
                    payload_len = payload.to_string().len(),
                    "peer_factory send called"
                );
                if let Err(e) = reply_tx.send((peer_id.clone(), payload)) {
                    tracing::error!(error = %e, "peer_factory failed to send reply");
                }
            });

            let approval_manager = manager.clone();
            let approval = move |device: &str, browser: &str| {
                let approval_manager = approval_manager.clone();
                let device = device.to_string();
                let browser = browser.to_string();
                Box::pin(async move {
                    approval_manager.request_device_approval(&device, &browser).await
                }) as std::pin::Pin<Box<dyn std::future::Future<Output = bool> + Send>>
            };

            let devices_host = manager.inner.host.clone();
            let live_client: Arc<dyn MobileHttpClient> = live_client.clone();
            let session = Arc::new(
                MobileSession::with_approval_callback(
                    private_key.clone(),
                    http_client.clone(),
                    Some(live_client),
                    send,
                    approval,
                )
                .with_approvals(manager.inner.approvals.clone())
                .on_device_approved(move || {
                    announce_devices(&*devices_host);
                }),
            );
            let events_session = Arc::clone(&session);
            let events_manager = manager.clone();
            tokio::spawn(async move {
                let mut events = {
                    let state = events_manager.inner.state.lock().await;
                    state
                        .lcu_websocket
                        .as_ref()
                        .map(LcuWebSocketClient::subscribe)
                };

                let Some(events) = events.as_mut() else {
                    return;
                };

                loop {
                    match events.recv().await {
                        Ok(event) => events_session.handle_lcu_event(event),
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    }
                }
            });

            session
        })
    }

    async fn handle_rift_events(
        &self,
        connection: u64,
        mut events_rx: mpsc::UnboundedReceiver<LifecycleEvent>,
    ) {
        while let Some(event) = events_rx.recv().await {
            match &event {
                LifecycleEvent::Connected => continue,
                LifecycleEvent::Disconnected => tracing::warn!("disconnected from Leyline"),
                LifecycleEvent::Error(payload) => {
                    tracing::warn!(code = payload.code, "Leyline reported an error")
                }
                LifecycleEvent::PeerOpened(peer_id) => {
                    tracing::info!(peer_id, "mobile device connected")
                }
                LifecycleEvent::PeerClosed(peer_id) => {
                    tracing::info!(peer_id, "mobile device disconnected")
                }
            }

            let closed = {
                let mut state = self.inner.state.lock().await;
                let hub = state.rift_hub.clone();
                if !state.apply(connection, &event) {
                    return;
                }
                if state.connection.is_none() {
                    self.schedule_reconnect(&mut state);
                    hub
                } else {
                    None
                }
            };
            self.emit_connection_state_changed().await;

            if let Some(hub) = closed {
                hub.close().await;
                return;
            }
        }
    }

    async fn close_and_reconnect(&self) {
        self.close_active_connections().await;
        self.schedule_reconnect(&mut *self.inner.state.lock().await);
    }

    // The phones tell a closed client apart from a PC that dropped
    async fn notify_client_closed(&self) {
        let hub = self.inner.state.lock().await.rift_hub.clone();

        if let Some(hub) = hub {
            hub.notify_client_closed().await;
            // shortcut: the notice crosses two channels to the hub's writer, which close() aborts; a fixed wait instead
            // of a flush, replace it if phones miss the notice
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    }

    async fn close_without_reconnect(&self) {
        self.cancel_pending_reconnect().await;
        self.close_active_connections().await;

        let mut state = self.inner.state.lock().await;
        state.current_lockfile = None;
        state.is_new_launch = true;
        state.reconnect_attempt = 0;
        state.conduit = ConduitState::default();
        drop(state);
        self.emit_connection_state_changed().await;
    }

    async fn close_active_connections(&self) {
        let mut state = self.inner.state.lock().await;
        let hub = state.rift_hub.take();
        if let Some(task) = state.rift_events_task.take() {
            task.abort();
        }
        state.close_connection();
        state.conduit.lcu = if state.current_lockfile.is_some() {
            LcuState::Connecting
        } else {
            LcuState::Waiting
        };
        if let Some(hub) = hub {
            hub.close().await;
        }
    }

    async fn cancel_pending_reconnect(&self) {
        self.inner.state.lock().await.cancel_reconnect();
    }

    /// Connects again after a while, if the League client is still open by then
    fn schedule_reconnect(&self, state: &mut ConnectionState) {
        let Some(reconnect) = state.begin_reconnect() else {
            return;
        };

        let (cancel_tx, mut cancel_rx) = watch::channel(false);
        let delay = next_reconnect_delay(state.reconnect_attempt);
        state.reconnect_attempt += 1;
        state.conduit.reconnect_attempt = state.reconnect_attempt;
        state.reconnect_cancel = Some(cancel_tx);

        let manager = self.clone();
        state.reconnect_task = Some(tokio::spawn(async move {
            if !delay.is_zero() {
                tokio::select! {
                    _ = tokio::time::sleep(delay) => {}
                    _ = cancel_rx.changed() => return,
                }
            }

            if let Some(events_tx) = manager.inner.events_tx.lock().await.clone() {
                let _ = events_tx.send(ManagerEvent::Reconnect(reconnect));
            }
        }));
    }

    pub async fn reconnect_now(&self) {
        let mut state = self.inner.state.lock().await;
        state.reconnect_attempt = 0;
        state.conduit.reconnect_attempt = 0;
        self.schedule_reconnect(&mut state);
    }

    async fn emit_connection_state_changed(&self) {
        let state = {
            let state = self.inner.state.lock().await;
            state.status()
        };
        let _ = self
            .inner
            .host
            .emit("connection-state-changed", json!({ "state": state }));
    }

    async fn set_error_from_manager_error(&self, error: &ConnectionManagerError) {
        self.inner
            .state
            .lock()
            .await
            .set_error(manager_error_code(error));
        self.emit_connection_state_changed().await;
    }

    fn emit_access_code_changed(&self, code: &str) {
        let _ = self
            .inner
            .host
            .emit("access-code-changed", json!({ "code": code }));
    }

    fn emit_access_code_generating(&self) {
        let _ = self
            .inner
            .host
            .emit("access-code-generating", json!({ "generating": true }));
    }

    async fn request_device_approval(&self, device: &str, browser: &str) -> bool {
        let ConnectionManagerInner {
            host, approvals, ..
        } = &*self.inner;

        let notify = || {
            let language = host.language();
            host.notify(
                &text(language, "notify-request-title"),
                &format(
                    language,
                    "notify-request",
                    &[("device", device), ("browser", browser)],
                ),
            );
        };

        approvals::request(&**host, approvals, device, browser, notify).await
    }

    /// Forgets the device, which has to ask again, and ends its sessions
    pub async fn revoke_device(&self, identity: &str) -> persistence::Result<()> {
        persistence::revoke_device(identity)?;
        self.disconnect_device(identity).await;
        announce_devices(&*self.inner.host);

        Ok(())
    }

    async fn disconnect_device(&self, identity: &str) {
        let hub = {
            let state = self.inner.state.lock().await;
            state.rift_hub.clone()
        };

        if let Some(hub) = hub {
            hub.disconnect_peers(|peer| peer == identity).await;
            tracing::info!(identity, "disconnected peers for revoked device");
        } else {
            tracing::warn!(identity, "no active hub to disconnect revoked device");
        }
    }
}

/// The open device lists read them again
fn announce_devices(host: &dyn Host) {
    if let Err(error) = host.emit("approved-devices-changed", Value::Null) {
        tracing::error!(%error, "failed to announce the approved devices");
    }
}

impl ConnectionState {
    fn status(&self) -> ConduitState {
        self.conduit.clone()
    }

    fn open_connection(&mut self) -> u64 {
        // One asked for while this connection was on its way would only close it
        self.cancel_reconnect();
        self.last_connection += 1;
        self.connection = Some(self.last_connection);
        self.last_connection
    }

    fn close_connection(&mut self) {
        self.connection = None;
        self.rift_hub = None;
        self.rift_events_task = None;
        self.rift_replies = JoinSet::new();
        self.lcu_websocket = None;
        self.lcu_http = None;
        self.live_client = None;
        self.conduit.relay = RelayState::Waiting;
    }

    /// Takes an event of `connection`; `false` when that connection is no longer the one in use
    fn apply(&mut self, connection: u64, event: &LifecycleEvent) -> bool {
        if self.connection != Some(connection) {
            return false;
        }

        match event {
            LifecycleEvent::Connected => {}
            LifecycleEvent::Disconnected => {
                self.close_connection();
                self.set_error(ConduitErrorCode::RelayUnreachable);
            }
            LifecycleEvent::Error(payload) => self.set_error(match payload.code.as_str() {
                "lcu_unavailable" => ConduitErrorCode::LcuUnavailable,
                "registration_failed" => ConduitErrorCode::RegistrationFailed,
                "server_error" => ConduitErrorCode::ServerError,
                _ => ConduitErrorCode::RelayUnreachable,
            }),
            LifecycleEvent::PeerOpened(_) => self.conduit.relay = RelayState::Paired,
            LifecycleEvent::PeerClosed(_) => self.conduit.relay = RelayState::Connected,
        }

        true
    }

    fn set_error(&mut self, error: ConduitErrorCode) {
        self.conduit.error = Some(error);
        match error {
            ConduitErrorCode::LcuUnavailable => self.conduit.lcu = LcuState::Waiting,
            ConduitErrorCode::RelayUnreachable
            | ConduitErrorCode::RegistrationFailed
            | ConduitErrorCode::ServerError => self.conduit.relay = RelayState::Waiting,
        }
    }

    fn begin_reconnect(&mut self) -> Option<u64> {
        self.cancel_reconnect();
        self.current_lockfile.as_ref()?;
        self.last_reconnect += 1;
        self.reconnect = Some(self.last_reconnect);
        self.reconnect
    }

    /// The client to connect again to, if `reconnect` is still the one scheduled
    fn take_reconnect(&mut self, reconnect: u64) -> Option<LockfileInfo> {
        if self.reconnect != Some(reconnect) {
            return None;
        }
        self.reconnect = None;
        self.current_lockfile.clone()
    }

    fn cancel_reconnect(&mut self) {
        self.reconnect = None;
        if let Some(cancel) = self.reconnect_cancel.take() {
            let _ = cancel.send(true);
        }
        if let Some(task) = self.reconnect_task.take() {
            task.abort();
        }
    }
}

pub fn manager_error_code(error: &ConnectionManagerError) -> ConduitErrorCode {
    match error {
        ConnectionManagerError::LcuHttp(_)
        | ConnectionManagerError::LiveClientHttp(_)
        | ConnectionManagerError::LcuWebSocket(_) => ConduitErrorCode::LcuUnavailable,
        ConnectionManagerError::RiftHub(_) | ConnectionManagerError::RiftHttp(_) => {
            ConduitErrorCode::RelayUnreachable
        }
        ConnectionManagerError::InvalidRegisterResponse => ConduitErrorCode::RegistrationFailed,
        ConnectionManagerError::Persistence(_) | ConnectionManagerError::Crypto(_) => {
            ConduitErrorCode::ServerError
        }
    }
}

pub async fn check_jwt_with_client(client: &Client, hub_http_url: &str, jwt: &str) -> Result<bool> {
    let url = format!("{}/check", trim_trailing_slash(hub_http_url));

    let response = client
        .get(&url)
        .query(&[("token", jwt)])
        .send()
        .await?
        .text()
        .await?;

    Ok(response.trim() == "true")
}

pub async fn register_jwt_with_client(
    client: &Client,
    hub_http_url: &str,
    public_key: &str,
) -> Result<String> {
    let url = format!("{}/register", trim_trailing_slash(hub_http_url));

    let http_response = client
        .post(&url)
        .json(&json!({ "pubkey": public_key }))
        .send()
        .await?;

    let text = http_response.text().await?;

    let response: RegisterResponse =
        serde_json::from_str(&text).map_err(|_| ConnectionManagerError::InvalidRegisterResponse)?;

    match (response.ok, response.token) {
        (true, Some(token)) if !token.is_empty() => Ok(token),
        _ => Err(ConnectionManagerError::InvalidRegisterResponse),
    }
}

fn next_reconnect_delay(attempt: u32) -> Duration {
    if attempt == 0 {
        return Duration::ZERO;
    }

    let base = RECONNECT_BASE_DELAY.as_millis() as u64;
    let max = RECONNECT_MAX_DELAY.as_millis() as u64;
    let delay = base * 2_u64.pow(attempt.saturating_sub(1));
    let capped = delay.min(max);
    let jitter = rand::random::<u64>() % (capped / 4 + 1);

    Duration::from_millis(capped + jitter)
}

#[cfg(test)]
fn lockfile_event_action(event: &LockfileEvent) -> &'static str {
    match event {
        LockfileEvent::Appeared(_) | LockfileEvent::Changed(_) => "connect",
        LockfileEvent::Disappeared => "close",
    }
}

fn trim_trailing_slash(url: &str) -> &str {
    url.trim_end_matches('/')
}

fn default_hub_http_url() -> String {
    hub_http_url_or_default(std::env::var(HUB_HTTP_URL_ENV).ok())
}

fn hub_http_url_or_default(value: Option<String>) -> String {
    value.unwrap_or_else(|| DEFAULT_HUB_HTTP_URL.to_string())
}

const DEFAULT_LOOM_WEB_URL: &str = "http://localhost:5176";
const LOOM_WEB_URL_ENV: &str = "LOOM_WEB_URL";

fn default_loom_web_url() -> String {
    std::env::var(LOOM_WEB_URL_ENV).unwrap_or_else(|_| DEFAULT_LOOM_WEB_URL.to_string())
}

fn show_connected_notification(host: &dyn Host) {
    let language = host.language();
    host.notify(
        &text(language, "app-name"),
        &text(language, "notify-connected"),
    );
}

#[cfg(test)]
mod tests {
    use futures::StreamExt;
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };
    use tokio_tungstenite::accept_async;

    use super::*;
    use crate::{
        host::tests::{Recorder, Seen},
        mobile::session::tests::with_test_devices,
        registration::tests::{CleanInstall, Relay, STORAGE},
    };

    const SOON: Duration = Duration::from_secs(5);

    async fn next(seen: &mut mpsc::UnboundedReceiver<Seen>) -> Option<Seen> {
        tokio::time::timeout(SOON, seen.recv())
            .await
            .expect("nothing happened")
    }

    fn emitted(event: &str, payload: Value) -> Option<Seen> {
        Some(Seen::Emitted(event.into(), payload))
    }

    fn connection(relay: &str, error: Option<&str>) -> Option<Seen> {
        let state =
            json!({ "relay": relay, "lcu": "connected", "error": error, "reconnect_attempt": 0 });
        emitted("connection-state-changed", json!({ "state": state }))
    }

    /// A relay's socket for one connection after another, each until `hang_up`
    async fn hub(hang_up: Arc<tokio::sync::Notify>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}/conduit", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let mut socket = accept_async(stream).await.unwrap();
                tokio::select! {
                    () = hang_up.notified() => {}
                    () = async { while socket.next().await.is_some() {} } => {}
                }
            }
        });

        url
    }

    /// All it does with no app: only what it tells the host counts
    #[test]
    fn it_connects_without_an_app_and_tells_its_host_in_order() {
        with_test_devices(async {
            let _storage = STORAGE.lock().await;
            let _install = CleanInstall::new();
            let relay = Relay::start().await;
            let hang_up = Arc::new(tokio::sync::Notify::new());
            let (host, mut seen) = Recorder::new();
            let manager = ConnectionManager::with_urls(
                host,
                Approvals::default(),
                relay.url.clone(),
                hub(hang_up.clone()).await,
                "https://loom.example",
            );
            let code = |code| emitted("access-code-changed", json!({ "code": code }));

            manager.ensure_registered_access_code().await.unwrap();
            assert_eq!(
                next(&mut seen).await,
                emitted("access-code-generating", json!({ "generating": true }))
            );
            assert_eq!(next(&mut seen).await, code("000001"));

            // The notification comes with the first connection to a client, and not with the ones after it drops
            for is_first in [true, false] {
                let http = Arc::new(LcuHttpClient::new(lockfile_info()).unwrap());
                let live = Arc::new(LiveClientHttpClient::new().unwrap());
                manager.connect_to_rift(http, live).await.unwrap();
                assert_eq!(next(&mut seen).await, code("000001"));
                if is_first {
                    let Some(Seen::Notified(title, body)) = next(&mut seen).await else {
                        panic!("it connected without a notification");
                    };
                    assert_eq!(title, "Sho'ma Conduit");
                    assert!(body.starts_with("Connected to League."), "{body}");
                }
                assert_eq!(next(&mut seen).await, connection("connected", None));

                hang_up.notify_one();
                assert_eq!(
                    next(&mut seen).await,
                    connection("waiting", Some("relay_unreachable"))
                );
            }

            manager.revoke_device("phone").await.unwrap();
            assert_eq!(
                next(&mut seen).await,
                emitted("approved-devices-changed", Value::Null)
            );

            // Once its connections are gone nothing keeps the host
            drop(manager);
            assert_eq!(next(&mut seen).await, None);
        });
    }

    /// The window reads the list as it hears that it changed
    #[test]
    fn a_revocation_is_stored_before_anyone_hears_of_it() {
        struct Reader(mpsc::UnboundedSender<bool>);
        impl Host for Reader {
            fn emit(&self, event: &str, _: Value) -> crate::host::Result {
                assert_eq!(event, "approved-devices-changed");
                let _ = self.0.send(persistence::is_device_approved("phone"));
                Ok(())
            }
            fn notify(&self, _: &str, _: &str) {}
            fn approval_coming(&self) {}
            fn send_approval(&self, _: &str, _: Value) {}
            fn approval_over(&self) {}
        }

        with_test_devices(async {
            let dir = tempfile::tempdir().unwrap();
            persistence::set_device_path_override(Some(dir.path().join("devices")));
            persistence::approve_device("phone", "iPhone", "Safari").unwrap();
            let (sender, mut heard) = mpsc::unbounded_channel();
            let url = "http://127.0.0.1:0";
            let manager =
                ConnectionManager::with_urls(Reader(sender), Approvals::default(), url, url, url);

            manager.revoke_device("phone").await.unwrap();
            assert_eq!(heard.try_recv(), Ok(false));
        });
    }

    /// The window before the notification, and the notification before the request, whatever its end
    #[tokio::test(start_paused = true)]
    async fn a_device_asks_through_the_host_until_its_request_is_over() {
        let (host, mut seen) = Recorder::new();
        let approvals = Approvals::default();
        let url = "http://127.0.0.1:0";
        let manager = ConnectionManager::with_urls(host, approvals.clone(), url, url, url);
        let requested = |seen: &mut mpsc::UnboundedReceiver<Seen>| {
            assert_eq!(seen.try_recv(), Ok(Seen::Coming));
            let title = "Sho'ma - Device Connection".to_string();
            let body = "Device 'iPhone' (Safari) wants to connect.".to_string();
            assert_eq!(seen.try_recv(), Ok(Seen::Notified(title, body)));
            let Ok(Seen::Approval(event, request)) = seen.try_recv() else {
                panic!("nobody was asked");
            };
            assert_eq!(event, approvals::REQUESTED);
            assert_eq!(
                (&request["device"], &request["browser"]),
                (&json!("iPhone"), &json!("Safari"))
            );
            request["approvalId"].as_str().unwrap().to_string()
        };
        let expired = |id: String| Ok(Seen::Approval(approvals::EXPIRED.into(), id.into()));

        for approved in [true, false] {
            let mut request = Box::pin(manager.request_device_approval("iPhone", "Safari"));
            assert!(futures::poll!(&mut request).is_pending());
            assert!(approvals.resolve(&requested(&mut seen), approved));
            assert_eq!(request.await, approved);
            assert_eq!(seen.try_recv(), Ok(Seen::Over));
        }

        // Nobody answers
        assert!(!manager.request_device_approval("iPhone", "Safari").await);
        let id = requested(&mut seen);
        assert_eq!(seen.try_recv(), expired(id));
        assert_eq!(seen.try_recv(), Ok(Seen::Over));

        // The phone goes
        let mut request = Box::pin(manager.request_device_approval("iPhone", "Safari"));
        assert!(futures::poll!(&mut request).is_pending());
        drop(request);
        let id = requested(&mut seen);
        assert_eq!(seen.try_recv(), expired(id));
        assert_eq!(seen.try_recv(), Ok(Seen::Over));

        // An update is being installed: the user hears of nothing
        let _closed = approvals.close().await;
        assert!(!manager.request_device_approval("iPhone", "Safari").await);
        assert_eq!(seen.try_recv(), Ok(Seen::Over));
        assert!(seen.try_recv().is_err());
    }

    #[test]
    fn reconnect_delay_exponential_backoff() {
        assert_eq!(next_reconnect_delay(0), Duration::ZERO);

        for _ in 0..20 {
            let d1 = next_reconnect_delay(1);
            assert!(d1 >= Duration::from_secs(5) && d1 <= Duration::from_secs(7));

            let d2 = next_reconnect_delay(2);
            assert!(d2 >= Duration::from_secs(10) && d2 <= Duration::from_secs(13));

            let d3 = next_reconnect_delay(3);
            assert!(d3 >= Duration::from_secs(20) && d3 <= Duration::from_secs(25));

            let d4 = next_reconnect_delay(4);
            assert!(d4 >= Duration::from_secs(40) && d4 <= Duration::from_secs(50));

            let d5 = next_reconnect_delay(5);
            assert!(d5 >= Duration::from_secs(60) && d5 <= Duration::from_secs(75));

            let d6 = next_reconnect_delay(6);
            assert!(d6 >= Duration::from_secs(60) && d6 <= Duration::from_secs(75));
        }
    }

    #[test]
    fn events_of_a_replaced_connection_change_nothing() {
        let mut state = ConnectionState::default();
        let old = state.open_connection();
        state.close_connection();
        let current = state.open_connection();
        state.conduit.relay = RelayState::Connected;
        let connected = state.status();

        for event in [
            LifecycleEvent::Disconnected,
            LifecycleEvent::PeerOpened("phone".into()),
            LifecycleEvent::PeerClosed("phone".into()),
            LifecycleEvent::Error(crate::protocol::RiftErrorPayload {
                code: "server_error".into(),
                message: None,
            }),
        ] {
            assert!(!state.apply(old, &event), "{event:?}");
            assert_eq!(state.status(), connected, "{event:?}");
        }
        assert_eq!(state.connection, Some(current));
    }

    #[test]
    fn a_dropped_connection_only_counts_once() {
        let mut state = ConnectionState::default();
        let connection = state.open_connection();
        state.conduit.relay = RelayState::Connected;

        assert!(state.apply(connection, &LifecycleEvent::Disconnected));
        assert_eq!(state.conduit.relay, RelayState::Waiting);
        assert_eq!(
            state.conduit.error,
            Some(ConduitErrorCode::RelayUnreachable)
        );
        assert!(!state.apply(connection, &LifecycleEvent::PeerOpened("phone".into())));
        assert_eq!(state.conduit.relay, RelayState::Waiting);
    }

    #[test]
    fn a_reconnection_already_sent_counts_only_while_it_is_the_scheduled_one() {
        let mut state = ConnectionState::default();
        assert_eq!(state.begin_reconnect(), None, "there is no client");

        // The client changes with the event in the queue, and connects
        state.current_lockfile = Some(lockfile_info());
        let queued = state.begin_reconnect().unwrap();
        state.cancel_reconnect();
        let connection = state.open_connection();
        assert!(state.take_reconnect(queued).is_none());
        assert_eq!(state.connection, Some(connection));

        // A later one doesn't bring an earlier one back
        let replaced = state.begin_reconnect().unwrap();
        let current = state.begin_reconnect().unwrap();
        assert!(state.take_reconnect(replaced).is_none());
        assert!(state.take_reconnect(current).is_some());
        assert!(state.take_reconnect(current).is_none(), "it ran twice");

        // Asked for while a connection was on its way, which then opened
        let during = state.begin_reconnect().unwrap();
        state.open_connection();
        assert!(state.take_reconnect(during).is_none());
    }

    #[tokio::test]
    async fn a_failed_check_tells_nothing_of_its_url() {
        // Nobody answers there once the listener goes
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        drop(listener);

        let error = check_jwt_with_client(&Client::new(), &url, "synthetic-token")
            .await
            .unwrap_err();

        assert!(matches!(error, ConnectionManagerError::RiftHttp(_)));
        for text in [error.to_string(), format!("{error:?}")] {
            assert!(!text.contains("synthetic-token"), "{text}");
            assert!(!text.contains("/check"), "{text}");
        }
    }

    #[test]
    fn hub_http_url_uses_env_value_when_present() {
        assert_eq!(
            hub_http_url_or_default(Some("http://172.25.208.230:51001".to_string())),
            "http://172.25.208.230:51001"
        );
    }

    #[test]
    fn hub_http_url_defaults_to_localhost() {
        assert_eq!(hub_http_url_or_default(None), DEFAULT_HUB_HTTP_URL);
    }

    #[test]
    fn lockfile_events_map_to_connection_actions() {
        let info = lockfile_info();
        assert_eq!(
            lockfile_event_action(&LockfileEvent::Appeared(info.clone())),
            "connect"
        );
        assert_eq!(
            lockfile_event_action(&LockfileEvent::Changed(info)),
            "connect"
        );
        assert_eq!(lockfile_event_action(&LockfileEvent::Disappeared), "close");
    }

    #[tokio::test]
    async fn jwt_validation_reads_true_response() {
        let server =
            MockHttpServer::spawn("HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\ntrue").await;

        let valid = check_jwt_with_client(&Client::new(), &server.url(), "jwt-token")
            .await
            .unwrap();

        assert!(valid);
        assert!(server
            .request()
            .await
            .contains("GET /check?token=jwt-token HTTP/1.1"));
    }

    #[tokio::test]
    async fn jwt_validation_treats_false_response_as_invalid() {
        let server =
            MockHttpServer::spawn("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nfalse").await;

        let valid = check_jwt_with_client(&Client::new(), &server.url(), "expired")
            .await
            .unwrap();

        assert!(!valid);
        assert!(server
            .request()
            .await
            .contains("GET /check?token=expired HTTP/1.1"));
    }

    #[tokio::test]
    async fn register_jwt_posts_public_key_and_returns_token() {
        let server = MockHttpServer::spawn(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 25\r\n\r\n{\"ok\":true,\"token\":\"jwt\"}",
        )
        .await;

        let token = register_jwt_with_client(&Client::new(), &server.url(), "public-key")
            .await
            .unwrap();

        let request = server.request().await;
        assert_eq!(token, "jwt");
        assert!(request.contains("POST /register HTTP/1.1"));
        assert!(request.contains(r#"{"pubkey":"public-key"}"#));
    }

    fn lockfile_info() -> LockfileInfo {
        LockfileInfo {
            name: "LeagueClient".to_string(),
            pid: 1234,
            port: 2999,
            password: "secret".to_string(),
            protocol: "https".to_string(),
        }
    }

    struct MockHttpServer {
        address: std::net::SocketAddr,
        request_rx: mpsc::UnboundedReceiver<String>,
    }

    impl MockHttpServer {
        async fn spawn(response: &'static str) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let (request_tx, request_rx) = mpsc::unbounded_channel();

            tokio::spawn(async move {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buffer = vec![0_u8; 4096];
                let bytes = socket.read(&mut buffer).await.unwrap();
                let request = String::from_utf8_lossy(&buffer[..bytes]).to_string();
                let _ = request_tx.send(request);
                socket.write_all(response.as_bytes()).await.unwrap();
            });

            Self {
                address,
                request_rx,
            }
        }

        fn url(&self) -> String {
            format!("http://{}", self.address)
        }

        async fn request(mut self) -> String {
            self.request_rx.recv().await.unwrap()
        }
    }
}
