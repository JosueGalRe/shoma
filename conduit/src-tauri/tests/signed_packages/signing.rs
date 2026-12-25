//! What `release_sign` makes, read by the updater and by the release's preflight. The packages are text, and each run has
//! new keys, which are only in memory.

use std::{fs, path::Path, sync::LazyLock};

use base64::{engine::general_purpose::STANDARD, Engine};
use minisign::KeyPair;
use serde_json::json;
use tempfile::{tempdir, TempDir};

use crate::{release_sign::sign, updater::Updater};

const PASSWORD: &str = "synthetic password";
const MAC: &str = "Shoma.Conduit_aarch64.app.tar.gz";
const WINDOWS: &str = "Shoma.Conduit_9.9.9_x64-setup.exe";

/// As `tauri signer generate` gives them
struct Keys {
    public: String,
    secret: String,
}

fn keys() -> Keys {
    let pair = KeyPair::generate_encrypted_keypair(Some(PASSWORD.into())).unwrap();

    Keys {
        public: STANDARD.encode(pair.pk.to_box().unwrap().to_string()),
        secret: STANDARD.encode(pair.sk.to_box(None).unwrap().to_string()),
    }
}

/// Deriving a key from a password takes its time
static KEYS: LazyLock<Keys> = LazyLock::new(keys);

/// Both packages, not signed yet
fn packages() -> TempDir {
    let dir = tempdir().unwrap();
    fs::write(dir.path().join(MAC), "inert, not an app").unwrap();
    fs::write(dir.path().join(WINDOWS), "inert, not an installer").unwrap();

    dir
}

fn signed(keys: &Keys, version: &str, package: &Path) -> String {
    let path = sign(&keys.secret, PASSWORD.into(), version, package).unwrap();
    assert_eq!(
        path.as_os_str(),
        format!("{}.sig", package.display()).as_str()
    );

    fs::read_to_string(path).unwrap()
}

/// Conduit 9.9.9, for `public` instead of its own key
fn updater(public: &str) -> Updater {
    let mut updater = Updater::new().unwrap();
    updater.config = serde_json::from_value(json!({
        "name": "Shoma Conduit",
        "identifier": "com.shoma.conduit",
        "updater": { "key": public, "url": "https://example.com" },
    }))
    .unwrap();
    updater.version = "9.9.9".parse().unwrap();

    updater
}

/// What the preflight says of a release with these signatures
#[cfg(target_os = "macos")]
fn preflight(public: &str, dir: &Path, mac: &str, windows: &str) -> Result<(), String> {
    let package = |file, signature| {
        let url = format!("https://example.com/{file}");
        json!({ "signature": signature, "url": url })
    };
    let (mac, windows) = (package(MAC, mac), package(WINDOWS, windows));
    let latest = json!({
        "version": "9.9.9",
        "platforms": {
            "darwin-aarch64-app": mac, "darwin-aarch64": mac,
            "windows-x86_64-nsis": windows, "windows-x86_64": windows,
        },
    });
    fs::write(dir.join("latest.json"), latest.to_string()).unwrap();

    crate::release_preflight::check(&updater(public), "conduit-v9.9.9", dir)
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
#[test]
fn the_preflight_takes_only_what_was_signed_for_this_release() {
    let dir = packages();
    let (dir, public) = (dir.path(), &*KEYS.public);
    let mac = signed(&KEYS, "9.9.9", &dir.join(MAC));
    let windows = signed(&KEYS, "9.9.9", &dir.join(WINDOWS));
    // By the four names
    preflight(public, dir, &mac, &windows).unwrap();

    let others = keys().public;
    let refused = |public, mac, windows, why: &str| {
        let error = preflight(public, dir, mac, windows).unwrap_err();
        assert!(error.contains(why), "{error}");
    };
    refused(public, &windows, &mac, "verification failed");
    refused(&others, &mac, &windows, "different key");

    fs::remove_file(dir.join(format!("{WINDOWS}.sig"))).unwrap();
    let other = signed(&KEYS, "9.9.8", &dir.join(WINDOWS));
    refused(public, &mac, &other, "is for 9.9.8, not 9.9.9");

    fs::write(dir.join(MAC), "inert, not an apq").unwrap();
    refused(public, &mac, &windows, "verification failed");
}

/// Byte by byte but for the signatures, the moment and the key: what `tauri signer sign --app-version` wrote, which is what
/// 0.3.0 reads
#[test]
fn it_writes_what_tauri_does() {
    let dir = tempdir().unwrap();
    // As the bundler names it, before it's published
    let package = dir.path().join("Shoma Conduit_9.9.9_x64-setup.exe");
    fs::write(&package, "inert").unwrap();
    let text = signed(&KEYS, "9.9.9", &package);
    let text = String::from_utf8(STANDARD.decode(text).unwrap()).unwrap();

    let lines: Vec<_> = text.split('\n').collect();
    let [untrusted, signature, trusted, global, ""] = lines[..] else {
        panic!("{text}");
    };
    assert_eq!(
        untrusted,
        "untrusted comment: signature from tauri secret key"
    );
    assert_eq!(STANDARD.decode(signature).unwrap().len(), 74);
    assert_eq!(STANDARD.decode(global).unwrap().len(), 64);
    let trusted = trusted.strip_prefix("trusted comment: timestamp:").unwrap();
    let (moment, rest) = trusted.split_once('\t').unwrap();
    assert!(moment.parse::<u64>().unwrap() > 1_790_000_000, "{moment}");
    assert_eq!(
        rest,
        "file:Shoma Conduit_9.9.9_x64-setup.exe\tversion:9.9.9"
    );
}

/// And nothing is left behind, nor said of the key or the password
#[test]
fn what_is_wrong_isnt_signed() {
    let dir = packages();
    let dir = dir.path();
    fs::write(dir.join("empty"), "").unwrap();
    let files = || {
        let files = fs::read_dir(dir).unwrap();
        let mut files: Vec<_> = files.map(|file| file.unwrap().file_name()).collect();
        files.sort();
        files
    };
    let before = files();
    let refused = |key: &str, password: &str, version, name: &str, why| {
        let error = sign(key, password.into(), version, &dir.join(name)).unwrap_err();
        let error = error.to_string();
        assert!(error.contains(why), "{name:?} {version:?}: {error}");
        assert!(!error.contains(key) && !error.contains(password), "{error}");
        assert_eq!(files(), before);
    };
    let key = &*KEYS.secret;

    for version in [
        "",
        "9.9",
        "v9.9.9",
        "09.9.9",
        " 9.9.9",
        "9.9.9\n",
        "9.9.9\tversion:1.0.0",
        "9.9.9-beta.1",
        "9.9.9+1",
    ] {
        refused(key, PASSWORD, version, MAC, "isn't a version");
    }
    for name in ["a\tversion:9.9.8", "a\nb", "a\rb", "a\0b"] {
        refused(key, PASSWORD, "9.9.9", name, "control character");
    }
    refused(key, PASSWORD, "9.9.9", "..", "no name");
    refused(key, PASSWORD, "9.9.9", "missing", "os error");
    refused(key, PASSWORD, "9.9.9", "empty", "it's empty");

    refused(key, "another password", "9.9.9", MAC, "password is wrong");
    let encoded = |text: &str| STANDARD.encode(text);
    let open = KeyPair::generate_unencrypted_keypair().unwrap().sk;
    let open = open.to_box(None).unwrap().to_string();
    let cut = key[..key.len() / 2 / 4 * 4].to_string();
    for wrong in [
        encoded(&open),
        encoded("not a key"),
        KEYS.public.clone(),
        cut,
    ] {
        refused(&wrong, PASSWORD, "9.9.9", MAC, "password is wrong");
    }
    for wrong in ["!", &format!("{key}\n"), &STANDARD.encode([0xff])] {
        refused(wrong, PASSWORD, "9.9.9", MAC, "text in base64");
    }
}

#[test]
fn a_signature_that_is_there_stays() {
    let dir = packages();
    let package = dir.path().join(WINDOWS);
    let first = signed(&KEYS, "9.9.9", &package);
    sign(&KEYS.secret, PASSWORD.into(), "9.9.9", &package).unwrap_err();

    let path = dir.path().join(format!("{WINDOWS}.sig"));
    assert_eq!(fs::read_to_string(path).unwrap(), first);
    // Both packages and the first signature
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 3);
}
