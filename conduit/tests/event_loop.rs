//! That Tao's own event loop goes back to AppKit when something waits to run alone, as macOS's password dialog does. It
//! needs the main thread, so this runs without the test harness.
//!
//! It runs an `NSApplication` with Tao's loop, and no window, tray, service or dialog: what runs alone here only takes a
//! turn of the main thread. It ends by itself, also if AppKit never gets its turn. Run it only in a macOS guest, with
//! `--in-macos-guest`; without it, it does nothing.

#[cfg(not(all(native_window, target_os = "macos")))]
fn main() {}

#[cfg(all(native_window, target_os = "macos"))]
fn main() {
    // Before anything of AppKit
    if !std::env::args_os().skip(1).eq(["--in-macos-guest"]) {
        println!("event_loop: skipped, no test ran. It only runs in a macOS guest, with --in-macos-guest alone.");
        return;
    }
    macos::what_runs_alone_has_its_turn_of_appkits_loop();
    println!("test result: ok. 1 passed");
}

#[cfg(all(native_window, target_os = "macos"))]
mod macos {
    use std::{
        sync::{
            atomic::{AtomicUsize, Ordering},
            mpsc::{self, RecvTimeoutError, TryRecvError},
            Arc,
        },
        time::Duration,
    };

    use conduit::{
        desktop::{self, Desktop, Main},
        native::app::App,
        preferences::PreferencesFile,
    };
    use nsh_platform_macos::objc2_foundation::{NSDate, NSDefaultRunLoopMode, NSRunLoop};
    use tao::{
        event::{Event, StartCause},
        event_loop::ControlFlow,
        platform::run_return::EventLoopExtRunReturn,
    };

    /// Until the end is asked: one for each thing left for the main thread, and one after each that ran alone
    const EVENTS: usize = 6;
    /// Tao would never stop taking them
    const TOO_MANY: usize = 1000;
    const TOO_LONG: Duration = Duration::from_secs(20);

    /// Whatever the main thread is stuck in, and with nothing left behind
    fn fail(why: &str) -> ! {
        eprintln!("event_loop: FAILED: {why}");
        // SAFETY: ends the process, without the exit handlers that AppKit may be using on the main thread
        unsafe { libc::_exit(101) }
    }

    pub fn what_runs_alone_has_its_turn_of_appkits_loop() {
        let (_done, is_done) = mpsc::channel::<()>();
        std::thread::spawn(move || {
            if is_done.recv_timeout(TOO_LONG) == Err(RecvTimeoutError::Timeout) {
                fail("AppKit's loop never got its turn, or a step failed above");
            }
        });
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let (mut event_loop, app) =
            desktop::create(runtime.handle().clone(), PreferencesFile::new(None));
        let heard = Arc::new(AtomicUsize::new(0));
        let steps = {
            let (app, heard) = (app.clone(), heard.clone());
            std::thread::spawn(move || follow_steps(&app, &heard))
        };

        let running = app.clone();
        let code = event_loop.run_return(move |event, _, flow| match event {
            Event::NewEvents(StartCause::Init) => *flow = ControlFlow::Wait,
            event => {
                if matches!(event, Event::UserEvent(()))
                    && heard.fetch_add(1, Ordering::SeqCst) + 1 > TOO_MANY
                {
                    fail("Tao's loop feeds itself");
                }
                if *flow != ControlFlow::Exit && !running.hear(event, |_| {}) {
                    *flow = ControlFlow::Exit;
                }
            }
        });
        app.finish();
        let (late, heard) = steps.join().unwrap();

        assert_eq!(code, 0);
        assert_eq!(late.try_recv(), Err(TryRecvError::Disconnected));
        assert!(heard <= EVENTS, "{heard} events");
    }

    /// From another thread, as who installs the update. Gives what was left to run alone as the end was asked, and the
    /// events until then.
    fn follow_steps(app: &Desktop, heard: &Arc<AtomicUsize>) -> (mpsc::Receiver<()>, usize) {
        let (says, said) = mpsc::channel();
        let hears = heard.clone();
        let tells = says.clone();
        app.on_main_alone(move |app| {
            // As a dialog: AppKit's loop goes on within it, and Tao's hears what others leave
            let before = hears.load(Ordering::SeqCst);
            let other = app.clone();
            let shows = tells.clone();
            let posts = std::thread::spawn(move || {
                other.post(Main::Run(Box::new(move |_| shows.send("later").unwrap())))
            });
            while hears.load(Ordering::SeqCst) == before {
                let soon = NSDate::dateWithTimeIntervalSinceNow(0.01);
                // SAFETY: Foundation's own mode
                let mode = unsafe { NSDefaultRunLoopMode };
                NSRunLoop::currentRunLoop().runMode_beforeDate(mode, &soon);
            }
            assert!(posts.join().unwrap());
            tells.send("alone").unwrap();
        });
        // What came meanwhile didn't run in the middle of it
        assert_eq!(said.recv(), Ok("alone"));
        assert_eq!(said.recv(), Ok("later"));

        app.on_main_alone(move |_| says.send("again").unwrap());
        assert_eq!(said.recv(), Ok("again"));

        // The end is asked before it has its turn
        let (runs, late) = mpsc::channel();
        let (counts, counted) = mpsc::channel();
        let heard = heard.clone();
        app.post(Main::Run(Box::new(move |app| {
            app.on_main_alone(move |_| runs.send(()).unwrap());
            app.post(Main::Quit);
            counts.send(heard.load(Ordering::SeqCst)).unwrap();
        })));

        (late, counted.recv().unwrap())
    }
}
