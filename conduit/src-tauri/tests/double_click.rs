//! What a click on the window's title bars does, from AppKit's queue to the app and with each action of the double click.
//! It needs the main thread, so this runs without the test harness.
//!
//! It creates an `NSApplication` and shows an `NSWindow`. The action is set for this process alone. Run it only in a macOS
//! guest, with `--in-macos-guest`; without it, it does nothing.

#[cfg(not(all(native_window, target_os = "macos")))]
fn main() {}

#[cfg(all(native_window, target_os = "macos"))]
fn main() {
    // Before anything of AppKit
    if !std::env::args_os().skip(1).eq(["--in-macos-guest"]) {
        println!("double_click: skipped, no test ran. It only runs in a macOS guest, with --in-macos-guest alone.");
        return;
    }
    macos::run();
}

#[cfg(all(native_window, target_os = "macos"))]
mod macos {
    use std::{
        cell::{Cell, RefCell},
        rc::Rc,
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    };

    use conduit::native::{double_click, fixtures, host, root};
    use nsh_engine::HostChannel;
    use nsh_platform_macos::{
        objc2::{
            define_class, msg_send, rc::Retained, runtime::AnyObject, DefinedClass,
            MainThreadMarker, MainThreadOnly,
        },
        objc2_app_kit::{
            NSApplication, NSApplicationActivationPolicy, NSBackingStoreType, NSEvent, NSEventMask,
            NSEventModifierFlags, NSEventType, NSView, NSWindow, NSWindowStyleMask,
        },
        objc2_foundation::{
            ns_string, NSArgumentDomain, NSDate, NSDefaultRunLoopMode, NSDictionary, NSPoint,
            NSRect, NSRunLoop, NSSize, NSString, NSUserDefaults,
        },
        AppOptions, AppView,
    };
    use serde_json::json;

    type Did = Vec<&'static str>;

    define_class!(
        // SAFETY: `NSWindow` may be subclassed, and `Recorder` has no `Drop`
        #[unsafe(super(NSWindow))]
        #[thread_kind = MainThreadOnly]
        #[name = "ConduitDoubleClickRecorder"]
        #[ivars = RefCell<Did>]
        /// Says what it's asked for instead of doing it
        struct Recorder;

        impl Recorder {
            #[unsafe(method(miniaturize:))]
            fn miniaturize(&self, _: Option<&AnyObject>) {
                self.ivars().borrow_mut().push("NSH minimizes");
            }

            #[unsafe(method(zoom:))]
            fn zoom(&self, _: Option<&AnyObject>) {
                self.ivars().borrow_mut().push("zoom");
            }

            #[unsafe(method(performWindowDragWithEvent:))]
            fn drag(&self, _: &NSEvent) {
                self.ivars().borrow_mut().push("drag");
            }
        }
    );

    const PLAIN: NSEventModifierFlags = NSEventModifierFlags::empty();
    const CONTROL: NSEventModifierFlags = NSEventModifierFlags::Control;
    const MINIMIZE: &str = "Conduit minimizes";
    /// Points of the header, from the top left corner. A dialog's title bar goes over the buttons too.
    const TITLE_BAR: (f64, f64) = (300.0, 20.0);
    const SETTINGS: (f64, f64) = (518.0, 36.0);
    const CLOSE: (f64, f64) = (568.0, 37.0);

    struct App {
        window: Retained<Recorder>,
        view: Rc<AppView>,
        host: HostChannel,
        posted: Arc<Mutex<Vec<&'static str>>>,
        passed: Cell<usize>,
        failed: Cell<usize>,
    }

    fn pump(time: Duration) {
        let end = Instant::now() + time;
        while Instant::now() < end {
            let soon = NSDate::dateWithTimeIntervalSinceNow(0.005);
            NSRunLoop::currentRunLoop().runUntilDate(&soon);
        }
    }

    impl App {
        fn start(mtm: MainThreadMarker) -> Self {
            let frame = NSRect::new(NSPoint::new(100.0, 100.0), NSSize::new(608.0, 400.0));
            let window = Recorder::alloc(mtm).set_ivars(RefCell::default());
            // SAFETY: `NSWindow`'s own initializer; closed as the test ends and released by its `Retained`
            let window: Retained<Recorder> = unsafe {
                msg_send![
                    super(window),
                    initWithContentRect: frame,
                    styleMask: NSWindowStyleMask::Borderless,
                    backing: NSBackingStoreType::Buffered,
                    defer: false
                ]
            };
            // SAFETY: as above
            unsafe { window.setReleasedWhenClosed(false) };
            let host = HostChannel::new();
            let posted = Arc::new(Mutex::new(Vec::new()));
            for (name, what) in [(host::CLOSE, "close"), (host::APPROVAL_ANSWER, "answer")] {
                let posted = posted.clone();
                host.handle(name, move |_| posted.lock().unwrap().push(what));
            }
            let minimize = {
                let posted = posted.clone();
                move || posted.lock().unwrap().push(MINIMIZE)
            };
            let view = AppView::new(
                mtm,
                AppOptions {
                    host: host.clone(),
                    size: (608, 400),
                    components: double_click::components(minimize),
                    ..AppOptions::default()
                },
            );
            window.setContentView(Some(&view.view()));
            view.load(root().into());
            window.orderFrontRegardless();
            for (name, data) in [
                (host::LANGUAGE, json!("es")),
                (
                    host::CONNECTION,
                    json!(fixtures::connection("connected").unwrap()),
                ),
            ] {
                host.send(name, data).unwrap();
            }
            pump(Duration::from_secs(1));

            Self {
                window,
                view,
                host,
                posted,
                passed: Cell::new(0),
                failed: Cell::new(0),
            }
        }

        /// Through the application's queue, which is what makes it the current event
        fn send(
            &self,
            kind: NSEventType,
            at: (f64, f64),
            clicks: isize,
            flags: NSEventModifierFlags,
        ) {
            let app = NSApplication::sharedApplication(self.window.mtm());
            let at = NSPoint::new(at.0, 400.0 - at.1);
            let event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
                kind, at, flags, 0.0, self.window.windowNumber(), None, 0, clicks, 1.0,
            )
            .unwrap();
            app.postEvent_atStart(&event, true);
            let mask = NSEventMask::LeftMouseDown
                | NSEventMask::LeftMouseDragged
                | NSEventMask::LeftMouseUp;
            let soon = NSDate::dateWithTimeIntervalSinceNow(5.0);
            // SAFETY: AppKit's own mode
            let mode = unsafe { NSDefaultRunLoopMode };
            let event = app
                .nextEventMatchingMask_untilDate_inMode_dequeue(mask, Some(&soon), mode, true)
                .expect("the click that was posted");
            assert_eq!(event.windowNumber(), self.window.windowNumber());
            app.sendEvent(&event);
        }

        /// What the last of `clicks` does: before AppKit goes on to anything else, and later
        fn click(&self, at: (f64, f64), clicks: isize, flags: NSEventModifierFlags) -> [Did; 2] {
            let mut did = Default::default();
            for click in 1..=clicks {
                did = self.press(at, click, flags);
            }

            did
        }

        fn press(&self, at: (f64, f64), click: isize, flags: NSEventModifierFlags) -> [Did; 2] {
            self.did();
            self.send(NSEventType::LeftMouseDown, at, click, flags);
            let now = self.did();
            self.send(NSEventType::LeftMouseUp, at, click, flags);
            pump(Duration::from_millis(100));

            [now, self.did()]
        }

        /// How many title bars of Conduit's there are at a point, whichever is on top
        fn title_bars(&self, at: (f64, f64)) -> usize {
            fn count(view: &NSView, at: NSPoint) -> usize {
                let is_one = view.class().name() == c"ConduitMinimizingDoubleClick"
                    && view.mouse_inRect(view.convertPoint_fromView(at, None), view.bounds());
                let inside = view.subviews().into_iter().map(|view| count(&view, at));

                usize::from(is_one) + inside.sum::<usize>()
            }

            count(&self.view.view(), NSPoint::new(at.0, 400.0 - at.1))
        }

        /// Waits until there are that many, which is what tells the dialog is there, or is gone
        fn check_title_bars(&self, what: &str, at: (f64, f64), there: usize) {
            let deadline = Instant::now() + Duration::from_secs(5);
            while self.title_bars(at) != there && Instant::now() < deadline {
                pump(Duration::from_millis(5));
            }
            if self.title_bars(at) == there {
                self.passes(what);
            } else {
                self.fails(
                    what,
                    &format!("{} title bars, not {there}", self.title_bars(at)),
                );
            }
        }

        /// What a press does as it moves by less than what NSH takes for a drag, and by more
        fn drag(&self, at: (f64, f64)) -> [Did; 2] {
            let to = |by: f64| (at.0 + by, at.1);
            self.did();
            self.send(NSEventType::LeftMouseDown, to(0.0), 1, PLAIN);
            self.send(NSEventType::LeftMouseDragged, to(2.0), 1, PLAIN);
            let near = self.did();
            self.send(NSEventType::LeftMouseDragged, to(10.0), 1, PLAIN);
            let far = self.did();
            self.send(NSEventType::LeftMouseUp, to(10.0), 1, PLAIN);
            pump(Duration::from_millis(100));

            [near, far]
        }

        /// One that fails doesn't hide the others
        fn check(&self, what: &str, did: [Did; 2], does: [&[&str]; 2]) {
            if did == does {
                self.passes(what);
            } else {
                self.fails(what, &format!("it did {did:?}, not {does:?}"));
            }
        }

        fn passes(&self, what: &str) {
            self.passed.set(self.passed.get() + 1);
            println!("test {what} ... ok");
        }

        fn fails(&self, what: &str, why: &str) {
            self.failed.set(self.failed.get() + 1);
            println!("test {what} ... FAILED: {why}");
        }

        fn did(&self) -> Did {
            let mut did = self.window.ivars().take();
            did.append(&mut self.posted.lock().unwrap());
            did
        }
    }

    /// Only in this process, over what the user has
    fn set_action(action: &str) {
        let action = NSString::from_str(action);
        let domain = NSDictionary::<NSString, AnyObject>::from_slices(
            &[ns_string!("AppleActionOnDoubleClick")],
            &[&*action],
        );
        // SAFETY: the domain of the process's arguments, which is never saved, with a string
        unsafe {
            NSUserDefaults::standardUserDefaults()
                .setVolatileDomain_forName(&domain, NSArgumentDomain);
        }
    }

    pub fn run() {
        let mtm = MainThreadMarker::new().unwrap();
        NSApplication::sharedApplication(mtm)
            .setActivationPolicy(NSApplicationActivationPolicy::Accessory);
        let app = App::start(mtm);
        app.each_click_does_its_own("the header", TITLE_BAR);
        set_action("Minimize");
        for clicks in [1, 2] {
            let did = app.click(CLOSE, clicks, PLAIN);
            app.check(&format!("Close, clicks: {clicks}"), did, [&[], &["close"]]);
        }

        app.the_second_click_is_not_for_what_the_first_opened();
        app.each_click_does_its_own("a request", CLOSE);
        app.view.stop();
        app.window.close();

        let (passed, failed) = (app.passed.get(), app.failed.get());
        let result = if failed == 0 { "ok" } else { "FAILED" };
        println!("test result: {result}. {passed} passed; {failed} failed");
        if failed > 0 {
            std::process::exit(101);
        }
    }

    impl App {
        /// The first one of a double click brings a title bar under the pointer, or something else does meanwhile
        fn the_second_click_is_not_for_what_the_first_opened(&self) {
            for (action, flags, does) in [
                ("Minimize", PLAIN, &[][..]),
                ("Minimize", CONTROL, &[]),
                ("Maximize", PLAIN, &["zoom"]),
                ("None", PLAIN, &[]),
            ] {
                set_action(action);
                let with = if flags == CONTROL {
                    " with control"
                } else {
                    ""
                };
                let case = format!("Settings, {action}{with}");
                self.check_title_bars(&format!("{case}, closed"), SETTINGS, 0);
                self.press(SETTINGS, 1, PLAIN);
                self.check_title_bars(&format!("{case}, open"), SETTINGS, 1);
                let did = self.press(SETTINGS, 2, flags);
                self.check(&format!("{case}, second click"), did, [does, &[]]);
                self.check(
                    &format!("{case}, drag"),
                    self.drag(SETTINGS),
                    [&[], &["drag"]],
                );
                if action == "Minimize" && flags == PLAIN {
                    let did = self.click(SETTINGS, 2, PLAIN);
                    self.check(&format!("{case}, both clicks"), did, [&[MINIMIZE], &[]]);
                }
                self.host.send(host::CLOSED, json!(null)).unwrap();
            }

            set_action("Minimize");
            self.check_title_bars("no request yet", CLOSE, 0);
            self.press(TITLE_BAR, 1, PLAIN);
            let request = json!({ "approvalId": "a", "device": "iPad", "browser": "Safari" });
            self.host.send(host::APPROVAL_REQUESTED, request).unwrap();
            self.check_title_bars("a request comes", CLOSE, 1);
            let did = self.press(TITLE_BAR, 2, PLAIN);
            self.check("a request that comes between both clicks", did, [&[], &[]]);
        }

        fn each_click_does_its_own(&self, place: &str, at: (f64, f64)) {
            for (action, second) in [
                ("Minimize", &[MINIMIZE][..]),
                ("Maximize", &["zoom"]),
                ("None", &[]),
            ] {
                set_action(action);
                for (clicks, flags, does) in [
                    // It may become a drag
                    (1, PLAIN, &[][..]),
                    (2, PLAIN, second),
                    // NSH moves the window from it at once
                    (3, PLAIN, &["drag"]),
                    (2, CONTROL, &[]),
                ] {
                    let with = if flags == CONTROL {
                        " with control"
                    } else {
                        ""
                    };
                    let what = format!("{place}, {action}, clicks: {clicks}{with}");
                    self.check(&what, self.click(at, clicks, flags), [does, &[]]);
                }
                let what = format!("{place}, {action}, drag");
                self.check(&what, self.drag(at), [&[], &["drag"]]);
            }
        }
    }
}
