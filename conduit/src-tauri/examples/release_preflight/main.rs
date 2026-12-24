//! The last step before a release is published: whether Conduit's own updater would take these packages.
//!
//! `release_preflight <tag> <directory>`, with the packages and `latest.json` in the directory under their published
//! names. It only reads them. The key and the version are the ones built into Conduit: nothing here changes them.

#[cfg(native_window)]
mod check;
#[cfg(native_window)]
#[allow(dead_code, reason = "the updater uses it to install, not to verify")]
#[path = "../../src/installation.rs"]
mod installation;
#[cfg(native_window)]
#[allow(dead_code, reason = "only what verifies a package is for here")]
#[path = "../../src/updater/mod.rs"]
mod updater;

use std::process::ExitCode;

#[cfg(native_window)]
fn main() -> ExitCode {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let [tag, dir] = &args[..] else {
        eprintln!("usage: release_preflight <tag> <directory>");
        return ExitCode::from(2);
    };
    let tag = tag.to_string_lossy();
    let checked = updater::Updater::new().and_then(|updater| {
        if updater.config.version.to_string() != env!("CARGO_PKG_VERSION") {
            return Err("tauri.conf.json and Cargo.toml have different versions".into());
        }
        check::check(&updater, &tag, dir.as_ref())
    });
    if let Err(error) = checked {
        eprintln!("{tag} can't be published: {error}");
        return ExitCode::FAILURE;
    }
    println!("{tag}: Conduit's updater takes both packages");

    ExitCode::SUCCESS
}

/// There's no updater here, so nothing can be checked
#[cfg(not(native_window))]
fn main() -> ExitCode {
    eprintln!("release_preflight only works on macOS and Windows");

    ExitCode::FAILURE
}
