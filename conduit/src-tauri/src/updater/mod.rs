//! Finds the versions Conduit publishes, and downloads, verifies and installs one. It knows nothing of the app it runs
//! in: `updates.rs` decides when, and gives it what only the app can do.
//!
//! Reads what Tauri's updater, which Conduit had up to 0.3.0, reads: `latest.json`, its packages and its signatures. So
//! both can update to the same release.
//!
//! Adapted from tauri-plugin-updater 2.14.1 (`src/updater.rs`), under the MIT license in `LICENSE_MIT`:
// Copyright 2019-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(any(windows, test))]
pub mod windows;

#[cfg(test)]
pub(crate) mod testing;

use std::{collections::HashMap, path::PathBuf, time::Duration};

use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use reqwest::{
    header::{ACCEPT, CONTENT_LENGTH},
    Client, Response, StatusCode, Url,
};
use semver::Version;
use serde::Deserialize;
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

/// This system in `latest.json`, and the kind of package Conduit has for it
#[cfg(target_os = "macos")]
const TARGET: [&str; 2] = ["darwin", "app"];
#[cfg(windows)]
const TARGET: [&str; 2] = ["windows", "nsis"];

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// What the updater takes from `tauri.conf.json`, as Tauri's does
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Config {
    #[cfg(any(windows, test))]
    product_name: String,
    pub(crate) version: Version,
    #[cfg(any(target_os = "macos", test))]
    identifier: String,
    plugins: Plugins,
}

#[derive(Deserialize)]
struct Plugins {
    updater: Source,
}

#[derive(Deserialize)]
struct Source {
    pubkey: String,
    endpoints: [Url; 1],
}

/// `latest.json`. Nothing signs it, only the packages.
#[derive(Deserialize)]
pub(crate) struct Manifest {
    #[serde(alias = "name")]
    version: String,
    notes: Option<String>,
    pub_date: Option<String>,
    pub(crate) platforms: HashMap<String, Package>,
}

impl Manifest {
    /// Its version and its date, or what's wrong with them
    pub(crate) fn release(&self) -> Result<(Version, Option<OffsetDateTime>)> {
        let version = parse_version(&self.version)?;
        let date = self.pub_date.as_deref();
        let date = date
            .map(|date| OffsetDateTime::parse(date, &Rfc3339))
            .transpose()?;

        Ok((version, date))
    }
}

#[derive(Clone, Debug, Deserialize)]
pub(crate) struct Package {
    url: Url,
    signature: String,
}

/// A version newer than this one
#[derive(Clone, Debug)]
pub struct Update {
    pub version: Version,
    pub date: Option<OffsetDateTime>,
    pub notes: Option<String>,
    pub(crate) package: Package,
}

pub struct Updater {
    pub(crate) config: Config,
    https_only: bool,
    /// How long a server may say nothing. A download has no other limit of its own.
    stalled: Duration,
    #[cfg(target_os = "macos")]
    places: macos::Places,
    /// Where the installer goes
    #[cfg(any(windows, test))]
    temp: PathBuf,
}

impl Updater {
    pub fn new() -> Result<Self> {
        Ok(Self {
            config: serde_json::from_str(include_str!("../../tauri.conf.json"))?,
            https_only: true,
            stalled: Duration::from_secs(60),
            #[cfg(target_os = "macos")]
            places: macos::Places {
                temp: std::env::temp_dir(),
                home: std::env::home_dir(),
            },
            #[cfg(any(windows, test))]
            temp: std::env::temp_dir(),
        })
    }

    fn client(&self) -> reqwest::Result<Client> {
        let client = Client::builder();
        // The tests only talk to their own server
        #[cfg(test)]
        let client = client.no_proxy();

        client
            .user_agent(concat!("conduit/", env!("CARGO_PKG_VERSION")))
            .https_only(self.https_only)
            .connect_timeout(self.stalled)
            .read_timeout(self.stalled)
            .build()
    }

    pub async fn check(&self) -> Result<Option<Update>> {
        let [endpoint] = &self.config.plugins.updater.endpoints;
        let request = self.client()?.get(endpoint.clone());
        let response = successful(request.header(ACCEPT, "application/json").send().await?)?;
        if response.status() == StatusCode::NO_CONTENT {
            return Ok(None);
        }
        let mut manifest: Manifest = response.json().await?;
        let (version, date) = manifest.release()?;
        if version <= self.config.version {
            return Ok(None);
        }
        let [system, kind] = TARGET;
        let target = format!("{system}-{}", std::env::consts::ARCH);
        let package = [format!("{target}-{kind}"), target.clone()]
            .iter()
            .find_map(|name| manifest.platforms.remove(name))
            .ok_or_else(|| format!("{version} has no package for {target}"))?;

        Ok(Some(Update {
            version,
            date,
            notes: manifest.notes,
            package,
        }))
    }

    /// Gives only a package with the right signature, for that version. `on_chunk` gets the size of each piece, and the
    /// total if known. Dropping it stops the download.
    pub async fn download(
        &self,
        update: &Update,
        mut on_chunk: impl FnMut(usize, Option<u64>),
    ) -> Result<Vec<u8>> {
        let request = self.client()?.get(update.package.url.clone());
        let request = request.header(ACCEPT, "application/octet-stream");
        let mut response = successful(request.send().await?)?;
        let total = response.headers().get(CONTENT_LENGTH);
        let total = total.and_then(|total| total.to_str().ok()?.parse().ok());
        let mut package = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            on_chunk(chunk.len(), total);
            package.extend_from_slice(&chunk);
        }
        self.verify(update, &package)?;

        Ok(package)
    }

    /// Fails unless Conduit's key signed `package` as that version. Without the version, a false `latest.json` could
    /// give an old package, with its own signature, as a new one.
    pub(crate) fn verify(&self, update: &Update, package: &[u8]) -> Result<()> {
        let decode = |text: &str| Result::Ok(String::from_utf8(STANDARD.decode(text)?)?);
        let key = PublicKey::decode(&decode(&self.config.plugins.updater.pubkey)?)?;
        let signature = Signature::decode(&decode(&update.package.signature)?)?;
        key.verify(package, &signature, true)?;

        // `verify` checks the comment too: before it, anyone could have written it
        let signed = signature
            .trusted_comment()
            .split('\t')
            .find_map(|field| field.strip_prefix("version:"))
            .ok_or("the signature is for no version")?;
        if parse_version(signed)? != update.version {
            return Err(format!("the signature is for {signed}, not {}", update.version).into());
        }

        Ok(())
    }

    /// Conduit's own app, which an installation replaces
    #[cfg(target_os = "macos")]
    pub fn installed(&self) -> Result<PathBuf> {
        crate::installation::app(&self.config.identifier)
    }

    /// Blocks. Replaces the app that `installed` gives, asked again right before. `elevate` runs a shell command as an
    /// administrator, for when nobody else can replace it.
    #[cfg(target_os = "macos")]
    pub fn install(
        &self,
        update: &Update,
        package: &[u8],
        installed: impl Fn() -> Result<PathBuf>,
        elevate: impl FnOnce(&str) -> Result<()>,
    ) -> Result<()> {
        self.verify(update, package)?;

        let identifier = &self.config.identifier;
        macos::install(package, identifier, &self.places, installed, elevate)
    }

    /// Opens the installer, which goes on once the process ends and opens Conduit again with `args`. `open` gets it and
    /// its parameters. When it fails nothing has changed.
    #[cfg(any(windows, test))]
    pub fn open_installer(
        &self,
        update: &Update,
        package: &[u8],
        args: impl IntoIterator<Item = Vec<u16>>,
        open: impl FnOnce(&std::path::Path, &[u16]) -> Result<()>,
    ) -> Result<()> {
        self.verify(update, package)?;
        let name = format!("{}-{}", self.config.product_name, update.version);

        windows::install(package, &name, &self.temp, args, open)
    }
}

/// Only a 2xx: after the redirections, any other may still come with something to read
fn successful(response: Response) -> Result<Response> {
    let status = response.status();
    if !status.is_success() {
        return Err(format!("the server answered {status}").into());
    }

    Ok(response)
}

fn parse_version(version: &str) -> std::result::Result<Version, semver::Error> {
    Version::parse(version.trim_start_matches('v'))
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::{testing::*, *};

    async fn check(manifest: impl FnOnce(&str) -> Value) -> Result<Option<Update>> {
        let server = serve(manifest, b"", 0, false).await;

        Updater::on(&server.url).check().await
    }

    fn error<T: std::fmt::Debug>(result: Result<T>) -> String {
        let error = result.unwrap_err();
        let source = error.source().map(|source| format!("{source:?}"));

        format!("{error} {source:?}")
    }

    #[tokio::test]
    async fn it_finds_only_what_is_newer() {
        let latest_of = |version| move |url: &str| latest(url, version, "");
        for version in ["1.0.1", "v2.0.0", "1.0.1-beta.1"] {
            let update = check(latest_of(version)).await.unwrap().unwrap();
            assert_eq!(update.version.to_string(), version.trim_start_matches('v'));
            assert_eq!(update.notes.as_deref(), Some("synthetic"));
            assert_eq!(update.date.unwrap().unix_timestamp(), 1_797_978_240);
        }
        for version in ["1.0.0", "0.3.0", "1.0.0-beta.1"] {
            assert!(check(latest_of(version)).await.unwrap().is_none());
        }
        // Without a package for this system either, since there's nothing to install
        let old = check(|_| json!({ "version": "0.3.0", "platforms": {} })).await;
        assert!(old.unwrap().is_none());
    }

    #[tokio::test]
    async fn it_takes_the_package_of_this_system_by_either_of_its_names() {
        let (short, long) = (target(), format!("{}-{}", target(), TARGET[1]));
        let find = |names: Vec<String>| {
            check(move |url| {
                let package = |name| json!({ "signature": name, "url": format!("{url}/{name}") });
                let platforms = names.iter().map(|name| (name.clone(), package(name)));
                let platforms = serde_json::Map::from_iter(platforms);
                json!({ "version": VERSION, "platforms": platforms })
            })
        };
        let other = "linux-x86_64".to_string();
        for (names, expected) in [
            (vec![short.clone(), long.clone(), other.clone()], &long),
            (vec![long.clone()], &long),
            (vec![other.clone(), short.clone()], &short),
        ] {
            let update = find(names).await.unwrap().unwrap();
            assert_eq!(update.package.signature, *expected);
            assert!(update.package.url.path().ends_with(expected.as_str()));
            assert_eq!((update.notes, update.date), (None, None));
        }
        let nothing = error(find(vec![other]).await);
        assert!(nothing.starts_with("9.9.9 has no package for"), "{nothing}");
    }

    /// `name` is another name for `version`, but not a second one
    #[tokio::test]
    async fn the_version_may_come_as_a_name() {
        let named = |has_version: bool| {
            check(move |url| {
                let mut manifest = latest(url, VERSION, "");
                manifest["name"] = json!("9.9.8");
                if !has_version {
                    manifest.as_object_mut().unwrap().remove("version");
                }
                manifest
            })
        };
        let update = named(false).await.unwrap().unwrap();
        assert_eq!(update.version.to_string(), "9.9.8");
        assert!(error(named(true).await).contains("duplicate field"));
    }

    /// Each comes with what would be right for a `200 OK`
    #[tokio::test]
    async fn only_a_successful_answer_counts() {
        let moved = "302 Found\r\nLocation: /moved";
        let package_moved = "302 Found\r\nLocation: /moved/package";
        let get = |statuses| async move {
            let manifest = |url: &str| latest(url, VERSION, SETUP.signature);
            let whole = SETUP.bytes.len();
            let server = serve_with(statuses, manifest, SETUP.bytes, whole, false).await;
            let updater = Updater::on(&server.url);
            let Some(update) = updater.check().await? else {
                return Result::Ok(None);
            };
            updater.download(&update, |_, _| {}).await.map(Some)
        };
        for statuses in [
            ["200 OK", "200 OK"],
            ["203 Non-Authoritative Information", "201 Created"],
            [moved, package_moved],
        ] {
            let package = get(statuses).await.unwrap();
            assert_eq!(package.as_deref(), Some(SETUP.bytes), "{statuses:?}");
        }
        assert_eq!(get(["204 No Content", "200 OK"]).await.unwrap(), None);
        for status in [
            "300 Multiple Choices",
            "302 Found",
            "304 Not Modified",
            "404 Not Found",
            "500 Internal Server Error",
        ] {
            for statuses in [[status, "200 OK"], ["200 OK", status]] {
                let failed = error(get(statuses).await);
                let expected = format!("the server answered {status}");
                assert!(failed.starts_with(&expected), "{statuses:?}: {failed}");
            }
        }
    }

    #[tokio::test]
    async fn a_wrong_manifest_is_an_error() {
        for (what, key, value) in [
            ("no version", "version", Value::Null),
            ("not a version", "version", json!("latest")),
            ("not a date", "pub_date", json!("yesterday")),
            ("no packages", "platforms", Value::Null),
            (
                "not an address",
                "platforms",
                json!({ target(): { "signature": "", "url": "package" } }),
            ),
        ] {
            let checked = check(|url| {
                let mut manifest = latest(url, VERSION, "");
                manifest[key] = value;
                manifest
            });
            assert!(checked.await.is_err(), "{what}");
        }
    }

    #[tokio::test]
    async fn only_the_signed_package_of_that_version_is_given() {
        let download = |version, signed: Signed, sent| async move {
            let manifest = |url: &str| latest(url, version, signed.signature);
            let server = serve(manifest, signed.bytes, sent, false).await;
            let updater = Updater::on(&server.url);
            let update = updater.check().await?.unwrap();
            let mut received = 0;
            let package = updater.download(&update, |size, total| {
                received += size;
                assert_eq!(total, Some(signed.bytes.len() as u64));
            });
            let package = package.await?;
            assert_eq!(received, signed.bytes.len());
            Result::Ok(package)
        };
        let whole = SETUP.bytes.len();
        let package = download(VERSION, SETUP, whole).await.unwrap();
        assert_eq!(package, SETUP.bytes);

        let other_bytes = Signed {
            bytes: b"MZ\0inert bytes, not the signed ones",
            ..SETUP
        };
        let not_a_signature = Signed {
            signature: "not one",
            ..SETUP
        };
        assert!(download(VERSION, SETUP, 5).await.is_err(), "it was cut");
        for (what, version, signed, expected) in [
            ("other bytes", VERSION, other_bytes, "verification failed"),
            ("no signature", VERSION, not_a_signature, "Invalid"),
            (
                "another version",
                "9.9.10",
                SETUP,
                "is for 9.9.9, not 9.9.10",
            ),
            ("no version", VERSION, UNVERSIONED, "for no version"),
        ] {
            let failed = error(download(version, signed, signed.bytes.len()).await);
            assert!(failed.contains(expected), "{what}: {failed}");
        }
    }

    /// The bytes may come from anywhere by the time they are installed
    #[tokio::test]
    async fn an_installation_checks_the_package_again() {
        let manifest = |url: &str| latest(url, VERSION, SETUP.signature);
        let server = serve(manifest, b"", 0, false).await;
        let temp = tempfile::tempdir().unwrap();
        let mut updater = Updater::on(&server.url);
        updater.temp = temp.path().into();
        let update = updater.check().await.unwrap().unwrap();
        let other = b"MZ\0inert bytes, not the signed ones";

        let open = |_: &std::path::Path, _: &[u16]| panic!("it opened the installer");
        assert!(updater.open_installer(&update, other, [], open).is_err());
        #[cfg(target_os = "macos")]
        {
            let installed = || panic!("it went for the app");
            let installed = updater.install(&update, other, installed, |_| Ok(()));
            assert!(installed.is_err());
        }
    }

    #[tokio::test]
    async fn a_download_nobody_wants_or_that_stalls_ends() {
        let manifest = |url: &str| latest(url, VERSION, SETUP.signature);
        let mut server = serve(manifest, SETUP.bytes, 5, true).await;
        let mut updater = Updater::on(&server.url);
        let update = updater.check().await.unwrap().unwrap();

        let (sender, mut received) = tokio::sync::mpsc::unbounded_channel();
        let on_chunk = |size, _| sender.send(size).unwrap();
        tokio::select! {
            ended = updater.download(&update, on_chunk) => panic!("{ended:?}"),
            size = received.recv() => assert_eq!(size, Some(5)),
        }
        server.left.recv().await.unwrap();

        updater.stalled = Duration::from_millis(100);
        let stalled = updater.download(&update, |_, _| {});
        let stalled = tokio::time::timeout(Duration::from_secs(10), stalled).await;
        let stalled = error(stalled.expect("it waits forever"));
        assert!(stalled.contains("TimedOut"), "{stalled}");
    }

    #[tokio::test]
    async fn conduits_own_only_talks_over_https() {
        let manifest = |url: &str| latest(url, VERSION, SETUP.signature);
        let server = serve(manifest, SETUP.bytes, SETUP.bytes.len(), false).await;
        let mut updater = Updater::on(&server.url);
        let update = updater.check().await.unwrap().unwrap();

        updater.https_only = Updater::new().unwrap().https_only;
        for failed in [
            error(updater.check().await),
            error(updater.download(&update, |_, _| {}).await),
        ] {
            assert!(failed.contains("BadScheme"), "{failed}");
        }
    }

    #[test]
    fn it_has_the_key_and_the_place_of_the_apps_config() {
        let config = Updater::new().unwrap().config;
        let raw: Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let updater = &raw["plugins"]["updater"];
        assert_eq!(updater["pubkey"], config.plugins.updater.pubkey);
        let [endpoint] = &config.plugins.updater.endpoints;
        assert_eq!(updater["endpoints"], json!([endpoint]));
        assert_eq!(endpoint.scheme(), "https");
        assert_eq!(config.version.to_string(), env!("CARGO_PKG_VERSION"));
        assert_eq!(raw["identifier"], config.identifier);
        // What `windows.rs` asks of the installer
        let windows = json!({ "installMode": "passive" });
        assert_eq!(updater["windows"], windows);
    }
}
