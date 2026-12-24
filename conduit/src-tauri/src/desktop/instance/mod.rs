//! Only one Conduit runs at a time, whichever its app is: the one that starts later asks it to show its window, and ends.
//!
//! With the names and the messages of tauri-plugin-single-instance, so it works both ways with the versions that have
//! it. Whatever another process sends means only that: its arguments are never read, nor are this one's sent.
//!
//! Adapted from tauri-plugin-single-instance 2.5.5 (`src/platform_impl/`), under the MIT license in
//! `updater/LICENSE_MIT`:
// Copyright 2019-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

#[cfg(target_os = "macos")]
mod macos;
#[cfg(windows)]
mod windows;

use std::{io, sync::Arc, time::Duration};

#[cfg(target_os = "macos")]
use macos::claim_within;
#[cfg(target_os = "macos")]
pub use macos::Instance;
#[cfg(windows)]
use windows::claim_within;
#[cfg(windows)]
pub use windows::Instance;

/// Between two tries with one that isn't answering yet, or is ending
const PAUSE: Duration = Duration::from_millis(25);
/// For how long one tries
const PATIENCE: Duration = Duration::from_secs(10);

pub enum Claim {
    /// This is the only one, and hears the others, until it's released
    Owner(Instance),
    /// Another one is, and it said it shows itself
    Taken,
}

/// Becomes the only Conduit, unless there's one that takes the message. One that is ending doesn't: this waits for its
/// place. An error is neither: this one can't run.
pub fn claim(id: &str) -> io::Result<Claim> {
    claim_within(id, PATIENCE)
}

fn no_answer() -> io::Error {
    let error = "the Conduit that runs neither answers nor ends";

    io::Error::new(io::ErrorKind::TimedOut, error)
}

type Show = Arc<dyn Fn() -> bool + Send + Sync>;

/// Who hears that another one asks for the window. Neither gives it while it's borrowed: showing a window may bring
/// another message.
#[derive(Default)]
struct Asked {
    show: Option<Show>,
    early: bool,
}

impl Asked {
    /// Who to tell, or nobody yet: whoever listens first hears of it
    fn ask(&mut self) -> Option<Show> {
        self.early |= self.show.is_none();
        self.show.clone()
    }

    /// Gives it back if someone asked before
    fn listen(&mut self, show: Show) -> Option<Show> {
        self.show = Some(show.clone());
        std::mem::take(&mut self.early).then_some(show)
    }
}

#[cfg(test)]
mod tests {
    use std::{
        sync::{
            atomic::{AtomicUsize, Ordering},
            mpsc,
        },
        thread::JoinHandle,
    };

    use super::*;

    pub(super) fn id() -> String {
        format!("conduit-test-{}", uuid::Uuid::new_v4().simple())
    }

    pub(super) fn own(id: &str) -> Instance {
        match claim(id).unwrap() {
            Claim::Owner(instance) => instance,
            Claim::Taken => panic!("someone has {id}"),
        }
    }

    fn is_taken(id: &str) -> bool {
        matches!(claim(id).unwrap(), Claim::Taken)
    }

    /// One that runs on a thread of its own, as each process does, and tells each time it's asked. It ends when told to.
    fn running(id: &str, shows: bool) -> (mpsc::Receiver<()>, impl FnOnce()) {
        let (asks, asked) = mpsc::channel();
        let (end, ends) = mpsc::channel::<()>();
        let (ready, started) = mpsc::channel();
        let id = id.to_string();
        let thread = std::thread::spawn(move || {
            let instance = own(&id);
            instance.listen(move || asks.send(()).is_ok() && shows);
            ready.send(()).unwrap();
            pump_until(|| ends.try_recv().is_ok());
        });
        started.recv().unwrap();

        (asked, move || {
            end.send(()).unwrap();
            thread.join().unwrap();
        })
    }

    /// Takes the messages of this thread's windows, as the app's event loop does
    fn pump_until(done: impl Fn() -> bool) {
        while !done() {
            #[cfg(windows)]
            super::windows::pump();
            std::thread::yield_now();
        }
    }

    fn joined<T>(thread: JoinHandle<T>) -> T {
        pump_until(|| thread.is_finished());
        thread.join().unwrap()
    }

    #[test]
    #[cfg_attr(
        windows,
        ignore = "creates windows: only in a guest, with --include-ignored"
    )]
    fn each_one_that_starts_later_asks_the_first_to_show_itself() {
        let id = id();
        let (asked, end) = running(&id, true);
        for _ in 0..3 {
            assert!(is_taken(&id));
            asked.recv_timeout(PATIENCE).unwrap();
        }
        assert!(asked.try_recv().is_err(), "once each");

        end();
        drop(own(&id));
        drop(own(&id));
    }

    #[test]
    #[cfg_attr(
        windows,
        ignore = "creates windows: only in a guest, with --include-ignored"
    )]
    fn one_that_starts_while_the_first_isnt_listening_yet_is_heard() {
        let id = id();
        let first = own(&id);
        let later = id.clone();
        assert!(joined(std::thread::spawn(move || is_taken(&later))));

        let shown = std::sync::Arc::new(AtomicUsize::default());
        let shows = shown.clone();
        first.listen(move || shows.fetch_add(1, Ordering::SeqCst) == 0);
        assert_eq!(shown.load(Ordering::SeqCst), 1);
    }

    #[test]
    #[cfg_attr(
        windows,
        ignore = "creates windows: only in a guest, with --include-ignored"
    )]
    fn of_many_that_start_at_once_one_stays() {
        const MANY: usize = 8;
        let id = id();
        let (start, claimed) = (std::sync::Barrier::new(MANY), AtomicUsize::default());
        let owners = std::thread::scope(|scope| {
            let threads: Vec<_> = (0..MANY)
                .map(|_| {
                    scope.spawn(|| {
                        start.wait();
                        let claim = claim(&id);
                        claimed.fetch_add(1, Ordering::SeqCst);
                        // The owner stays until all have asked
                        pump_until(|| claimed.load(Ordering::SeqCst) == MANY);
                        matches!(claim.unwrap(), Claim::Owner(_))
                    })
                })
                .collect();
            let owners = threads.into_iter().map(|thread| thread.join().unwrap());
            owners.filter(|owns| *owns).count()
        });
        assert_eq!(owners, 1);
    }

    /// The user opens it again just as it ends
    #[test]
    #[cfg_attr(
        windows,
        ignore = "creates windows: only in a guest, with --include-ignored"
    )]
    fn one_that_is_ending_leaves_its_place_to_who_asks() {
        let id = id();
        let (asked, end) = running(&id, false);
        // It never passes for the only one meanwhile
        let refused = claim_within(&id, Duration::ZERO).map(|_| ()).unwrap_err();
        assert_eq!(refused.kind(), io::ErrorKind::TimedOut);
        asked.recv_timeout(PATIENCE).unwrap();

        let waits = {
            let id = id.clone();
            std::thread::spawn(move || matches!(claim(&id).unwrap(), Claim::Owner(_)))
        };
        asked.recv_timeout(PATIENCE).unwrap();
        end();
        assert!(waits.join().unwrap());
        drop(own(&id));
    }
}
