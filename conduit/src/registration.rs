//! The relay's credentials, obtained by one caller at a time: two registrations at once would leave the stored keys and the
//! code on screen different from the ones of the open socket.

use reqwest::Client;
use rsa::PrivateKey;
use tokio::{sync::Mutex, task};

use crate::{
    crypto::export_public_key,
    manager::{check_jwt_with_client, register_jwt_with_client, Result},
    persistence::{self, PersistenceError},
};

pub struct Credentials {
    pub private_key: PrivateKey,
    pub public_key: String,
    pub jwt: String,
}

pub struct Registration {
    client: Client,
    hub_http_url: String,
    /// Whether a connection already took its credentials: the code is that connection's from then on
    connected: Mutex<bool>,
}

impl Registration {
    pub fn new(client: Client, hub_http_url: String) -> Self {
        Self {
            client,
            hub_http_url,
            connected: Mutex::new(false),
        }
    }

    /// The credentials a connection opens its socket with. `publish` gets their code before any other caller goes on.
    pub async fn for_connection(&self, publish: impl FnOnce(&str)) -> Result<Credentials> {
        let mut connected = self.connected.lock().await;
        let credentials = self.obtain().await?;
        *connected = true;
        if let Some(code) = persistence::token_code(&credentials.jwt) {
            publish(&code);
        }

        Ok(credentials)
    }

    /// A code to show before the League client opens; nothing once a connection has its own. `publish` gets `None` while
    /// it's on its way.
    pub async fn at_startup(&self, publish: impl Fn(Option<&str>)) -> Result<()> {
        let connected = self.connected.lock().await;
        if *connected {
            return Ok(());
        }
        publish(None);
        let credentials = self.obtain().await?;
        if let Some(code) = persistence::token_code(&credentials.jwt) {
            publish(Some(&code));
        }

        Ok(())
    }

    async fn obtain(&self) -> Result<Credentials> {
        let (private_key, public_key) = task::spawn_blocking(|| -> Result<_> {
            let private_key = persistence::get_or_generate_rsa_keys()?;
            let public_key = export_public_key(&private_key)?;
            Ok((private_key, public_key))
        })
        .await
        .map_err(|error| {
            PersistenceError::Io(std::io::Error::other(format!(
                "RSA key task failed: {error}"
            )))
        })??;
        let jwt = self.valid_or_registered_jwt(&public_key).await?;

        Ok(Credentials {
            private_key,
            public_key,
            jwt,
        })
    }

    async fn valid_or_registered_jwt(&self, public_key: &str) -> Result<String> {
        if let Some(jwt) = persistence::get_hub_token(&self.hub_http_url)? {
            if check_jwt_with_client(&self.client, &self.hub_http_url, &jwt).await? {
                tracing::info!("reusing existing Leyline access code");
                return Ok(jwt);
            }
            tracing::info!("existing Leyline access code invalid, registering new one");
        } else {
            tracing::info!("no existing Leyline access code, registering new one");
        }

        let jwt = register_jwt_with_client(&self.client, &self.hub_http_url, public_key).await?;
        persistence::set_hub_token(&self.hub_http_url, &jwt)?;
        tracing::info!("new Leyline access code registered");
        Ok(jwt)
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::{
        sync::{
            atomic::{AtomicBool, AtomicUsize, Ordering},
            Arc, Mutex as StdMutex,
        },
        time::Duration,
    };

    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };

    use super::*;

    /// The stored files are one per process
    pub(crate) static STORAGE: Mutex<()> = Mutex::const_new(());

    /// A relay that gives a different code each time, the first one late
    pub(crate) struct Relay {
        pub(crate) url: String,
        registered: Arc<AtomicUsize>,
        accepts_tokens: Arc<AtomicBool>,
    }

    impl Relay {
        pub(crate) async fn start() -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}", listener.local_addr().unwrap());
            let registered = Arc::new(AtomicUsize::new(0));
            let accepts_tokens = Arc::new(AtomicBool::new(true));
            let (count, accepts) = (registered.clone(), accepts_tokens.clone());
            tokio::spawn(async move {
                while let Ok((mut socket, _)) = listener.accept().await {
                    let (count, accepts) = (count.clone(), accepts.clone());
                    tokio::spawn(async move {
                        let mut buffer = vec![0_u8; 8192];
                        let read = socket.read(&mut buffer).await.unwrap();
                        let body = if buffer[..read].starts_with(b"POST /register") {
                            let number = count.fetch_add(1, Ordering::SeqCst) + 1;
                            if number == 1 {
                                tokio::time::sleep(Duration::from_millis(300)).await;
                            }
                            let code = format!(r#"{{"code":"{number:06}"}}"#);
                            let token = format!("h.{}.s", URL_SAFE_NO_PAD.encode(code));
                            format!(r#"{{"ok":true,"token":"{token}"}}"#)
                        } else {
                            accepts.load(Ordering::SeqCst).to_string()
                        };
                        let head = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = socket.write_all(format!("{head}{body}").as_bytes()).await;
                    });
                }
            });

            Self {
                url,
                registered,
                accepts_tokens,
            }
        }
    }

    pub(crate) struct CleanInstall(std::path::PathBuf);

    impl CleanInstall {
        pub(crate) fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("conduit-test-{}", uuid::Uuid::new_v4()));
            persistence::set_config_dir_override(Some(dir.clone()));
            Self(dir)
        }
    }

    impl Drop for CleanInstall {
        fn drop(&mut self) {
            persistence::set_config_dir_override(None);
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    type Published = StdMutex<Vec<Option<String>>>;

    fn publish(published: &Published, code: Option<&str>) {
        published.lock().unwrap().push(code.map(str::to_string));
    }

    fn assert_in_use(credentials: &Credentials, published: &Published, code: &str) {
        assert_eq!(
            persistence::token_code(&credentials.jwt).as_deref(),
            Some(code)
        );
        assert_eq!(
            published.lock().unwrap().last(),
            Some(&Some(code.to_string())),
            "the code on screen isn't the socket's"
        );
        assert_eq!(
            persistence::get_hub_code().unwrap().as_deref(),
            Some(code),
            "the stored code isn't the socket's"
        );
        let stored = persistence::get_or_generate_rsa_keys().unwrap();
        assert_eq!(
            export_public_key(&stored).unwrap(),
            credentials.public_key,
            "the stored keys aren't the socket's"
        );
    }

    #[tokio::test]
    async fn a_clean_install_with_the_client_open_registers_once() {
        let _storage = STORAGE.lock().await;
        let _install = CleanInstall::new();
        let relay = Relay::start().await;
        let registration = Registration::new(Client::new(), relay.url.clone());
        let published = Published::default();

        let (startup, credentials) = tokio::join!(
            registration.at_startup(|code| publish(&published, code)),
            registration.for_connection(|code| publish(&published, Some(code))),
        );
        startup.unwrap();

        assert_eq!(relay.registered.load(Ordering::SeqCst), 1);
        assert_in_use(&credentials.unwrap(), &published, "000001");
    }

    #[tokio::test]
    async fn a_late_startup_leaves_the_connections_code_alone() {
        let _storage = STORAGE.lock().await;
        let _install = CleanInstall::new();
        let relay = Relay::start().await;
        let registration = Registration::new(Client::new(), relay.url.clone());
        let published = Published::default();

        let credentials = registration
            .for_connection(|code| publish(&published, Some(code)))
            .await
            .unwrap();
        // Even when the relay would no longer take that code
        relay.accepts_tokens.store(false, Ordering::SeqCst);
        registration
            .at_startup(|code| publish(&published, code))
            .await
            .unwrap();

        assert_eq!(relay.registered.load(Ordering::SeqCst), 1);
        assert_in_use(&credentials, &published, "000001");
    }

    #[tokio::test]
    async fn a_reconnection_publishes_the_code_it_connects_with() {
        let _storage = STORAGE.lock().await;
        let _install = CleanInstall::new();
        let relay = Relay::start().await;
        let registration = Registration::new(Client::new(), relay.url.clone());
        let published = Published::default();
        let connect = || registration.for_connection(|code| publish(&published, Some(code)));

        connect().await.unwrap();
        assert_in_use(&connect().await.unwrap(), &published, "000001");

        relay.accepts_tokens.store(false, Ordering::SeqCst);
        assert_in_use(&connect().await.unwrap(), &published, "000002");
    }
}
