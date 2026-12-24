//! The updater's own tests, without the rest of Conduit. On Windows they have no Tauri at all; on macOS only the test in
//! `installation.rs` that asks its updater what it would replace. They install nothing, and only talk to a server of
//! their own.
#![cfg(native_window)]

#[path = "../src/installation.rs"]
mod installation;
#[path = "../src/updater/mod.rs"]
mod updater;

/// Its tests need the macOS package, which is only built there
#[cfg(target_os = "macos")]
#[path = "../examples/release_preflight/check.rs"]
mod release_preflight;

/// Windows's installer has its own place
#[test]
fn on_macos_a_build_isnt_replaced() {
    let checked = installation::check("com.shoma.conduit");
    assert_eq!(checked.is_err(), cfg!(target_os = "macos"));
}
