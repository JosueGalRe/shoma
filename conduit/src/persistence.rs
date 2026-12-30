use rsa::pkcs8::{DecodePrivateKey, EncodePrivateKey, LineEnding};
use rsa::PrivateKey;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[cfg(test)]
use std::sync::OnceLock;
use std::sync::{Mutex, MutexGuard, PoisonError};

/// Held for each use of the devices file: a revoked device would come back with another's approval written meanwhile
static DEVICES_FILE: Mutex<()> = Mutex::new(());
/// Held to revoke a device, and by a session from its permission until it has its identity
static PAIRING: Mutex<()> = Mutex::new(());

#[cfg(test)]
static DEVICE_PATH_OVERRIDE: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();
#[cfg(test)]
static CONFIG_DIR_OVERRIDE: Mutex<Option<PathBuf>> = Mutex::new(None);
#[cfg(test)]
static DEVICE_PATH_TEST_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

pub type Result<T> = std::result::Result<T, PersistenceError>;

#[derive(Debug, thiserror::Error)]
pub enum PersistenceError {
    #[error("could not determine user config directory")]
    MissingConfigDir,
    #[error("I/O error while accessing persisted RSA keys")]
    Io(#[from] std::io::Error),
    #[error("failed to encode RSA key as PKCS#8 PEM")]
    EncodeKey(#[from] rsa::pkcs8::Error),
    #[error("the approved devices file is damaged")]
    DamagedDevices,
}

pub fn get_or_generate_rsa_keys() -> Result<PrivateKey> {
    let key_path = key_path()?;

    if key_path.exists() {
        if let Ok(contents) = fs::read_to_string(&key_path) {
            if let Ok(private_key) = PrivateKey::from_pkcs8_pem(&contents) {
                return Ok(private_key);
            }
        }
    }

    generate_and_store_keys(&key_path)
}

pub fn get_hub_code() -> Result<Option<String>> {
    let token_path = token_path()?;

    if !token_path.exists() {
        return Ok(None);
    }

    let contents = fs::read_to_string(token_path)?;

    Ok(contents.lines().nth(1).and_then(token_code))
}

/// The access code a relay token carries
pub fn token_code(token: &str) -> Option<String> {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return None;
    }

    let payload = parts[1];

    // We need to pad to the nearest multiple of 4
    let mut padded = payload.to_string();
    while padded.len() % 4 != 0 {
        padded.push('=');
    }

    use base64::{engine::general_purpose::URL_SAFE, Engine as _};
    let decoded = URL_SAFE.decode(padded).unwrap_or_default();

    let json: serde_json::Value =
        serde_json::from_slice(&decoded).unwrap_or(serde_json::Value::Null);
    json.get("code")
        .and_then(|c| c.as_str())
        .map(ToString::to_string)
}

pub fn get_hub_token(hub_url: &str) -> Result<Option<String>> {
    let token_path = token_path()?;

    if !token_path.exists() {
        return Ok(None);
    }

    let contents = fs::read_to_string(token_path)?;
    let mut lines = contents.lines();

    let saved_url = lines.next();
    let saved_token = lines.next();

    match (saved_url, saved_token) {
        (Some(url), Some(token)) if url == hub_url => Ok(Some(token.to_string())),
        _ => Ok(None),
    }
}

pub fn set_hub_token(hub_url: &str, token: &str) -> Result<()> {
    let token_path = token_path()?;

    if let Some(parent) = token_path.parent() {
        fs::create_dir_all(parent)?;
    }

    fs::write(token_path, format!("{}\n{}", hub_url, token))?;
    Ok(())
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct DeviceEntry {
    pub identity: String,
    pub device: String,
    pub browser: String,
    pub last_connected: i64,
}

fn use_devices_file() -> MutexGuard<'static, ()> {
    DEVICES_FILE.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Keeps any device from being revoked meanwhile: a session that takes its identity before letting go is one that the
/// next revocation finds. Not to be held over an `await`.
pub(crate) fn hold_revocations() -> MutexGuard<'static, ()> {
    PAIRING.lock().unwrap_or_else(PoisonError::into_inner)
}

fn read_devices(device_path: &Path) -> Result<Vec<DeviceEntry>> {
    let contents = match fs::read_to_string(device_path) {
        Ok(contents) => contents,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) if error.kind() == ErrorKind::InvalidData => {
            return Err(PersistenceError::DamagedDevices)
        }
        Err(error) => return Err(error.into()),
    };

    if let Ok(devices) = serde_json::from_str::<Vec<DeviceEntry>>(&contents) {
        return Ok(devices);
    }
    if !is_legacy(&contents) {
        return Err(PersistenceError::DamagedDevices);
    }

    let devices: Vec<DeviceEntry> = contents
        .lines()
        .filter(|line| !line.is_empty())
        .map(|identity| DeviceEntry {
            identity: identity.to_string(),
            device: "Unknown".to_string(),
            browser: "Unknown".to_string(),
            last_connected: 0,
        })
        .collect();

    Ok(devices)
}

/// Whether it's what Conduit wrote before it kept names: one whole UUID per line. One that is cut makes the rest doubtful.
fn is_legacy(contents: &str) -> bool {
    // Of the ways to write a UUID, the only one this long has hyphens
    let is_identity = |line: &str| line.len() == 36 && uuid::Uuid::try_parse(line).is_ok();

    contents
        .lines()
        .filter(|line| !line.is_empty())
        .all(is_identity)
}

fn write_devices(device_path: &Path, devices: &[DeviceEntry]) -> Result<()> {
    if let Some(parent) = device_path.parent() {
        fs::create_dir_all(parent)?;
    }

    let json = serde_json::to_string_pretty(devices).map_err(|e| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!("JSON serialization failed: {e}"),
        )
    })?;
    replace_file(device_path, json.as_bytes())?;

    Ok(())
}

/// Puts `contents` in `path` whole or not at all. Only the user can read the file: on Windows, by what it inherits from
/// their profile.
pub(crate) fn replace_file(path: &Path, contents: &[u8]) -> std::io::Result<()> {
    let next = path.with_extension("tmp");
    // One that a crash left behind
    if let Err(error) = fs::remove_file(&next) {
        if error.kind() != ErrorKind::NotFound {
            return Err(error);
        }
    }

    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(&next)?;
    let written = file.write_all(contents).and_then(|()| file.sync_all());
    // Windows doesn't rename an open file
    drop(file);

    written
        .and_then(|()| fs::rename(&next, path))
        .inspect_err(|_| {
            let _ = fs::remove_file(&next);
        })
}

pub fn is_device_approved(identity: &str) -> bool {
    let Ok(device_path) = device_path() else {
        return false;
    };

    let _using = use_devices_file();
    let Ok(devices) = read_devices(&device_path) else {
        return false;
    };

    devices.iter().any(|entry| entry.identity == identity)
}

pub fn approve_device(identity: &str, device: &str, browser: &str) -> Result<()> {
    let device_path = device_path()?;
    let _using = use_devices_file();
    let mut devices = read_devices(&device_path)?;

    let now = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;

    if let Some(entry) = devices.iter_mut().find(|e| e.identity == identity) {
        entry.device = device.to_string();
        entry.browser = browser.to_string();
        entry.last_connected = now;
    } else {
        devices.push(DeviceEntry {
            identity: identity.to_string(),
            device: device.to_string(),
            browser: browser.to_string(),
            last_connected: now,
        });
    }

    write_devices(&device_path, &devices)
}

pub fn revoke_device(identity: &str) -> Result<()> {
    let device_path = device_path()?;
    let _alone = hold_revocations();
    let _using = use_devices_file();
    let mut devices = read_devices(&device_path)?;
    devices.retain(|entry| entry.identity != identity);
    write_devices(&device_path, &devices)
}

pub fn list_approved_devices() -> Result<Vec<DeviceEntry>> {
    let device_path = device_path()?;
    let _using = use_devices_file();
    read_devices(&device_path)
}

fn key_path() -> Result<PathBuf> {
    Ok(config_dir()?.join("keys.pem"))
}

pub fn preferences_path() -> Result<PathBuf> {
    Ok(config_dir()?.join("preferences.json"))
}

fn token_path() -> Result<PathBuf> {
    Ok(config_dir()?.join("token"))
}

fn config_dir() -> Result<PathBuf> {
    // Never the user's own directory in a test: one that sets no directory fails here
    #[cfg(test)]
    return Ok(CONFIG_DIR_OVERRIDE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone()
        .expect("a test that reaches the storage sets its directory"));

    #[cfg(not(test))]
    Ok(dirs::config_dir()
        .ok_or(PersistenceError::MissingConfigDir)?
        .join("Shoma"))
}

fn device_path() -> Result<PathBuf> {
    #[cfg(test)]
    if let Some(path) = DEVICE_PATH_OVERRIDE
        .get_or_init(|| Mutex::new(None))
        .lock()
        .expect("device path override should not be poisoned")
        .clone()
    {
        return Ok(path);
    }

    Ok(config_dir()?.join("devices"))
}

#[cfg(test)]
pub(crate) fn set_device_path_override(path: Option<PathBuf>) {
    *DEVICE_PATH_OVERRIDE
        .get_or_init(|| Mutex::new(None))
        .lock()
        .expect("device path override should not be poisoned") = path;
}

#[cfg(test)]
pub(crate) fn set_config_dir_override(dir: Option<PathBuf>) {
    *CONFIG_DIR_OVERRIDE
        .lock()
        .expect("config dir override should not be poisoned") = dir;
}

/// The devices file, for one test at a time. However the test ends, the next one finds no override of it.
#[cfg(test)]
pub(crate) struct DevicePathGuard {
    _alone: MutexGuard<'static, ()>,
}

#[cfg(test)]
impl Drop for DevicePathGuard {
    fn drop(&mut self) {
        set_device_path_override(None);
    }
}

#[cfg(test)]
pub(crate) fn device_path_test_guard() -> DevicePathGuard {
    let lock = DEVICE_PATH_TEST_LOCK.get_or_init(|| Mutex::new(()));

    DevicePathGuard {
        _alone: lock.lock().unwrap_or_else(PoisonError::into_inner),
    }
}

fn generate_and_store_keys(key_path: &PathBuf) -> Result<PrivateKey> {
    let mut rng = rand::rng();
    let private_key = PrivateKey::new(&mut rng, 2048).map_err(|error| {
        std::io::Error::new(
            std::io::ErrorKind::Other,
            format!("RSA key generation failed: {error}"),
        )
    })?;
    let pem = private_key.to_pkcs8_pem(LineEnding::LF)?;

    if let Some(parent) = key_path.parent() {
        fs::create_dir_all(parent)?;
    }

    fs::write(key_path, pem.as_bytes())?;

    Ok(private_key)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::export_public_key;
    use rsa::pkcs8::DecodePrivateKey;
    #[test]
    fn generated_keys_are_pkcs8_pem_and_reloadable() {
        let temp_dir = std::env::temp_dir().join(format!(
            "mimic-rsa-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("system clock should be after epoch")
                .as_nanos()
        ));
        let key_path = temp_dir.join("Shoma").join("keys.pem");

        let generated = generate_and_store_keys(&key_path).expect("key generation should work");
        let pem = fs::read_to_string(&key_path).expect("key file should be written");
        let loaded = PrivateKey::from_pkcs8_pem(&pem).expect("key file should be PKCS#8 PEM");

        assert!(pem.starts_with("-----BEGIN PRIVATE KEY-----"));
        assert_eq!(
            export_public_key(&generated).unwrap(),
            export_public_key(&loaded).unwrap()
        );

        fs::remove_dir_all(temp_dir).expect("temporary key directory should be removed");
    }

    #[test]
    fn is_device_approved_reads_identity_from_devices_file() {
        let _guard = device_path_test_guard();
        let temp_dir = temp_config_dir("mimic-devices-read-test");
        set_device_path_override(Some(temp_dir.join("Shoma").join("devices")));

        let devices_dir = temp_dir.join("Shoma");
        fs::create_dir_all(&devices_dir).expect("devices directory should be created");
        let devices = vec![
            DeviceEntry {
                identity: "device-a".to_string(),
                device: "iPhone".to_string(),
                browser: "Safari".to_string(),
                last_connected: 0,
            },
            DeviceEntry {
                identity: "device-b".to_string(),
                device: "Pixel".to_string(),
                browser: "Chrome".to_string(),
                last_connected: 0,
            },
        ];
        fs::write(
            devices_dir.join("devices"),
            serde_json::to_string_pretty(&devices).unwrap(),
        )
        .expect("devices file should be written");

        assert!(is_device_approved("device-b"));
        assert!(!is_device_approved("device-c"));

        set_device_path_override(None);
        fs::remove_dir_all(temp_dir).expect("temporary devices directory should be removed");
    }

    #[test]
    fn a_revoked_device_does_not_come_back_with_the_approval_of_another() {
        let _guard = device_path_test_guard();
        let temp_dir = temp_config_dir("shoma-devices-concurrent-test");
        set_device_path_override(Some(temp_dir.join("devices")));

        for round in 0..50 {
            let (old, new) = (format!("old-{round}"), format!("new-{round}"));
            approve_device(&old, "iPhone", "Safari").unwrap();
            std::thread::scope(|scope| {
                scope.spawn(|| approve_device(&new, "Pixel", "Chrome").unwrap());
                scope.spawn(|| revoke_device(&old).unwrap());
                scope.spawn(|| assert!(list_approved_devices().unwrap().len() >= round));
            });
            assert!(!is_device_approved(&old), "{old} came back");
            assert!(is_device_approved(&new), "{new} was lost");
        }

        set_device_path_override(None);
        fs::remove_dir_all(temp_dir).unwrap();
    }

    #[test]
    fn approve_device_appends_identity_to_devices_file() {
        let _guard = device_path_test_guard();
        let temp_dir = temp_config_dir("mimic-devices-approve-test");
        set_device_path_override(Some(temp_dir.join("Shoma").join("devices")));

        approve_device("device-a", "iPhone", "Safari").expect("device should be approved");
        approve_device("device-b", "Pixel", "Chrome").expect("second device should be approved");

        let devices = read_devices(&temp_dir.join("Shoma").join("devices"))
            .expect("devices file should be readable");
        assert_eq!(devices.len(), 2);
        assert_eq!(devices[0].identity, "device-a");
        assert_eq!(devices[0].device, "iPhone");
        assert_eq!(devices[0].browser, "Safari");
        assert!(is_device_approved("device-a"));

        set_device_path_override(None);
        fs::remove_dir_all(temp_dir).expect("temporary devices directory should be removed");
    }

    const LEGACY: &str = "3f0c6a52-9d0e-4b61-8a77-0c5f7d1e2b34\n";

    /// Runs `test` on a devices file with `contents`, in a directory of its own
    fn with_devices_file(contents: impl AsRef<[u8]>, test: impl FnOnce(&Path)) {
        let _guard = device_path_test_guard();
        let temp_dir = temp_config_dir("shoma-devices-file-test");
        fs::create_dir_all(&temp_dir).unwrap();
        let path = temp_dir.join("devices");
        fs::write(&path, contents).unwrap();
        set_device_path_override(Some(path.clone()));
        test(&path);
        set_device_path_override(None);
        fs::remove_dir_all(temp_dir).unwrap();
    }

    #[test]
    fn a_damaged_devices_file_is_never_taken_for_a_list_nor_written_over() {
        let whole = serde_json::to_string_pretty(&[DeviceEntry {
            identity: "phone".into(),
            device: "Teléfono".into(),
            browser: "Safari".into(),
            last_connected: 7,
        }])
        .unwrap();
        // Every way it can be cut, the middle of a letter included. Cut to nothing, there's nothing to lose
        let cut = (1..whole.len()).map(|end| whole.as_bytes()[..end].to_vec());
        let others = ["{}", "null", "12", "[1]", "phone one\n", "\0\0\0\0", "[]]"]
            .map(|contents| contents.as_bytes().to_vec());

        for contents in cut.chain(others) {
            with_devices_file(&contents, |path| {
                let shown = String::from_utf8_lossy(&contents);
                assert!(list_approved_devices().is_err(), "{shown}");
                assert!(!is_device_approved("phone"), "{shown}");
                assert!(approve_device("new", "iPhone", "Safari").is_err());
                assert!(revoke_device("phone").is_err());
                assert_eq!(fs::read(path).unwrap(), contents, "it was written over");
            });
        }
    }

    #[test]
    fn an_old_list_with_anything_but_whole_uuids_is_damaged() {
        let uuid = LEGACY.trim();
        for line in [
            "b7d9e1f0-1c2d-",
            "b7d9e1f0-1c2d-4e3f-9a8b-7c6d5e4f3a2",
            "b7d9e1f01c2d4e3f9a8b7c6d5e4f3a2b",
            "{b7d9e1f0-1c2d-4e3f-9a8b-7c6d5e4f3a2b}",
            "b7d9e1f0-1c2d-4e3f-9a8b-7c6d5e4f3a2g",
            " b7d9e1f0-1c2d-4e3f-9a8b-7c6d5e4f3a2b",
            "phone",
            "12",
        ] {
            for contents in [
                format!("{uuid}\n{line}"),
                format!("{uuid}\r\n{line}\r\n"),
                format!("{line}\n{uuid}\n"),
            ] {
                with_devices_file(&contents, |path| {
                    assert!(list_approved_devices().is_err(), "{contents:?}");
                    assert!(!is_device_approved(uuid) && !is_device_approved(line));
                    assert!(approve_device("new", "iPhone", "Safari").is_err());
                    assert!(revoke_device(uuid).is_err());
                    assert_eq!(fs::read_to_string(path).unwrap(), contents);
                });
            }
        }
    }

    #[test]
    fn the_old_conduits_devices_become_entries_with_the_first_change() {
        let second = "b7d9e1f0-1c2d-4e3f-9a8b-7c6d5e4f3a2b";
        for end in ["", "\n", "\r\n"] {
            with_devices_file(format!("{LEGACY}{second}{end}"), |path| {
                assert!(is_device_approved(LEGACY.trim()) && is_device_approved(second));
                revoke_device(second).unwrap();
                let stored: Vec<DeviceEntry> =
                    serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
                assert_eq!(stored.len(), 1);
                assert_eq!(stored[0].identity, LEGACY.trim());
                assert_eq!(stored[0].device, "Unknown");
            });
        }
        with_devices_file(format!("\n{LEGACY}\r\n\n"), |_| {
            assert_eq!(list_approved_devices().unwrap().len(), 1);
        });
        for empty in ["", "\n", "\r\n\r\n"] {
            with_devices_file(empty, |_| {
                assert!(list_approved_devices().unwrap().is_empty());
            });
        }
    }

    #[test]
    fn devices_that_cannot_be_stored_leave_the_file_as_it_was() {
        with_devices_file(LEGACY, |path| {
            let next = path.with_extension("tmp");
            let token = path.with_file_name("token");
            fs::write(&token, "someone's").unwrap();
            let left = |dir: &Path| {
                let mut names: Vec<_> = fs::read_dir(dir)
                    .unwrap()
                    .map(|entry| entry.unwrap().file_name())
                    .collect();
                names.sort();
                names
            };

            // The new file can't be made
            fs::create_dir_all(next.join("kept")).unwrap();
            assert!(approve_device("new", "iPhone", "Safari").is_err());
            assert!(revoke_device(LEGACY.trim()).is_err());
            assert_eq!(fs::read_to_string(path).unwrap(), LEGACY);
            assert!(next.join("kept").exists());
            fs::remove_dir_all(&next).unwrap();

            // It can't take the place of the old one
            let taken = path.with_file_name("taken");
            fs::create_dir_all(taken.join("kept")).unwrap();
            assert!(write_devices(&taken, &[]).is_err());
            assert!(taken.join("kept").exists());
            assert_eq!(left(path.parent().unwrap()), ["devices", "taken", "token"]);

            // One a crash left half written is no trouble
            fs::write(&next, "[{").unwrap();
            approve_device("new", "iPhone", "Safari").unwrap();
            assert_eq!(list_approved_devices().unwrap().len(), 2);
            assert_eq!(left(path.parent().unwrap()), ["devices", "taken", "token"]);
            assert_eq!(fs::read_to_string(token).unwrap(), "someone's");
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let mode = fs::metadata(path).unwrap().permissions().mode();
                assert_eq!(mode & 0o777, 0o600);
            }
        });
    }

    fn temp_config_dir(prefix: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "{prefix}-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("system clock should be after epoch")
                .as_nanos()
        ))
    }
}
