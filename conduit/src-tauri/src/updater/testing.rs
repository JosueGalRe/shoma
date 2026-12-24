//! Inert packages, and a server in this process that publishes them. The packages are text, built here. Their key signed
//! only these and was thrown away.

use serde_json::{json, Value};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::mpsc,
};

use super::*;

/// The version they are signed for
pub const VERSION: &str = "9.9.9";

pub const KEY: &str = "\
untrusted comment: minisign public key: 605B4A15C116CC1D
RWQdzBbBFUpbYCm8qGzfQBjAE5i5bjIXwwBrslJRtxKC58AOWB8EY2wx";

#[derive(Clone, Copy)]
pub struct Signed {
    pub bytes: &'static [u8],
    pub signature: &'static str,
}

/// `Shoma Conduit.app`, with text for an executable
#[cfg(target_os = "macos")]
pub fn app() -> Signed {
    let info = info("com.shoma.conduit", "conduit");
    let bytes = package(&[
        ("Shoma Conduit.app/Contents/Info.plist", File(0o644, &info)),
        (
            "Shoma Conduit.app/Contents/MacOS/conduit",
            File(0o755, "inert 9.9.9, not an executable\n"),
        ),
        (
            "Shoma Conduit.app/Contents/Resources/icon.txt",
            File(0o644, "not an icon\n"),
        ),
        (
            "Shoma Conduit.app/Contents/Resources/current",
            Link("icon.txt"),
        ),
    ]);

    Signed {
        bytes: bytes.leak(),
        signature: "\
untrusted comment: signature from tauri secret key
RUQdzBbBFUpbYGpbgwUm4LiLO0+IPQgF7MS2Gd++vY0QwyziS5uBIZJB8fcOlQH8Ue7oeFEoRLkF9k6k34YMURC2CFZfABpauwE=
trusted comment: timestamp:1798100934\tfile:app.tar.gz\tversion:9.9.9
CXVeucSwrJnmdGi5dZdGWkOzQKIo4cZEqJHtn5wIcdI1M7zzwGqSEvz49RwI4tsoczJvO34ptQ7gTq1Mr8SdBA==",
    }
}

/// Starts as an installer, and nothing more
pub const SETUP: Signed = Signed {
    bytes: b"MZ\0inert bytes, not an installer",
    signature: "\
untrusted comment: signature from tauri secret key
RUQdzBbBFUpbYPrWY3iYvvcCdg+OmzrrzZIrvWU0kM6wnuDkP6h/1N9cAAk+kPIacj4HYwVaUDC9PPh8p4b/nOodTQFpBYRRJAQ=
trusted comment: timestamp:1798100934\tfile:setup.exe\tversion:9.9.9
DpSb5BdnEYKuTESk8UNLlTU5eZzS6LtE89L3cNmMX1oa/c+3xikVSVb5+W0YzUsxC13k7K1eYhbVv03ghxdDBA==",
};

/// The same, signed without a version
pub const UNVERSIONED: Signed = Signed {
    signature: "\
untrusted comment: signature from tauri secret key
RUQdzBbBFUpbYMus6aod8BxbHmLvLkTLRPnf5uiSfscHIvPY/U0jheOlDTgtWOvn19yHXPO5w+/QCTYbQEYY31R45FUon70ldAo=
trusted comment: timestamp:1798100934\tfile:setup.exe
moDVH9+bt3Y7amaMw/8VXWHr8JWicX+J5FbALQp6HSy7SnVufJrjI98ULEt5JS75ZFcu9Kol9faIjERvJ9cpBA==",
    ..SETUP
};

/// Nothing can be created in it
const NOWHERE: &str = "/dev/null";

/// Keys and signatures are published in base64
pub fn encoded(text: &str) -> String {
    STANDARD.encode(text)
}

#[cfg(target_os = "macos")]
pub fn info(identifier: &str, executable: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\"><dict>\
         <key>CFBundleIdentifier</key><string>{identifier}</string>\
         <key>CFBundleExecutable</key><string>{executable}</string></dict></plist>\n"
    )
}

#[cfg(target_os = "macos")]
#[derive(Clone, Copy)]
pub enum Entry<'a> {
    /// Its permissions and its text
    File(u32, &'a str),
    /// Where it goes
    Link(&'a str),
}
#[cfg(target_os = "macos")]
use Entry::{File, Link};

/// A `.tar.gz`, always with the same bytes for the same entries. It isn't compressed, so they don't depend on how a
/// library does it.
#[cfg(target_os = "macos")]
pub fn package(entries: &[(&str, Entry)]) -> Vec<u8> {
    let mut archive = tar::Builder::new(Vec::new());
    for (path, entry) in entries {
        let mut header = tar::Header::new_ustar();
        // `set_path` refuses the wrong ones
        header.as_old_mut().name[..path.len()].copy_from_slice(path.as_bytes());
        let text = match entry {
            File(mode, text) => {
                header.set_mode(*mode);
                text
            }
            Link(to) => {
                header.set_mode(0o755);
                header.set_entry_type(tar::EntryType::Symlink);
                header.set_link_name(to).unwrap();
                ""
            }
        };
        header.set_size(text.len() as u64);
        header.set_cksum();
        archive.append(&header, text.as_bytes()).unwrap();
    }
    let archive = archive.into_inner().unwrap();

    // The header of gzip, one stored block and its checks
    let size = u16::try_from(archive.len()).unwrap();
    let mut sum = flate2::Crc::new();
    sum.update(&archive);
    let mut package = vec![0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff, 1];
    package.extend(size.to_le_bytes());
    package.extend((!size).to_le_bytes());
    package.extend(archive);
    package.extend(sum.sum().to_le_bytes());
    package.extend(u32::from(size).to_le_bytes());

    package
}

/// The name of this system in `latest.json`
pub fn target() -> String {
    format!("{}-{}", TARGET[0], std::env::consts::ARCH)
}

/// The `latest.json` a release has, but for the systems it isn't for
pub fn latest(url: &str, version: &str, signature: &str) -> Value {
    let platform = json!({ "signature": encoded(signature), "url": format!("{url}/package") });
    json!({
        "version": version,
        "notes": "synthetic",
        "pub_date": "2026-12-22T22:24:00Z",
        "platforms": { target(): platform, format!("{}-{}", target(), TARGET[1]): platform },
    })
}

pub struct Server {
    pub url: String,
    /// A message for each download the other side left halfway
    pub left: mpsc::UnboundedReceiver<()>,
}

/// Publishes the `manifest` made for its address, and only the first `sent` bytes of `package`. Then it waits for the
/// other side if it `stalls`, or else it hangs up.
pub async fn serve(
    manifest: impl FnOnce(&str) -> Value,
    package: &'static [u8],
    sent: usize,
    stalls: bool,
) -> Server {
    serve_with(["200 OK"; 2], manifest, package, sent, stalls).await
}

/// The same, but it answers the manifest and the package with these statuses, whatever comes with them. A status may
/// have a header after it: what's in `/moved` is always `200 OK`.
pub async fn serve_with(
    [manifest_status, package_status]: [&'static str; 2],
    manifest: impl FnOnce(&str) -> Value,
    package: &'static [u8],
    sent: usize,
    stalls: bool,
) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let manifest = manifest(&url).to_string().into_bytes();
    let (sender, left) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let mut request = [0; 2048];
            let read = stream.read(&mut request).await.unwrap();
            let request_line = String::from_utf8_lossy(&request[..read]);
            let path = request_line.split(' ').nth(1).unwrap_or_default();
            let is_package = path.ends_with("/package");
            let (status, body, sent) = if is_package {
                (package_status, package, sent)
            } else {
                (manifest_status, &manifest[..], manifest.len())
            };
            let status = if path.starts_with("/moved") {
                "200 OK"
            } else {
                status
            };
            let head = format!(
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream.write_all(head.as_bytes()).await.unwrap();
            stream.write_all(&body[..sent]).await.unwrap();
            if is_package && stalls {
                while stream.read(&mut request).await.is_ok_and(|read| read > 0) {}
                let _ = sender.send(());
            }
            let _ = stream.shutdown().await;
        }
    });

    Server { url, left }
}

impl Updater {
    /// Conduit 1.0.0 with the test's key, on a server of its own. It has nowhere to put files until a test says so.
    pub fn on(url: &str) -> Self {
        let mut updater = Self::new().unwrap();
        updater.https_only = false;
        updater.config.version = Version::new(1, 0, 0);
        updater.config.plugins.updater = Source {
            pubkey: encoded(KEY),
            endpoints: [url.parse().unwrap()],
        };
        updater.temp = NOWHERE.into();
        #[cfg(target_os = "macos")]
        {
            updater.places = macos::Places {
                temp: NOWHERE.into(),
                home: None,
            };
        }

        updater
    }
}
