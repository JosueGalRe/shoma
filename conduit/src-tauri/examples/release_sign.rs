//! Signs one package for the updaters: this Conduit's, and Tauri's up to 0.3.0. The `.sig` is what Tauri's CLI makes.
//!
//! `release_sign <version> <package>` writes `<package>.sig` next to it, and never over another one. The key and its
//! password come in Tauri's variables, and neither can be asked for or left out. Build it before they are there, and
//! then run the executable: `cargo run` would also give them to every build script.
//!
//! It doesn't know whether Conduit takes that key: `release_preflight` does.

use std::{
    env,
    error::Error,
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::ExitCode,
    time::SystemTime,
};

use base64::{engine::general_purpose::STANDARD, Engine};
use minisign::SecretKeyBox;
use semver::Version;
use tempfile::NamedTempFile;

type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let [version, package] = &args[..] else {
        eprintln!("usage: release_sign <version> <package>");
        return ExitCode::from(2);
    };
    let signed = secret("TAURI_SIGNING_PRIVATE_KEY").and_then(|key| {
        let password = secret("TAURI_SIGNING_PRIVATE_KEY_PASSWORD")?;
        sign(&key, password, &version.to_string_lossy(), package.as_ref())
    });
    match signed {
        Ok(signature) => {
            println!("{}", signature.display());
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{} isn't signed: {error}", package.display());
            ExitCode::FAILURE
        }
    }
}

fn secret(name: &str) -> Result<String> {
    let value = env::var_os(name).ok_or_else(|| format!("{name} isn't set"))?;

    // The error of `env::var` has the value in it
    Ok(value
        .into_string()
        .map_err(|_| format!("{name} isn't text"))?)
}

/// `key` is as `tauri signer generate` gives it, in base64. The errors of what reads it say nothing of theirs, since
/// they may have a piece of it.
pub fn sign(key: &str, password: String, version: &str, package: &Path) -> Result<PathBuf> {
    // The clients read these fields between tabs, and a comment is one line
    let name = package.file_name().ok_or("it has no name")?;
    let name = name.to_str().ok_or("its name isn't text")?;
    if name.contains(char::is_control) {
        return Err("its name has a control character".into());
    }
    if !Version::parse(version)
        .is_ok_and(|version| version.pre.is_empty() && version.build.is_empty())
    {
        return Err(format!("{version:?} isn't a version like 1.2.3").into());
    }

    let bytes = fs::read(package)?;
    if bytes.is_empty() {
        return Err("it's empty".into());
    }

    let key = STANDARD.decode(key).ok();
    let key = key.and_then(|key| String::from_utf8(key).ok());
    let key = SecretKeyBox::from(key.ok_or("the key isn't text in base64")?)
        // Without a password it would ask for one
        .into_secret_key(Some(password))
        .map_err(|_| "the key or its password is wrong")?;
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH)?;
    let trusted = format!(
        "timestamp:{}\tfile:{name}\tversion:{version}",
        now.as_secs()
    );
    let untrusted = "signature from tauri secret key";
    let signature = minisign::sign(None, &key, &bytes[..], Some(&trusted), Some(untrusted))?;

    // It gets its name once it's whole, and only if nothing has it
    let path = package.with_file_name(format!("{name}.sig"));
    let dir = path.parent().ok_or("it's in no directory")?;
    let mut file = NamedTempFile::new_in(dir)?;
    file.write_all(STANDARD.encode(signature.to_string()).as_bytes())?;
    file.as_file().sync_all()?;
    file.persist_noclobber(&path)
        .map_err(|error| format!("{}: {}", path.display(), error.error))?;

    Ok(path)
}
