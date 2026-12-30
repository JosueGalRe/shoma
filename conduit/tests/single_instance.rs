//! The single instance's own tests, and that a Conduit that ends leaves its place. They have identifiers of their own, so
//! they never meet a Conduit that runs.
//!
//! On Windows they create windows for its messages, which are never shown. So there they are ignored, and only a guest runs
//! them, with `--include-ignored`. On macOS they have only sockets.
#![cfg(native_window)]

use std::{sync::mpsc, time::Duration};

use conduit::{
    desktop::{Desktop, Main},
    preferences::PreferencesFile,
};
use instance::Claim;

// The second look isn't here
#[allow(dead_code)]
#[path = "../src/desktop/instance/mod.rs"]
mod instance;

#[test]
#[cfg_attr(
    windows,
    ignore = "creates windows: only in a guest, with --include-ignored"
)]
fn one_that_opens_as_it_ends_takes_its_place() {
    let id = format!("conduit-test-{}", uuid::Uuid::new_v4().simple());
    let Claim::Owner(mut instance) = instance::claim(&id).unwrap() else {
        panic!("someone has {id}");
    };
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let app = Desktop::new(
        || {},
        runtime.handle().clone(),
        nsh_engine::HostChannel::new(),
        PreferencesFile::new(None),
    );
    let (asks, asked) = mpsc::channel();
    let shows = app.clone();
    instance.listen(move || {
        let shows = shows.post(Main::Show);
        let _ = asks.send(shows);
        shows
    });
    app.post(Main::Quit);
    let other = std::thread::spawn(move || {
        let claimed = instance::claim(&id).unwrap();
        matches!(claimed, Claim::Owner(_))
    });
    // On Windows it waits for this thread, which never answers
    if cfg!(target_os = "macos") {
        assert!(!asked.recv_timeout(Duration::from_secs(5)).unwrap());
    }
    assert!(app.next().is_some_and(|main| !app.handle(main)));
    app.finish();
    instance.release();
    assert!(other.join().unwrap());
    assert!(asked.try_iter().all(|shows| !shows));
}
