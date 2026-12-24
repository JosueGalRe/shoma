//! The single instance in Tauri's app, in the builds that have this host: instead of its plugin, so both hosts tell who's
//! the only one the same way.

use std::sync::{Mutex, PoisonError};

use tauri::{AppHandle, Manager, RunEvent, Runtime};

use super::instance::Instance;

/// Whether the app's end was asked, in Tauri's state
#[derive(Default)]
struct Ends(Mutex<bool>);

/// Before the services: gives the code to exit with if an older Conduit has started too
pub fn check(instance: &Instance) -> Result<(), i32> {
    match instance.is_heard() {
        Ok(true) => Ok(()),
        Ok(false) => {
            tracing::info!("an older Conduit started at the same time, and shows its window");
            Err(0)
        }
        Err(error) => {
            tracing::error!(%error, "nobody would hear the other instances");
            Err(1)
        }
    }
}

/// Follows the app as it starts and ends. The instance isn't released at the end, but goes with the process: Tauri still
/// cleans up after its last event, and the services stop with it.
pub fn follow<R: Runtime>(
    instance: &Instance,
    app: &AppHandle<R>,
    event: &RunEvent,
    show: fn(&AppHandle<R>),
) {
    match event {
        // The windows exist since now, for who asked before too
        RunEvent::Ready => listen(instance, app, show),
        // Without a code it's prevented, as the last window closes
        RunEvent::ExitRequested { code: Some(_), .. } | RunEvent::Exit => ends(app),
        _ => {}
    }
}

fn listen<R: Runtime>(instance: &Instance, app: &AppHandle<R>, show: fn(&AppHandle<R>)) {
    app.manage(Ends::default());
    let app = app.clone();
    let main = std::thread::current().id();
    instance.listen(move || {
        let state = app.state::<Ends>();
        let ends = state.0.lock().unwrap_or_else(PoisonError::into_inner);
        if *ends {
            return false;
        }
        // Nothing ends meanwhile on the thread that does it, and showing a window there may bring another message
        if std::thread::current().id() == main {
            drop(ends);
        }
        let shows = app.clone();

        app.run_on_main_thread(move || show(&shows)).is_ok()
    });
}

/// From here on nobody is told that the window shows. Before asking Tauri to exit, so whatever was promised is shown first.
pub fn ends<R: Runtime>(app: &AppHandle<R>) {
    if let Some(ends) = app.try_state::<Ends>() {
        *ends.0.lock().unwrap_or_else(PoisonError::into_inner) = true;
    }
}

/// With Tauri's mock runtime, which has neither an event loop of the system nor windows. It takes a task each second.
#[cfg(all(test, target_os = "macos"))]
mod tests {
    use std::{
        sync::{mpsc, Arc},
        time::{Duration, Instant},
    };

    use tauri::{
        test::{mock_builder, mock_context, noop_assets, MockRuntime},
        window::WindowBuilder,
    };

    use super::*;
    use crate::desktop::instance::{self, Claim};

    #[derive(Default)]
    struct Shown(Mutex<usize>);

    fn show(app: &AppHandle<MockRuntime>) {
        assert!(app.get_window("main").is_some(), "there's nothing to show");
        *app.state::<Shown>().0.lock().unwrap() += 1;
    }

    #[test]
    fn who_asks_is_shown_the_window_once_there_is_one_and_until_the_end_is_asked() {
        let id = format!("conduit-test-{}", uuid::Uuid::new_v4().simple());
        let claim = {
            let id = id.clone();
            move || matches!(instance::claim(&id).unwrap(), Claim::Owner(_))
        };
        let Claim::Owner(instance) = instance::claim(&id).unwrap() else {
            panic!("someone has {id}");
        };
        let app = mock_builder()
            .manage(Shown::default())
            .setup(|app| {
                WindowBuilder::new(app, "main").build()?;
                Ok(())
            })
            .build(mock_context(noop_assets()))
            .unwrap();
        check(&instance).unwrap();
        // Before there's any window
        assert!(!claim());

        let handle = app.handle().clone();
        let shown = move || *handle.state::<Shown>().0.lock().unwrap();
        let (ready, is_ready) = mpsc::channel();
        let (refused, is_refused) = mpsc::channel();
        let ended = Arc::new(Mutex::new(false));
        let driver = {
            let (app, shown, ended) = (app.handle().clone(), shown.clone(), ended.clone());
            std::thread::spawn(move || {
                is_ready.recv().unwrap();
                assert_eq!(shown(), 1, "the early one");
                assert!(!claim());
                // An exit that is prevented, as the last window closes, changes nothing
                app.get_window("main").unwrap().destroy().unwrap();
                is_refused.recv().unwrap();
                assert!(!claim());

                ends(&app);
                let next = std::thread::spawn(move || {
                    let owns = claim();
                    (owns, *ended.lock().unwrap())
                });
                app.get_window("other").unwrap().destroy().unwrap();
                next
            })
        };
        let mut exits = 0;
        let ended_now = ended.clone();
        let started = Instant::now();
        app.run(move |app, event| {
            // The mock runtime has no other way to end if the driver fails
            assert!(started.elapsed() < Duration::from_secs(30), "it never ends");
            follow(&instance, app, &event, show);
            match event {
                RunEvent::Ready => ready.send(()).unwrap(),
                RunEvent::ExitRequested { api, .. } if exits == 0 => {
                    exits += 1;
                    api.prevent_exit();
                    WindowBuilder::new(app, "other").build().unwrap();
                    refused.send(()).unwrap();
                }
                // The instance goes after this, with the closure
                RunEvent::Exit => *ended_now.lock().unwrap() = true,
                _ => {}
            }
        });
        let (owns, had_ended) = driver.join().unwrap().join().unwrap();
        assert!(
            owns && had_ended,
            "it took the place of one that hadn't ended"
        );
        assert_eq!(shown(), 3);
    }
}
