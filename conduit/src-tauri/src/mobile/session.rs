use std::{
    collections::HashMap,
    future::Future,
    pin::Pin,
    sync::{Arc, Mutex},
};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use regex::Regex;
use reqwest::Method;
use rsa::PrivateKey;
use serde::Deserialize;
use serde_json::{json, Value};
use thiserror::Error;
use tokio::sync::watch;

use crate::{
    approvals::Approvals,
    crypto::{decrypt_aes, decrypt_rsa, encrypt_aes},
    lcu::{
        http::{LcuHttpClient, LcuHttpError},
        websocket::{LcuEvent, LcuEventType},
    },
    live_client::http::{LiveClientHttpClient, LiveClientHttpError},
    persistence,
    protocol::{MobileFrame, MobileOpcode},
    rift::hub::{PeerHandler, Wait},
};

pub type SendMobileMessage = Arc<dyn Fn(Value) + Send + Sync>;
pub type DeviceApprovalFuture = Pin<Box<dyn Future<Output = bool> + Send>>;
pub type DeviceApprovalCallback = Arc<dyn Fn(&str, &str) -> DeviceApprovalFuture + Send + Sync>;
pub type MobileHttpFuture<'a> =
    Pin<Box<dyn Future<Output = Result<MobileHttpResponse>> + Send + 'a>>;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MobileHttpResponse {
    pub status_code: u16,
    pub body: Value,
}

pub trait MobileHttpClient: Send + Sync {
    fn request<'a>(
        &'a self,
        method: &'a str,
        path: &'a str,
        body: Option<Value>,
    ) -> MobileHttpFuture<'a>;
}

#[derive(Debug, Error)]
pub enum MobileSessionError {
    #[error("invalid mobile frame")]
    InvalidFrame,
    #[error("invalid mobile payload")]
    InvalidPayload,
    #[error("invalid regex subscription: {0}")]
    InvalidRegex(#[from] regex::Error),
    #[error("LCU request failed: {0}")]
    Lcu(#[from] LcuHttpError),
    #[error("Live Client request failed: {0}")]
    LiveClient(#[from] LiveClientHttpError),
    #[error("failed to persist device approval: {0}")]
    Persistence(#[from] persistence::PersistenceError),
}

pub type Result<T> = std::result::Result<T, MobileSessionError>;

pub struct MobileSession {
    rsa_private_key: PrivateKey,
    http_client: Arc<dyn MobileHttpClient>,
    live_client: Option<Arc<dyn MobileHttpClient>>,
    send: SendMobileMessage,
    is_device_approved: Arc<dyn Fn(&str) -> bool + Send + Sync>,
    approval_callback: DeviceApprovalCallback,
    approvals: Approvals,
    device_approved: Arc<dyn Fn() + Send + Sync>,
    aes_key: Arc<Mutex<Option<Vec<u8>>>>,
    observed_paths: Arc<Mutex<HashMap<String, Regex>>>,
    device_identity: Arc<Mutex<Option<String>>>,
}

#[derive(Deserialize)]
struct SecretPayload {
    secret: String,
    identity: String,
    device: String,
    browser: String,
}

impl MobileSession {
    pub fn new(
        rsa_private_key: PrivateKey,
        http_client: LcuHttpClient,
        send: SendMobileMessage,
    ) -> Self {
        Self::with_http_client(rsa_private_key, Arc::new(http_client), send)
    }

    pub fn with_http_client(
        rsa_private_key: PrivateKey,
        http_client: Arc<dyn MobileHttpClient>,
        send: SendMobileMessage,
    ) -> Self {
        Self::with_approval_callback(rsa_private_key, http_client, None, send, |_, _| Box::pin(async { false }))
    }

    pub fn with_approval_callback(
        rsa_private_key: PrivateKey,
        http_client: Arc<dyn MobileHttpClient>,
        live_client: Option<Arc<dyn MobileHttpClient>>,
        send: SendMobileMessage,
        approval_callback: impl Fn(&str, &str) -> DeviceApprovalFuture + Send + Sync + 'static,
    ) -> Self {
        Self::with_approval_checker(
            rsa_private_key,
            http_client,
            live_client,
            send,
            |identity| persistence::is_device_approved(identity),
        )
        .with_device_approval_callback(Arc::new(approval_callback))
    }

    pub fn with_approval_checker(
        rsa_private_key: PrivateKey,
        http_client: Arc<dyn MobileHttpClient>,
        live_client: Option<Arc<dyn MobileHttpClient>>,
        send: SendMobileMessage,
        is_device_approved: impl Fn(&str) -> bool + Send + Sync + 'static,
    ) -> Self {
        Self {
            rsa_private_key,
            http_client,
            live_client,
            send,
            is_device_approved: Arc::new(is_device_approved),
            approval_callback: Arc::new(|_, _| Box::pin(async { false })),
            approvals: Approvals::default(),
            device_approved: Arc::new(|| {}),
            aes_key: Arc::new(Mutex::new(None)),
            observed_paths: Arc::new(Mutex::new(HashMap::new())),
            device_identity: Arc::new(Mutex::new(None)),
        }
    }

    fn with_device_approval_callback(mut self, approval_callback: DeviceApprovalCallback) -> Self {
        self.approval_callback = approval_callback;
        self
    }

    /// Pairs only while `approvals` aren't closed
    pub fn with_approvals(mut self, approvals: Approvals) -> Self {
        self.approvals = approvals;
        self
    }

    /// Runs `device_approved` once a newly approved device is stored
    pub fn on_device_approved(
        mut self,
        device_approved: impl Fn() + Send + Sync + 'static,
    ) -> Self {
        self.device_approved = Arc::new(device_approved);
        self
    }

    pub async fn handle_mobile_payload(&self, payload: Value) -> Result<()> {
        self.handle_payload(payload, watch::channel(Wait::Allowed).1)
            .await
    }

    async fn handle_payload(&self, payload: Value, wait: watch::Receiver<Wait>) -> Result<()> {
        let frame = self.decode_mobile_frame(payload)?;
        self.handle_mobile_frame(frame, wait).await
    }

    pub fn handle_lcu_event(&self, event: LcuEvent) {
        if !self.matches_observed_path(&event.path) {
            return;
        }

        let status = match event.event_type {
            LcuEventType::Create | LcuEventType::Update => 200,
            LcuEventType::Delete => 404,
            LcuEventType::Other(_) => return,
        };
        let data = if status == 404 {
            Value::Null
        } else {
            event.data.unwrap_or(Value::Null)
        };

        self.send_encrypted_frame(MobileFrame::new(
            MobileOpcode::Update,
            vec![json!(event.path), json!(status), data],
        ));
    }

    pub fn is_observing(&self, path: &str) -> bool {
        self.observed_paths.lock().unwrap().contains_key(path)
    }

    async fn handle_mobile_frame(
        &self,
        frame: MobileFrame,
        wait: watch::Receiver<Wait>,
    ) -> Result<()> {
        match frame.opcode {
            MobileOpcode::Secret => self.handle_secret(&frame.args, wait).await,
            MobileOpcode::Subscribe => self.handle_subscribe(&frame.args),
            MobileOpcode::Unsubscribe => self.handle_unsubscribe(&frame.args),
            MobileOpcode::Request => self.handle_request(&frame.args),
            MobileOpcode::Version => {
                self.send_encrypted_frame(MobileFrame::new(
                    MobileOpcode::VersionResponse,
                    vec![json!("0.1.0"), json!(machine_name())],
                ));
                Ok(())
            }
            _ => Ok(()),
        }
    }

    async fn handle_secret(&self, args: &[Value], wait: watch::Receiver<Wait>) -> Result<()> {
        tracing::info!("mobile session handling SECRET");
        let encrypted = args
            .first()
            .and_then(Value::as_str)
            .ok_or(MobileSessionError::InvalidFrame)?;
        let Some(secret_json) = decrypt_rsa(&self.rsa_private_key, encrypted) else {
            tracing::warn!("mobile session failed to decrypt SECRET");
            self.send_raw_frame(MobileFrame::new(
                MobileOpcode::SecretResponse,
                vec![json!(false)],
            ));
            return Ok(());
        };
        let payload: SecretPayload =
            serde_json::from_str(&secret_json).map_err(|_| MobileSessionError::InvalidPayload)?;

        let approved = {
            let _pairing = persistence::hold_revocations();
            let approved = (self.is_device_approved)(&payload.identity);
            if approved {
                self.take_identity(&payload.identity);
            }
            approved
        };
        // Until its answer is on its way
        let _asking;
        if !approved {
            let Some(pairing) = self.approvals.pair() else {
                tracing::info!(device = %payload.device, "device refused while an update installs");
                self.send_raw_frame(MobileFrame::new(
                    MobileOpcode::SecretResponse,
                    vec![json!(false)],
                ));
                return Ok(());
            };
            _asking = pairing;
            tracing::info!(device = %payload.device, browser = %payload.browser, "device approval requested");
            let approved = tokio::select! {
                biased;
                ended = end_of(wait) => {
                    if ended == Wait::Left {
                        tracing::info!(device = %payload.device, "device left before an answer");
                        return Ok(());
                    }
                    tracing::warn!(device = %payload.device, "device approval cancelled: too many messages wait behind it");
                    false
                }
                approved = (self.approval_callback)(&payload.device, &payload.browser) => approved,
            };
            if !approved {
                tracing::info!(device = %payload.device, "device not approved");
                self.send_raw_frame(MobileFrame::new(
                    MobileOpcode::SecretResponse,
                    vec![json!(false)],
                ));
                return Ok(());
            }

            let stored = {
                let _pairing = persistence::hold_revocations();
                persistence::approve_device(&payload.identity, &payload.device, &payload.browser)
                    .inspect(|()| self.take_identity(&payload.identity))
            };
            if let Err(error) = stored {
                tracing::error!(identity = %payload.identity, "failed to persist device approval: {error}");
                self.send_raw_frame(MobileFrame::new(
                    MobileOpcode::SecretResponse,
                    vec![json!(false)],
                ));
                return Err(error.into());
            }
            tracing::info!(identity = %payload.identity, "device approved and persisted");
            (self.device_approved)();
        }

        let key = STANDARD
            .decode(payload.secret)
            .map_err(|_| MobileSessionError::InvalidPayload)?;
        tracing::info!("mobile session sending SECRET_RESPONSE true");
        self.send_raw_frame(MobileFrame::new(
            MobileOpcode::SecretResponse,
            vec![json!(true)],
        ));
        tracing::info!("mobile session AES key set");
        *self.aes_key.lock().unwrap() = Some(key);

        Ok(())
    }

    /// From here on, revoking the device ends this session
    fn take_identity(&self, identity: &str) {
        *self.device_identity.lock().unwrap() = Some(identity.to_string());
    }

    fn handle_subscribe(&self, args: &[Value]) -> Result<()> {
        let path = args
            .first()
            .and_then(Value::as_str)
            .ok_or(MobileSessionError::InvalidFrame)?;
        let regex = Regex::new(path)?;
        self.observed_paths
            .lock()
            .unwrap()
            .entry(path.to_string())
            .or_insert(regex);
        Ok(())
    }

    fn handle_unsubscribe(&self, args: &[Value]) -> Result<()> {
        let path = args
            .first()
            .and_then(Value::as_str)
            .ok_or(MobileSessionError::InvalidFrame)?;
        self.observed_paths.lock().unwrap().remove(path);
        Ok(())
    }

    fn handle_request(&self, args: &[Value]) -> Result<()> {
        let id = args
            .first()
            .cloned()
            .ok_or(MobileSessionError::InvalidFrame)?;
        let path = args
            .get(1)
            .and_then(Value::as_str)
            .ok_or(MobileSessionError::InvalidFrame)?
            .to_string();
        let method = args
            .get(2)
            .and_then(Value::as_str)
            .ok_or(MobileSessionError::InvalidFrame)?
            .to_string();
        let body = args.get(3).cloned();
        let http_client = if path.starts_with("/liveclientdata/") {
            self.live_client
                .as_ref()
                .map(Arc::clone)
                .unwrap_or_else(|| Arc::clone(&self.http_client))
        } else {
            Arc::clone(&self.http_client)
        };
        let send = Arc::clone(&self.send);
        let aes_key = Arc::clone(&self.aes_key);

        tokio::spawn(async move {
            if let Ok(response) = http_client.request(&method, &path, body).await {
                send_encrypted_frame_with(
                    &send,
                    &aes_key,
                    MobileFrame::new(
                        MobileOpcode::Response,
                        vec![id, json!(response.status_code), response.body],
                    ),
                );
            }
        });

        Ok(())
    }

    fn decode_mobile_frame(&self, payload: Value) -> Result<MobileFrame> {
        let payload = match payload {
            Value::String(encrypted) => {
                let key = self
                    .aes_key
                    .lock()
                    .unwrap()
                    .clone()
                    .ok_or(MobileSessionError::InvalidPayload)?;
                let decrypted = decrypt_aes(&key, &encrypted)
                    .map_err(|_| MobileSessionError::InvalidPayload)?;
                serde_json::from_str(&decrypted).map_err(|_| MobileSessionError::InvalidPayload)?
            }
            other => other,
        };

        serde_json::from_value(payload).map_err(|_| MobileSessionError::InvalidFrame)
    }

    fn matches_observed_path(&self, path: &str) -> bool {
        self.observed_paths
            .lock()
            .unwrap()
            .values()
            .any(|regex| regex.is_match(path))
    }

    fn send_raw_frame(&self, frame: MobileFrame) {
        if let Ok(payload) = serde_json::to_value(&frame) {
            tracing::info!(opcode = ?frame.opcode, payload_len = payload.to_string().len(), "mobile session send_raw_frame");
            (self.send)(payload);
        } else {
            tracing::error!("mobile session failed to serialize frame");
        }
    }

    fn send_encrypted_frame(&self, frame: MobileFrame) {
        send_encrypted_frame_with(&self.send, &self.aes_key, frame);
    }
}

impl PeerHandler for MobileSession {
    fn handle_message(
        &self,
        payload: Value,
        wait: watch::Receiver<Wait>,
    ) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
        Box::pin(async move {
            if *wait.borrow() == Wait::Left && self.aes_key.lock().unwrap().is_none() {
                tracing::info!(
                    "mobile session dropped a message of a phone that left before pairing"
                );
                return;
            }
            let _ = self.handle_payload(payload, wait).await;
        })
    }

    fn identity(&self) -> Option<String> {
        self.device_identity.lock().unwrap().clone()
    }

    // Only a paired phone hears it: before the handshake there's no key to encrypt it with
    fn on_client_closed(&self) {
        if self.aes_key.lock().unwrap().is_some() {
            self.send_encrypted_frame(MobileFrame::new(MobileOpcode::ClientClosed, Vec::new()));
        }
    }
}

/// Why the message can't wait for the user any longer, once it can't
async fn end_of(mut wait: watch::Receiver<Wait>) -> Wait {
    let ended = wait.wait_for(|wait| *wait != Wait::Allowed).await;
    if let Ok(ended) = ended.map(|wait| *wait) {
        return ended;
    }
    std::future::pending().await
}

fn send_encrypted_frame_with(
    send: &SendMobileMessage,
    aes_key: &Mutex<Option<Vec<u8>>>,
    frame: MobileFrame,
) {
    let Ok(payload) = serde_json::to_string(&frame) else {
        return;
    };
    let Some(key) = aes_key.lock().unwrap().clone() else {
        if let Ok(payload) = serde_json::to_value(frame) {
            send(payload);
        }
        return;
    };

    if let Ok(encrypted) = encrypt_aes(&key, &payload) {
        send(Value::String(encrypted));
    }
}

impl MobileHttpClient for LcuHttpClient {
    fn request<'a>(
        &'a self,
        method: &'a str,
        path: &'a str,
        body: Option<Value>,
    ) -> MobileHttpFuture<'a> {
        Box::pin(async move {
            let method = method
                .parse::<Method>()
                .map_err(|_| MobileSessionError::InvalidPayload)?;
            let response = self.request(method, path, body).await?;
            let status_code = response.status().as_u16();
            let text = response.text().await.map_err(LcuHttpError::Request)?;
            let body = parse_response_body(&text);

            Ok(MobileHttpResponse { status_code, body })
        })
    }
}

impl MobileHttpClient for LiveClientHttpClient {
    fn request<'a>(
        &'a self,
        method: &'a str,
        path: &'a str,
        body: Option<Value>,
    ) -> MobileHttpFuture<'a> {
        Box::pin(async move {
            let method = method
                .parse::<Method>()
                .map_err(|_| MobileSessionError::InvalidPayload)?;
            let response = self.request(method, path, body).await?;
            let status_code = response.status().as_u16();
            let text = response
                .text()
                .await
                .map_err(LiveClientHttpError::Request)?;
            let body = parse_response_body(&text);

            Ok(MobileHttpResponse { status_code, body })
        })
    }
}

fn parse_response_body(text: &str) -> Value {
    if text.is_empty() {
        Value::Null
    } else {
        serde_json::from_str(text).unwrap_or_else(|_| Value::String(text.to_string()))
    }
}

fn machine_name() -> String {
    whoami::hostname().unwrap_or_else(|_| std::env::consts::OS.to_string())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::rift::hub::{LifecycleEvent, PeerHandlerFactory, RiftHubClient};
    use futures::{FutureExt, SinkExt, StreamExt};
    use rsa::{Oaep, PublicKey};
    use sha1::Sha1;
    use std::fs;
    use tokio::sync::mpsc;
    use tokio_tungstenite::tungstenite::Message;

    #[derive(Clone)]
    struct MockHttpClient {
        response: MobileHttpResponse,
        captured: Arc<Mutex<Vec<(String, String, Option<Value>)>>>,
    }

    impl MobileHttpClient for MockHttpClient {
        fn request<'a>(
            &'a self,
            method: &'a str,
            path: &'a str,
            body: Option<Value>,
        ) -> MobileHttpFuture<'a> {
            self.captured
                .lock()
                .unwrap()
                .push((method.to_string(), path.to_string(), body));
            let response = self.response.clone();
            Box::pin(async move { Ok(response) })
        }
    }

    /// Runs `test` as `tokio::test` does, with the devices file for itself
    pub(crate) fn with_test_devices(test: impl Future<Output = ()>) {
        let _guard = persistence::device_path_test_guard();
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(test);
    }

    #[tokio::test]
    async fn secret_handshake_with_approved_device_sets_key_and_accepts() {
        let (session, sent, private_key, aes_key) = session_with_approval(true);
        let secret = encrypted_secret(&private_key, &aes_key, "device-1");

        session
            .handle_mobile_payload(json!([1, secret]))
            .await
            .expect("handshake should succeed");

        assert_eq!(sent.lock().unwrap().as_slice(), &[json!([2, true])]);
        assert_eq!(*session.aes_key.lock().unwrap(), Some(aes_key));
    }

    #[tokio::test]
    async fn secret_handshake_with_rejected_device_fails_without_key() {
        let (session, sent, private_key, aes_key) = session_with_approval(false);
        let secret = encrypted_secret(&private_key, &aes_key, "device-1");

        session
            .handle_mobile_payload(json!([1, secret]))
            .await
            .expect("rejected handshake should be handled");

        assert_eq!(sent.lock().unwrap().as_slice(), &[json!([2, false])]);
        assert_eq!(*session.aes_key.lock().unwrap(), None);
    }

    #[tokio::test]
    async fn secret_handshake_calls_approval_callback_and_persists_approved_device() {
        let _guard = persistence::device_path_test_guard();
        let temp_dir = std::env::temp_dir().join(format!(
            "mimic-session-approval-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("system clock should be after epoch")
                .as_nanos()
        ));
        persistence::set_device_path_override(Some(temp_dir.join("Shoma").join("devices")));
        let approvals = Arc::new(Mutex::new(Vec::new()));
        let approvals_clone = Arc::clone(&approvals);
        let (session, sent, private_key, aes_key) = session_with_handlers(
            Arc::new(MockHttpClient {
                response: MobileHttpResponse {
                    status_code: 201,
                    body: json!({"ok": true}),
                },
                captured: Arc::new(Mutex::new(Vec::new())),
            }),
            |_| false,
            move |device, browser| {
                approvals_clone
                    .lock()
                    .unwrap()
                    .push((device.to_string(), browser.to_string()));
                Box::pin(async move { true })
            },
        );
        let secret = encrypted_secret(&private_key, &aes_key, "device-approval");

        session
            .handle_mobile_payload(json!([1, secret]))
            .await
            .expect("approved handshake should succeed");

        assert_eq!(sent.lock().unwrap().as_slice(), &[json!([2, true])]);
        assert_eq!(
            approvals.lock().unwrap().as_slice(),
            &[("Pixel".to_string(), "Firefox".to_string())]
        );
        assert!(persistence::is_device_approved("device-approval"));

        persistence::set_device_path_override(None);
        fs::remove_dir_all(temp_dir).expect("temporary devices directory should be removed");
    }

    #[test]
    fn a_revoked_device_has_to_ask_again() {
        with_test_devices(async {
            let temp_dir =
                std::env::temp_dir().join(format!("shoma-revoked-{}", uuid::Uuid::new_v4()));
            persistence::set_device_path_override(Some(temp_dir.join("devices")));
            let asked = Arc::new(Mutex::new(Vec::new()));
            // Whether the phone got in
            let pair = |identity: &'static str, approved: bool| {
                let asked = Arc::clone(&asked);
                async move {
                    let (session, sent, private_key, aes_key) = session_with_handlers(
                        Arc::new(MockHttpClient {
                            response: MobileHttpResponse {
                                status_code: 200,
                                body: Value::Null,
                            },
                            captured: Arc::new(Mutex::new(Vec::new())),
                        }),
                        persistence::is_device_approved,
                        move |_, _| {
                            asked.lock().unwrap().push(identity);
                            Box::pin(async move { approved })
                        },
                    );
                    let secret = encrypted_secret(&private_key, &aes_key, identity);
                    let _ = session.handle_mobile_payload(json!([1, secret])).await;
                    let sent = sent.lock().unwrap().clone();
                    sent == [json!([2, true])]
                }
            };
            let asks = || std::mem::take(&mut *asked.lock().unwrap());

            assert!(pair("phone", true).await && pair("tablet", true).await);
            assert_eq!(asks(), ["phone", "tablet"]);
            assert!(pair("phone", false).await);
            assert!(asks().is_empty(), "an approved device was asked about");

            persistence::revoke_device("phone").unwrap();
            assert!(!pair("phone", false).await && pair("tablet", false).await);
            assert_eq!(asks(), ["phone"]);
            assert!(pair("phone", true).await && pair("phone", false).await);
            assert_eq!(asks(), ["phone"]);

            persistence::set_device_path_override(None);
            fs::remove_dir_all(temp_dir).unwrap();
        });
    }

    /// Revokes "phone" as the manager does
    fn revoke_phone(hub: &RiftHubClient) {
        persistence::revoke_device("phone").unwrap();
        futures::executor::block_on(hub.disconnect_peers(|identity| identity == "phone"));
    }

    #[test]
    fn a_device_revoked_while_it_pairs_is_left_without_permission_or_session() {
        for listed in [true, false] {
            with_test_devices(async {
                let dir =
                    std::env::temp_dir().join(format!("shoma-pairing-{}", uuid::Uuid::new_v4()));
                assert!(devices_in(&dir).is_empty());
                persistence::approve_device("other", "iPad", "Safari").unwrap();
                if listed {
                    persistence::approve_device("phone", "Pixel", "Firefox").unwrap();
                }

                let key = PrivateKey::new(&mut rand::rng(), 2048).unwrap();
                let hub = Arc::new(std::sync::OnceLock::<RiftHubClient>::new());
                let revoking = Arc::new(Mutex::new(None));
                let asked = Arc::new(Mutex::new(0));
                let (outbound, mut frames) = mpsc::unbounded_channel();
                let (session_key, sessions_hub) = (key.clone(), Arc::clone(&hub));
                let (sessions_revoking, sessions_asked) = (revoking.clone(), asked.clone());
                let factory: PeerHandlerFactory = Arc::new(move |_| {
                    let (checks_hub, stores_hub) = (sessions_hub.clone(), sessions_hub.clone());
                    let (revoking, asked) = (sessions_revoking.clone(), sessions_asked.clone());
                    Arc::new(
                        MobileSession::with_approval_checker(
                            session_key.clone(),
                            Arc::new(MockHttpClient {
                                response: MobileHttpResponse {
                                    status_code: 200,
                                    body: Value::Null,
                                },
                                captured: Arc::default(),
                            }),
                            None,
                            Arc::new(|_| {}),
                            move |identity| {
                                let approved = persistence::is_device_approved(identity);
                                if approved && identity == "phone" {
                                    // The user revokes it right after the look. It has all the time it needs, unless
                                    // the session holds it back
                                    let hub = checks_hub.clone();
                                    let (done, over) = std::sync::mpsc::channel();
                                    *revoking.lock().unwrap() =
                                        Some(std::thread::spawn(move || {
                                            revoke_phone(hub.get().unwrap());
                                            let _ = done.send(());
                                        }));
                                    let _ =
                                        over.recv_timeout(std::time::Duration::from_millis(500));
                                }
                                approved
                            },
                        )
                        .with_device_approval_callback(Arc::new(move |_, _| {
                            let mut asked = asked.lock().unwrap();
                            *asked += 1;
                            let approved = !listed && *asked == 1;
                            Box::pin(async move { approved })
                        }))
                        // It's stored, and the user revokes it at once
                        .on_device_approved(move || revoke_phone(stores_hub.get().unwrap())),
                    )
                });
                let hub =
                    hub.get_or_init(|| RiftHubClient::from_parts(outbound, factory, None, None));
                let pair = |peer: &'static str, identity: &'static str| {
                    let secret = encrypted_secret(&key, &[7; 32], identity);
                    async move {
                        for frame in [json!([1, peer]), json!([2, peer, [1, secret]])] {
                            let frame = serde_json::from_value(frame).unwrap();
                            hub.handle_frame(frame).await.unwrap();
                        }
                    }
                };

                pair("a", "other").await;
                pair("b", "phone").await;
                if let Some(revoking) = revoking.lock().unwrap().take() {
                    revoking.join().unwrap();
                }
                let ended = serde_json::to_value(frames.try_recv().expect("its session stays"));
                assert_eq!(ended.unwrap(), json!([10, "b"]), "listed: {listed}");
                assert!(frames.try_recv().is_err(), "another session ended");
                assert_eq!(devices_in(&dir), ["other"]);

                // It has to ask again
                let before = *asked.lock().unwrap();
                pair("c", "phone").await;
                assert_eq!(*asked.lock().unwrap(), before + 1);
                hub.disconnect_peers(|_| true).await;
                let mut left: Vec<_> = std::iter::from_fn(|| frames.try_recv().ok())
                    .map(|frame| frame.args[0].clone())
                    .collect();
                left.sort_by_key(Value::to_string);
                assert_eq!(left, ["a", "b"], "a refused phone has a session");

                persistence::set_device_path_override(None);
                fs::remove_dir_all(dir).unwrap();
            });
        }
    }

    #[test]
    fn the_device_list_changes_once_an_approved_device_is_stored() {
        with_test_devices(async {
            let temp_dir =
                std::env::temp_dir().join(format!("shoma-devices-{}", uuid::Uuid::new_v4()));
            let client = || {
                Arc::new(MockHttpClient {
                    response: MobileHttpResponse {
                        status_code: 200,
                        body: Value::Null,
                    },
                    captured: Arc::new(Mutex::new(Vec::new())),
                })
            };
            // Whether the device was in the list each time it changed
            let pair = |devices: std::path::PathBuf, approved: bool| async move {
                persistence::set_device_path_override(Some(devices));
                let (session, sent, private_key, aes_key) = session_with_handlers(
                    client(),
                    |_| false,
                    move |_, _| Box::pin(async move { approved }),
                );
                let changes = Arc::new(Mutex::new(Vec::new()));
                let seen = Arc::clone(&changes);
                let session = Arc::into_inner(session)
                    .unwrap()
                    .on_device_approved(move || {
                        seen.lock()
                            .unwrap()
                            .push(persistence::is_device_approved("phone"));
                    });
                let secret = encrypted_secret(&private_key, &aes_key, "phone");
                let _ = session.handle_mobile_payload(json!([1, secret])).await;
                let (changes, sent) = (
                    changes.lock().unwrap().clone(),
                    sent.lock().unwrap().clone(),
                );
                (changes, sent)
            };

            assert_eq!(
                pair(temp_dir.join("devices"), false).await,
                (vec![], vec![json!([2, false])])
            );
            assert_eq!(
                pair(temp_dir.join("devices"), true).await,
                (vec![true], vec![json!([2, true])])
            );
            // A directory where the file goes: it can't be stored
            assert_eq!(
                pair(temp_dir.clone(), true).await,
                (vec![], vec![json!([2, false])])
            );

            persistence::set_device_path_override(None);
            fs::remove_dir_all(temp_dir).expect("temporary devices directory should be removed");
        });
    }

    #[test]
    fn an_installation_waits_until_a_device_is_stored_and_answered_and_then_refuses_the_rest() {
        with_test_devices(async {
            let dir = std::env::temp_dir().join(format!("shoma-closes-{}", uuid::Uuid::new_v4()));
            assert!(devices_in(&dir).is_empty());
            let approvals = Approvals::default();
            let asked = Arc::new(Mutex::new(0));
            let key = PrivateKey::new(&mut rand::rng(), 2048).unwrap();
            // What it answers the phone, and whether an installation could have started at each step
            let pair = |identity: &'static str, approved: bool| {
                let steps = Arc::new(Mutex::new(Vec::new()));
                let step = |name: &'static str| {
                    let (steps, approvals) = (steps.clone(), approvals.clone());
                    move || {
                        let starts = approvals.close().now_or_never().is_some();
                        steps.lock().unwrap().push((name, starts));
                    }
                };
                let answers = Arc::new(Mutex::new(Vec::new()));
                let (sent, answering, storing) =
                    (answers.clone(), step("answered"), step("stored"));
                let (asks, asking) = (asked.clone(), step("asked"));
                let session = MobileSession::with_http_client(
                    key.clone(),
                    Arc::new(MockHttpClient {
                        response: MobileHttpResponse {
                            status_code: 200,
                            body: Value::Null,
                        },
                        captured: Arc::default(),
                    }),
                    Arc::new(move |payload| {
                        answering();
                        sent.lock().unwrap().push(payload);
                    }),
                )
                .with_device_approval_callback(Arc::new(move |_, _| {
                    *asks.lock().unwrap() += 1;
                    asking();
                    Box::pin(async move { approved })
                }))
                .with_approvals(approvals.clone())
                .on_device_approved(storing);
                let secret = encrypted_secret(&key, &[7; 32], identity);
                async move {
                    let _ = session.handle_mobile_payload(json!([1, secret])).await;
                    let answers = answers.lock().unwrap().clone();
                    let steps = steps.lock().unwrap().clone();
                    (answers, steps)
                }
            };
            let accepted = vec![json!([2, true])];
            let refused = vec![json!([2, false])];

            assert_eq!(
                pair("a", true).await,
                (
                    accepted.clone(),
                    vec![("asked", false), ("stored", false), ("answered", false)]
                )
            );
            assert_eq!(
                pair("b", false).await,
                (refused.clone(), vec![("asked", false), ("answered", false)])
            );

            let closed = approvals.close().now_or_never().expect("a pairing stays");
            assert_eq!(pair("b", true).await.0, refused);
            assert_eq!(*asked.lock().unwrap(), 2, "the user heard of it");
            assert_eq!(devices_in(&dir), ["a"]);
            // The one already approved asks for nothing
            assert_eq!(pair("a", false).await.0, accepted);

            // The installation failed
            drop(closed);
            assert_eq!(pair("b", true).await.0, accepted);
            assert_eq!(devices_in(&dir), ["a", "b"]);

            persistence::set_device_path_override(None);
            fs::remove_dir_all(dir).unwrap();
        });
    }

    /// A relay with one connection: it sends the frames it's told and drops the socket with the sender. Its `replies`
    /// are the frames the session sends to the phones. `null` closes the WebSocket, whose answer comes as `null` too, and
    /// keeps the socket open.
    async fn relay() -> (
        String,
        mpsc::UnboundedSender<Value>,
        mpsc::UnboundedReceiver<Value>,
    ) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}/conduit", listener.local_addr().unwrap());
        let (frames, mut frames_rx) = mpsc::unbounded_channel::<Value>();
        let (replies_tx, replies) = mpsc::unbounded_channel();
        tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
            loop {
                tokio::select! {
                    frame = frames_rx.recv() => {
                        let Some(frame) = frame else { return };
                        if frame.is_null() {
                            socket.send(Message::Close(None)).await.unwrap();
                            while !matches!(socket.next().await, Some(Ok(Message::Close(_)))) {}
                            let _ = replies_tx.send(Value::Null);
                            std::future::pending::<()>().await;
                        }
                        socket.send(Message::Text(frame.to_string().into())).await.unwrap();
                    }
                    Some(Ok(Message::Text(reply))) = socket.next() => {
                        let _ = replies_tx.send(serde_json::from_str(&reply).unwrap());
                    }
                }
            }
        });
        (url, frames, replies)
    }

    async fn next<T>(events: &mut mpsc::UnboundedReceiver<T>) -> T {
        tokio::time::timeout(std::time::Duration::from_secs(5), events.recv())
            .await
            .expect("nothing happened")
            .unwrap()
    }

    /// `(method, path, body)`
    type ClientRequest = (String, String, Option<Value>);

    /// Phones that ask to connect, through the hub, its sessions and the approvals
    struct Phones {
        approvals: Arc<Approvals>,
        /// The approvals as they change: `(event, id)`
        asked: mpsc::UnboundedReceiver<(&'static str, String)>,
        frames: mpsc::UnboundedSender<Value>,
        replies: mpsc::UnboundedReceiver<Value>,
        events: mpsc::UnboundedReceiver<LifecycleEvent>,
        requests: Arc<Mutex<Vec<ClientRequest>>>,
        key: PrivateKey,
        _hub: RiftHubClient,
    }

    impl Phones {
        async fn connect() -> Self {
            let (url, frames, replies) = relay().await;
            let key = PrivateKey::new(&mut rand::rng(), 2048).unwrap();
            let approvals = Arc::new(Approvals::default());
            let requests = Arc::new(Mutex::new(Vec::new()));
            let (asked_tx, asked) = mpsc::unbounded_channel();
            let (events_tx, events) = mpsc::unbounded_channel();
            let (outbound, mut outbound_rx) = mpsc::unbounded_channel::<(String, Value)>();
            let (session_key, waiting, captured) =
                (key.clone(), approvals.clone(), requests.clone());
            let factory: PeerHandlerFactory = Arc::new(move |peer| {
                let (peer, outbound) = (peer.to_string(), outbound.clone());
                let (waiting, asked) = (waiting.clone(), asked_tx.clone());
                Arc::new(
                    MobileSession::with_http_client(
                        session_key.clone(),
                        Arc::new(MockHttpClient {
                            response: MobileHttpResponse {
                                status_code: 200,
                                body: Value::Null,
                            },
                            captured: captured.clone(),
                        }),
                        Arc::new(move |payload| {
                            let _ = outbound.send((peer.clone(), payload));
                        }),
                    )
                    .with_device_approval_callback(Arc::new(move |_, _| {
                        let (waiting, asked) = (waiting.clone(), asked.clone());
                        Box::pin(async move {
                            waiting
                                .ask(
                                    std::time::Duration::from_secs(60),
                                    |id| asked.send(("requested", id.into())).unwrap(),
                                    |id| asked.send(("expired", id.into())).unwrap(),
                                )
                                .await
                        })
                    })),
                )
            });
            let hub = RiftHubClient::connect(url, "jwt", "key", factory, Some(events_tx))
                .await
                .unwrap();
            let writer = hub.clone();
            tokio::spawn(async move {
                while let Some((peer, payload)) = outbound_rx.recv().await {
                    let _ = writer.reply(peer, payload);
                }
            });

            Self {
                approvals,
                asked,
                frames,
                replies,
                events,
                requests,
                key,
                _hub: hub,
            }
        }

        fn send(&self, frame: Value) {
            self.frames.send(frame).unwrap();
        }

        fn ask(&self, peer: &str) {
            self.send(json!([1, peer]));
            self.send(json!([
                2,
                peer,
                [1, encrypted_secret(&self.key, &[7; 32], peer)]
            ]));
        }

        async fn asked(&mut self, event: &str) -> String {
            let (seen, id) = next(&mut self.asked).await;
            assert_eq!(seen, event);
            id
        }
    }

    fn devices_in(dir: &std::path::Path) -> Vec<String> {
        persistence::set_device_path_override(Some(dir.join("devices")));
        let devices = persistence::list_approved_devices().unwrap_or_default();
        devices.into_iter().map(|device| device.identity).collect()
    }

    #[test]
    fn a_phone_that_leaves_takes_only_its_own_request_with_it() {
        with_test_devices(async {
            let dir = std::env::temp_dir().join(format!("shoma-leaves-{}", uuid::Uuid::new_v4()));
            assert!(devices_in(&dir).is_empty());
            let mut phones = Phones::connect().await;

            phones.ask("a");
            let a = phones.asked("requested").await;
            phones.ask("b");
            // What a sent after its secret must not reach the client, nor ask again
            phones.send(json!([
                2,
                "a",
                [7, 1, "/lol-lobby/v2/lobby", "DELETE", null]
            ]));
            phones.ask("a");
            // c comes and goes meanwhile: the user never hears of it
            phones.ask("c");
            phones.send(json!([3, "c"]));
            phones.send(json!([3, "a"]));
            assert_eq!(phones.asked("expired").await, a);
            let b = phones.asked("requested").await;
            assert!(!phones.approvals.resolve(&a, true), "a is gone");

            assert!(phones.approvals.resolve(&b, true));
            assert_eq!(next(&mut phones.replies).await, json!([7, "b", [2, true]]));
            for event in [
                LifecycleEvent::Connected,
                LifecycleEvent::PeerOpened("a".into()),
                LifecycleEvent::PeerOpened("b".into()),
                LifecycleEvent::PeerOpened("c".into()),
                LifecycleEvent::PeerClosed("c".into()),
                LifecycleEvent::PeerClosed("a".into()),
            ] {
                assert_eq!(next(&mut phones.events).await, event);
            }
            assert_eq!(devices_in(&dir), ["b"]);
            assert!(phones.requests.lock().unwrap().is_empty());
            assert!(phones.asked.try_recv().is_err());
            assert!(phones.replies.try_recv().is_err());

            persistence::set_device_path_override(None);
            fs::remove_dir_all(dir).unwrap();
        });
    }

    #[test]
    fn a_connection_that_drops_takes_the_requests_with_it() {
        requests_go_with_the_connection(false);
    }

    #[test]
    fn a_relay_that_closes_takes_the_requests_with_it_before_the_socket_ends() {
        requests_go_with_the_connection(true);
    }

    #[test]
    fn a_request_with_too_much_behind_it_is_cancelled_and_the_rest_is_done() {
        with_test_devices(async {
            let dir = std::env::temp_dir().join(format!("shoma-crowded-{}", uuid::Uuid::new_v4()));
            assert!(devices_in(&dir).is_empty());
            persistence::approve_device("b", "Pixel", "Firefox").unwrap();
            let mut phones = Phones::connect().await;
            phones.ask("b");
            assert_eq!(next(&mut phones.replies).await, json!([7, "b", [2, true]]));

            phones.ask("a");
            let a = phones.asked("requested").await;
            let sent: Vec<_> = (0..300).map(|n| format!("/lol-lobby/{n}")).collect();
            for path in &sent {
                let request = json!([7, 1, path, "GET", null]);
                phones.send(json!([2, "b", encrypted(&[7; 32], request)]));
            }
            assert_eq!(phones.asked("expired").await, a);
            assert!(!phones.approvals.resolve(&a, true));
            // As when it expires, so the phone can ask again
            assert_eq!(next(&mut phones.replies).await, json!([7, "a", [2, false]]));
            for _ in &sent {
                assert_eq!(next(&mut phones.replies).await[1], "b");
            }
            let done: Vec<_> = phones
                .requests
                .lock()
                .unwrap()
                .iter()
                .map(|(_, path, _)| path.clone())
                .collect();
            assert_eq!(done, sent);
            assert_eq!(devices_in(&dir), ["b"]);

            phones.ask("a");
            let a = phones.asked("requested").await;
            assert!(phones.approvals.resolve(&a, true));
            assert_eq!(next(&mut phones.replies).await, json!([7, "a", [2, true]]));
            assert_eq!(devices_in(&dir), ["b", "a"]);

            persistence::set_device_path_override(None);
            fs::remove_dir_all(dir).unwrap();
        });
    }

    /// Without a close the socket just goes
    fn requests_go_with_the_connection(by_close: bool) {
        with_test_devices(async {
            let dir = std::env::temp_dir().join(format!("shoma-drops-{}", uuid::Uuid::new_v4()));
            assert!(devices_in(&dir).is_empty());
            let mut phones = Phones::connect().await;

            phones.ask("a");
            let a = phones.asked("requested").await;
            phones.ask("b");
            if by_close {
                phones.send(Value::Null);
            } else {
                phones.frames = mpsc::unbounded_channel().0;
            }
            assert_eq!(phones.asked("expired").await, a);
            while next(&mut phones.events).await != LifecycleEvent::Disconnected {}
            assert!(!phones.approvals.resolve(&a, true));
            assert!(!phones.approvals.is_waiting());
            assert!(phones.asked.try_recv().is_err(), "b asked after the drop");
            if by_close {
                assert_eq!(next(&mut phones.replies).await, Value::Null);
            }
            assert!(devices_in(&dir).is_empty());

            // The next connection asks anew
            let mut phones = Phones::connect().await;
            phones.ask("a");
            let again = phones.asked("requested").await;
            assert!(!phones.approvals.resolve(&a, true));
            assert!(phones.approvals.resolve(&again, true));
            assert_eq!(next(&mut phones.replies).await, json!([7, "a", [2, true]]));
            assert_eq!(devices_in(&dir), ["a"]);

            persistence::set_device_path_override(None);
            fs::remove_dir_all(dir).unwrap();
        });
    }

    #[test]
    fn an_answer_does_not_outrun_a_close_already_read() {
        with_test_devices(async {
            let dir = std::env::temp_dir().join(format!("shoma-race-{}", uuid::Uuid::new_v4()));
            assert!(devices_in(&dir).is_empty());
            let mock = MockHttpClient {
                response: MobileHttpResponse {
                    status_code: 200,
                    body: Value::Null,
                },
                captured: Arc::default(),
            };
            let (session, sent, private_key, aes_key) =
                session_with_handlers(Arc::new(mock), |_| false, |_, _| Box::pin(async { true }));

            let secret = encrypted_secret(&private_key, &aes_key, "phone");
            let left = watch::channel(Wait::Left).1;
            session
                .handle_payload(json!([1, secret]), left)
                .await
                .unwrap();

            assert!(sent.lock().unwrap().is_empty());
            assert!(session.aes_key.lock().unwrap().is_none());
            assert!(devices_in(&dir).is_empty());
            persistence::set_device_path_override(None);
        });
    }

    #[tokio::test]
    async fn a_paired_phone_that_leaves_still_gets_its_last_requests_done() {
        let captured = Arc::new(Mutex::new(Vec::new()));
        let mock = MockHttpClient {
            response: MobileHttpResponse {
                status_code: 204,
                body: Value::Null,
            },
            captured: captured.clone(),
        };
        let (session, _, _, aes_key) =
            session_with_handlers(Arc::new(mock), |_| true, |_, _| Box::pin(async { false }));
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        let left = watch::channel(Wait::Left).1;
        let request = json!([7, 1, "/lol-matchmaking/v1/ready-check/accept", "POST", null]);
        session
            .handle_message(encrypted(&aes_key, request), left)
            .await;
        tokio::task::yield_now().await;
        assert_eq!(captured.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn request_proxying_uses_http_client_and_sends_response() {
        let captured = Arc::new(Mutex::new(Vec::new()));
        let (session, sent, _private_key, aes_key) = session_with_client(
            true,
            Arc::new(MockHttpClient {
                response: MobileHttpResponse {
                    status_code: 201,
                    body: json!({"ok": true}),
                },
                captured: Arc::clone(&captured),
            }),
        );
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        session
            .handle_mobile_payload(encrypted(
                &aes_key,
                json!([7, 42, "/lol-test", "POST", {"ready": true}]),
            ))
            .await
            .expect("request should be accepted");
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;

        assert_eq!(
            captured.lock().unwrap().as_slice(),
            &[(
                "POST".to_string(),
                "/lol-test".to_string(),
                Some(json!({"ready": true}))
            )]
        );
        let decrypted = decrypt_sent(&sent.lock().unwrap()[0], &aes_key);
        assert_eq!(decrypted, json!([8, 42, 201, {"ok": true}]));
    }

    #[tokio::test]
    async fn request_proxy_regression_encrypts_request_and_response_frames() {
        let captured = Arc::new(Mutex::new(Vec::new()));
        let (session, sent, _private_key, aes_key) = session_with_client(
            true,
            Arc::new(MockHttpClient {
                response: MobileHttpResponse {
                    status_code: 202,
                    body: json!({"data": {"accepted": true}, "errors": []}),
                },
                captured: Arc::clone(&captured),
            }),
        );
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        session
            .handle_mobile_payload(encrypted(
                &aes_key,
                json!([
                    MobileOpcode::Request,
                    99,
                    "/lol-regression/v1/action",
                    "PUT",
                    {"items": [1, 2, 3], "nested": {"ready": true}}
                ]),
            ))
            .await
            .expect("encrypted request should be accepted");
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;

        assert_eq!(
            captured.lock().unwrap().as_slice(),
            &[(
                "PUT".to_string(),
                "/lol-regression/v1/action".to_string(),
                Some(json!({"items": [1, 2, 3], "nested": {"ready": true}}))
            )]
        );
        let decrypted = decrypt_sent(&sent.lock().unwrap()[0], &aes_key);
        assert_eq!(
            decrypted,
            json!([
                MobileOpcode::Response,
                99,
                202,
                {"data": {"accepted": true}, "errors": []}
            ])
        );
    }

    #[tokio::test]
    async fn live_clientdata_requests_use_live_client() {
        let lcu_captured = Arc::new(Mutex::new(Vec::new()));
        let live_captured = Arc::new(Mutex::new(Vec::new()));
        let (session, sent, _private_key, aes_key) = session_with_clients(
            true,
            Arc::new(MockHttpClient {
                response: MobileHttpResponse {
                    status_code: 500,
                    body: json!({"wrong": true}),
                },
                captured: Arc::clone(&lcu_captured),
            }),
            Some(Arc::new(MockHttpClient {
                response: MobileHttpResponse {
                    status_code: 200,
                    body: json!({"gameTime": 12.3}),
                },
                captured: Arc::clone(&live_captured),
            })),
        );
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        session
            .handle_mobile_payload(encrypted(
                &aes_key,
                json!([7, 43, "/liveclientdata/allgamedata", "GET"]),
            ))
            .await
            .expect("live client request should be accepted");
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;

        assert!(lcu_captured.lock().unwrap().is_empty());
        assert_eq!(
            live_captured.lock().unwrap().as_slice(),
            &[(
                "GET".to_string(),
                "/liveclientdata/allgamedata".to_string(),
                None,
            )]
        );
        let decrypted = decrypt_sent(&sent.lock().unwrap()[0], &aes_key);
        assert_eq!(decrypted, json!([8, 43, 200, {"gameTime": 12.3}]));
    }

    #[tokio::test]
    async fn subscribe_and_unsubscribe_track_regex_paths() {
        let (session, _sent, _private_key, aes_key) = session_with_approval(true);
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        session
            .handle_mobile_payload(encrypted(&aes_key, json!([5, "^/lol-chat/.*"])))
            .await
            .expect("subscribe should succeed");
        assert!(session.is_observing("^/lol-chat/.*"));
        assert!(session.matches_observed_path("/lol-chat/v1/me"));

        session
            .handle_mobile_payload(encrypted(&aes_key, json!([6, "^/lol-chat/.*"])))
            .await
            .expect("unsubscribe should succeed");
        assert!(!session.is_observing("^/lol-chat/.*"));
    }

    #[tokio::test]
    async fn client_closed_reaches_only_a_paired_phone() {
        let (session, sent, _private_key, aes_key) = session_with_approval(true);

        session.on_client_closed();
        assert!(sent.lock().unwrap().is_empty());

        *session.aes_key.lock().unwrap() = Some(aes_key.clone());
        session.on_client_closed();

        assert_eq!(
            decrypt_sent(&sent.lock().unwrap()[0], &aes_key),
            json!([10])
        );
    }

    #[tokio::test]
    async fn version_response_uses_static_version_and_hostname() {
        let (session, sent, _private_key, aes_key) = session_with_approval(true);
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        session
            .handle_mobile_payload(encrypted(&aes_key, json!([3])))
            .await
            .expect("version should succeed");

        let decrypted = decrypt_sent(&sent.lock().unwrap()[0], &aes_key);
        assert_eq!(decrypted[0], json!(4));
        assert_eq!(decrypted[1], json!("0.1.0"));
        assert!(decrypted[2].as_str().is_some());
    }

    #[tokio::test]
    async fn event_filtering_uses_observed_regex_and_status_mapping() {
        let (session, sent, _private_key, aes_key) = session_with_approval(true);
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        session
            .handle_mobile_payload(encrypted(&aes_key, json!([5, "^/lol-lobby/.*"])))
            .await
            .expect("subscribe should succeed");
        session.handle_lcu_event(LcuEvent {
            path: "/lol-chat/v1/me".to_string(),
            event_type: LcuEventType::Update,
            data: Some(json!({"ignored": true})),
        });
        session.handle_lcu_event(LcuEvent {
            path: "/lol-lobby/v2/lobby".to_string(),
            event_type: LcuEventType::Delete,
            data: Some(json!({"ignored": true})),
        });

        assert_eq!(sent.lock().unwrap().len(), 1);
        let decrypted = decrypt_sent(&sent.lock().unwrap()[0], &aes_key);
        assert_eq!(decrypted, json!([9, "/lol-lobby/v2/lobby", 404, null]));
    }

    #[tokio::test]
    async fn event_forward_regression() {
        let (session, sent, _private_key, aes_key) = session_with_approval(true);
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        session
            .handle_mobile_payload(encrypted(&aes_key, json!([5, "^/lol-lobby/.*"])))
            .await
            .expect("subscribe should succeed");
        session.handle_lcu_event(LcuEvent {
            path: "/lol-chat/v1/me".to_string(),
            event_type: LcuEventType::Create,
            data: Some(json!({"ignored": true})),
        });
        assert!(sent.lock().unwrap().is_empty());

        session.handle_lcu_event(LcuEvent {
            path: "/lol-lobby/v2/lobby".to_string(),
            event_type: LcuEventType::Create,
            data: Some(json!({"created": true})),
        });
        session.handle_lcu_event(LcuEvent {
            path: "/lol-lobby/v2/lobby/members".to_string(),
            event_type: LcuEventType::Update,
            data: Some(json!({"updated": true})),
        });
        session.handle_lcu_event(LcuEvent {
            path: "/lol-lobby/v2/lobby".to_string(),
            event_type: LcuEventType::Delete,
            data: Some(json!({"deleted": true})),
        });

        let sent = sent.lock().unwrap();
        assert_eq!(sent.len(), 3);
        assert_eq!(
            decrypt_sent(&sent[0], &aes_key),
            json!([MobileOpcode::Update as u8, "/lol-lobby/v2/lobby", 200, {"created": true}])
        );
        assert_eq!(
            decrypt_sent(&sent[1], &aes_key),
            json!([MobileOpcode::Update as u8, "/lol-lobby/v2/lobby/members", 200, {"updated": true}])
        );
        assert_eq!(
            decrypt_sent(&sent[2], &aes_key),
            json!([MobileOpcode::Update as u8, "/lol-lobby/v2/lobby", 404, null])
        );
    }

    #[tokio::test]
    async fn encryption_roundtrip_decrypts_incoming_and_encrypts_outgoing() {
        let (session, sent, _private_key, aes_key) = session_with_approval(true);
        *session.aes_key.lock().unwrap() = Some(aes_key.clone());

        session
            .handle_mobile_payload(encrypted(&aes_key, json!([3])))
            .await
            .expect("encrypted version should succeed");

        assert!(sent.lock().unwrap()[0].is_string());
        assert_eq!(
            decrypt_sent(&sent.lock().unwrap()[0], &aes_key)[0],
            json!(4)
        );
    }

    fn session_with_approval(
        approved: bool,
    ) -> (
        Arc<MobileSession>,
        Arc<Mutex<Vec<Value>>>,
        PrivateKey,
        Vec<u8>,
    ) {
        session_with_client(
            approved,
            Arc::new(MockHttpClient {
                response: MobileHttpResponse {
                    status_code: 201,
                    body: json!({"ok": true}),
                },
                captured: Arc::new(Mutex::new(Vec::new())),
            }),
        )
    }

    fn session_with_client(
        approved: bool,
        http_client: Arc<dyn MobileHttpClient>,
    ) -> (
        Arc<MobileSession>,
        Arc<Mutex<Vec<Value>>>,
        PrivateKey,
        Vec<u8>,
    ) {
        session_with_clients(approved, http_client, None)
    }

    fn session_with_clients(
        approved: bool,
        http_client: Arc<dyn MobileHttpClient>,
        live_client: Option<Arc<dyn MobileHttpClient>>,
    ) -> (
        Arc<MobileSession>,
        Arc<Mutex<Vec<Value>>>,
        PrivateKey,
        Vec<u8>,
    ) {
        let mut rng = rand::rng();
        let private_key = PrivateKey::new(&mut rng, 2048).unwrap();
        let sent = Arc::new(Mutex::new(Vec::new()));
        let sent_clone = Arc::clone(&sent);
        let session = Arc::new(
            MobileSession::with_approval_checker(
                private_key.clone(),
                http_client,
                live_client,
                Arc::new(move |payload| sent_clone.lock().unwrap().push(payload)),
                move |_| approved,
            )
            .with_device_approval_callback(Arc::new(move |_, _| {
                Box::pin(async move { approved })
            })),
        );

        (session, sent, private_key, vec![7; 32])
    }

    fn session_with_handlers(
        http_client: Arc<dyn MobileHttpClient>,
        is_device_approved: impl Fn(&str) -> bool + Send + Sync + 'static,
        approval_callback: impl Fn(&str, &str) -> DeviceApprovalFuture + Send + Sync + 'static,
    ) -> (
        Arc<MobileSession>,
        Arc<Mutex<Vec<Value>>>,
        PrivateKey,
        Vec<u8>,
    ) {
        let mut rng = rand::rng();
        let private_key = PrivateKey::new(&mut rng, 2048).unwrap();
        let sent = Arc::new(Mutex::new(Vec::new()));
        let sent_clone = Arc::clone(&sent);
        let session = Arc::new(
            MobileSession::with_approval_checker(
                private_key.clone(),
                http_client,
                None,
                Arc::new(move |payload| sent_clone.lock().unwrap().push(payload)),
                is_device_approved,
            )
            .with_device_approval_callback(Arc::new(approval_callback)),
        );

        (session, sent, private_key, vec![7; 32])
    }

    fn encrypted_secret(private_key: &PrivateKey, aes_key: &[u8], identity: &str) -> String {
        let mut rng = rand::rng();
        let public_key = PublicKey::from(private_key);
        let payload = json!({
            "secret": STANDARD.encode(aes_key),
            "identity": identity,
            "device": "Pixel",
            "browser": "Firefox"
        })
        .to_string();
        STANDARD.encode(
            public_key
                .encrypt(&mut rng, Oaep::<Sha1>::new(), payload.as_bytes())
                .unwrap(),
        )
    }

    fn encrypted(key: &[u8], frame: Value) -> Value {
        Value::String(encrypt_aes(key, &frame.to_string()).unwrap())
    }

    fn decrypt_sent(payload: &Value, key: &[u8]) -> Value {
        let encrypted = payload.as_str().expect("payload should be encrypted");
        serde_json::from_str(&decrypt_aes(key, encrypted).unwrap()).unwrap()
    }
}
