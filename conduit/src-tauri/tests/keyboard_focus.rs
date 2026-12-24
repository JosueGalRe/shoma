//! The keyboard's focus as macOS moves it, and the accessibility tree AppKit exposes of the window, without VoiceOver.
//! NSH's headless driver takes the elements in the order they were written and the focus off what a dialog covers; AppKit
//! sorts them by where they are, and leaves it there. It needs the main thread, so this runs without the test harness.
//!
//! It creates an `NSApplication` and an `NSWindow`, which exists in the window server though it's never shown. Run it only
//! in a macOS guest, with `--in-macos-guest`; without it, it does nothing.

#[cfg(not(all(native_window, target_os = "macos")))]
fn main() {}

#[cfg(all(native_window, target_os = "macos"))]
fn main() {
    // Before anything of AppKit
    if !std::env::args_os().skip(1).eq(["--in-macos-guest"]) {
        println!("keyboard_focus: skipped, no test ran. It only runs in a macOS guest, with --in-macos-guest alone.");
        return;
    }
    macos::run();
}

#[cfg(all(native_window, target_os = "macos"))]
mod macos {
    use std::{
        cell::Cell,
        ptr::NonNull,
        rc::Rc,
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    };

    use block2::RcBlock;
    use conduit::{
        native::{fixtures, host, root},
        updates::{Failure, Stage, Status},
    };
    use nsh_engine::HostChannel;
    use nsh_platform_macos::{
        objc2::{rc::Retained, runtime::AnyObject, MainThreadMarker, MainThreadOnly, Message},
        objc2_app_kit::{
            NSAccessibility, NSApplication, NSApplicationActivationPolicy, NSBackingStoreType,
            NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSObjectNSAccessibility,
            NSView, NSWindow, NSWindowStyleMask,
        },
        objc2_foundation::{NSDate, NSNumber, NSPoint, NSRect, NSRunLoop, NSSize, NSString},
        AppOptions, AppView,
    };
    use serde_json::json;

    type Key = (&'static str, u16, NSEventModifierFlags);
    const PLAIN: NSEventModifierFlags = NSEventModifierFlags::empty();
    const TAB: Key = ("\t", 48, PLAIN);
    const BACK: Key = ("\u{19}", 48, NSEventModifierFlags::Shift);
    const RETURN: Key = ("\r", 36, PLAIN);
    const SPACE: Key = (" ", 49, PLAIN);
    const ESCAPE: Key = ("\u{1b}", 53, PLAIN);
    const DOWN: Key = ("\u{f701}", 125, PLAIN);

    // Each with its place, which tells a dialog's button from the main window's
    const OPEN_SETTINGS: &str = "Ajustes (499, 17)";
    const OPEN_DEVICES: &str = "Dispositivos vinculados";
    const SETTINGS: [&str; 5] = [
        "Cerrar (54, 71)",
        "Idioma (354, 137)",
        "Iniciar Conduit con el sistema (489, 221)",
        "GitHub",
        "Buscar actualizaciones (298, 277)",
    ];
    const DEVICES: [&str; 3] = [
        "Cerrar (56, 60)",
        "Revocar iPhone · Safari (415, 184)",
        "Revocar Android · Chrome (415, 260)",
    ];
    const SPANISH: &str = "Español (354, 185)";
    const ENGLISH: &str = "Inglés (354, 233)";
    const QUESTION: [&str; 2] = ["Cancelar (84, 281)", "Revocar (311, 281)"];
    const REQUEST: [&str; 2] = ["Rechazar (84, 281)", "Autorizar (311, 281)"];
    const OFFER: [&str; 3] = [
        "Novedades de esta versión (76, 165)",
        "Más tarde (84, 314)",
        "Instalar ahora (311, 314)",
    ];
    const BAR: &str = "Descargando la actualización (84, 229)";
    const FAILED: [&str; 2] = ["Más tarde (84, 281)", "Reintentar (311, 281)"];

    struct App {
        view: Rc<AppView>,
        window: Retained<NSWindow>,
        host: HostChannel,
        posted: Arc<Mutex<Vec<&'static str>>>,
        /// No shortcut took the last key
        left: Rc<Cell<bool>>,
        keys: Option<Retained<AnyObject>>,
    }

    fn pump(time: Duration) {
        let end = Instant::now() + time;
        while Instant::now() < end {
            let soon = NSDate::dateWithTimeIntervalSinceNow(0.005);
            NSRunLoop::currentRunLoop().runUntilDate(&soon);
        }
    }

    fn views(view: &NSView, found: &mut Vec<Retained<NSView>>) {
        found.push(view.retain());
        for view in view.subviews() {
            views(&view, found);
        }
    }

    /// The texts in an element, in order. The ones without a view of their own are only among its accessibility children.
    fn values(view: &NSView, found: &mut Vec<String>) {
        for child in view.accessibilityChildren().iter().flatten() {
            let Ok(child) = child.downcast::<NSView>() else {
                continue;
            };
            let value = child.accessibilityValue();
            if let Some(Ok(value)) = value.map(|value| value.downcast::<NSString>()) {
                found.push(value.to_string());
            }
            values(&child, found);
        }
    }

    /// Each element AppKit exposes in `view`, with its role
    fn elements(view: &NSView, found: &mut Vec<String>) {
        for child in view.accessibilityChildren().iter().flatten() {
            let Ok(child) = child.downcast::<NSView>() else {
                continue;
            };
            if child.isAccessibilityElement() {
                let value = || child.accessibilityValue()?.downcast::<NSString>().ok();
                let name = child.accessibilityLabel().or_else(value);
                if let (Some(role), Some(name)) = (child.accessibilityRole(), name) {
                    found.push(format!("{role} {name}"));
                }
            }
            elements(&child, found);
        }
    }

    impl App {
        /// The connected window with two devices
        fn start() -> Self {
            let mtm = MainThreadMarker::new().unwrap();
            let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(608.0, 400.0));
            // SAFETY: a plain window, closed as the test ends and released by its `Retained`
            let window = unsafe {
                let window = NSWindow::initWithContentRect_styleMask_backing_defer(
                    NSWindow::alloc(mtm),
                    frame,
                    NSWindowStyleMask::Borderless,
                    NSBackingStoreType::Buffered,
                    false,
                );
                window.setReleasedWhenClosed(false);
                window
            };
            let host = HostChannel::new();
            let posted = Arc::new(Mutex::new(Vec::new()));
            for name in [
                host::SET_AUTOSTART,
                host::SET_LANGUAGE,
                host::CHECK_UPDATE,
                host::INSTALL_UPDATE,
                host::DISMISS_UPDATE,
                host::REVOKE_DEVICE,
                host::APPROVAL_ANSWER,
                host::CLOSE,
            ] {
                let posted = posted.clone();
                host.handle(name, move |_| posted.lock().unwrap().push(name));
            }
            let view = AppView::new(
                mtm,
                AppOptions {
                    host: host.clone(),
                    size: (608, 400),
                    ..AppOptions::default()
                },
            );
            let content = view.view();
            content.setFrame(frame);
            window.setContentView(Some(&content));
            window.makeFirstResponder(content.subviews().firstObject().as_deref().map(|v| &**v));
            view.load(root().into());
            let left = Rc::new(Cell::new(false));
            let leave = left.clone();
            let block = RcBlock::new(move |event: NonNull<NSEvent>| {
                leave.set(true);
                event.as_ptr()
            });
            let mask = NSEventMask::KeyDown | NSEventMask::KeyUp;
            // SAFETY: the block returns the event it got
            let keys =
                unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &block) };
            let app = Self {
                view,
                window,
                host,
                posted,
                left,
                keys,
            };
            app.send(host::LANGUAGE, json!("es"));
            app.send(host::CODE, json!("726384"));
            app.send(host::CODE_VISIBLE, json!(true));
            app.send(host::WEB_URL, json!("https://loom.example"));
            app.send(host::AUTOSTART, json!({ "enabled": false }));
            app.send(host::DEVICES, json!(fixtures::devices("devices")[..2]));
            let connected = fixtures::connection("connected").unwrap();
            app.send(host::CONNECTION, connected);
            app.shows("Copiar código");
            app
        }

        fn send(&self, name: &str, data: serde_json::Value) {
            self.host.send(name, data).unwrap();
        }

        /// The label of `view`, an option's being its value, and where it is
        fn name(&self, view: &NSView) -> Option<String> {
            let value = || view.accessibilityValue()?.downcast::<NSString>().ok();
            let label = view.accessibilityLabel().or_else(value)?;
            let at = view.convertRect_toView(view.bounds(), Some(&self.view.view()));
            let top = 400.0 - at.origin.y - at.size.height;
            Some(format!(
                "{label} ({:.0}, {:.0})",
                at.origin.x.floor(),
                top.floor()
            ))
        }

        fn find(&self, name: &str) -> Option<Retained<NSView>> {
            let mut found = Vec::new();
            views(&self.view.view(), &mut found);
            found
                .into_iter()
                .find(|view| self.name(view).is_some_and(|full| full.starts_with(name)))
        }

        fn until(&self, what: &str, done: impl Fn() -> bool) {
            let end = Instant::now() + Duration::from_secs(5);
            while !done() {
                assert!(Instant::now() < end, "{what}; on {:?}", self.focused());
                pump(Duration::from_millis(5));
            }
        }

        fn shows(&self, name: &str) {
            self.until(&format!("no {name}"), || self.find(name).is_some());
        }

        /// Gone, with whatever took it away over
        fn hides(&self, name: &str) {
            self.until(&format!("still {name}"), || self.find(name).is_none());
        }

        fn focused(&self) -> Option<String> {
            let responder = self.window.firstResponder()?;
            self.name(responder.downcast_ref::<NSView>()?)
        }

        fn press(&self, (characters, code, modifiers): Key) {
            for kind in [NSEventType::KeyDown, NSEventType::KeyUp] {
                let characters = NSString::from_str(characters);
                let event = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode(
                    kind, NSPoint::new(0.0, 0.0), modifiers, 0.0, self.window.windowNumber(), None, &characters, &characters, false, code,
                )
                .unwrap();
                // The application gives it to the shortcuts, and to its key window, which this one isn't
                self.left.set(false);
                NSApplication::sharedApplication(self.window.mtm()).sendEvent(&event);
                if self.left.get() {
                    self.window.sendEvent(&event);
                }
            }
        }

        /// With the accessibility action, which leaves the focus where it was. A physical click takes it off on macOS.
        fn click(&self, name: &str) {
            assert!(
                self.find(name).unwrap().accessibilityPerformPress(),
                "{name}"
            );
        }

        fn reaches(&self, key: Key, name: &str) {
            self.press(key);
            self.is_on(name);
        }

        fn has_focus(&self, name: &str) -> bool {
            self.focused()
                .is_some_and(|focused| focused.starts_with(name))
        }

        fn is_on(&self, name: &str) {
            self.until(&format!("not on {name}"), || self.has_focus(name));
        }

        /// Only there: the focus moves on as soon as something takes the key
        fn press_on(&self, key: Key, name: &str) {
            if self.has_focus(name) {
                self.press(key);
            }
        }

        fn unfocus(&self) {
            let root = self.view.view().subviews().firstObject();
            self.window
                .makeFirstResponder(root.as_deref().map(|view| &**view));
        }

        fn focus(&self, name: &str) {
            for _ in 0..20 {
                if self.has_focus(name) {
                    return;
                }
                self.press(TAB);
                pump(Duration::from_millis(5));
            }
            panic!("Tab never reaches {name}");
        }

        /// Asks whether to revoke `device`. The list ignores a press for a moment after what covered it, even one it says
        /// it took, so this repeats it until the question is there. The key never gets to the question's own buttons.
        fn asks_to_revoke(&self, device: &str) {
            self.focus(device);
            self.until("no question", || {
                self.press_on(RETURN, device);
                self.find(QUESTION[0]).is_some()
            });
            assert!(!self.posted().contains(&host::REVOKE_DEVICE));
        }

        /// The dialog that has just opened has the keyboard and none of its `controls` does, and Tab goes round them
        fn goes_round(&self, controls: &[&str], first: Key) {
            self.until("something kept the focus", || self.focused().is_none());
            for key in [RETURN, SPACE] {
                self.press(key);
            }
            pump(Duration::from_millis(30));
            assert_eq!(self.focused(), None);
            let mut there: Vec<_> = controls.to_vec();
            if first == BACK {
                there.reverse();
            }
            for name in there.iter().chain(there.first()) {
                self.reaches(first, name);
            }
            // The other way, from the first of them
            let back = if first == TAB { BACK } else { TAB };
            for name in there.iter().rev() {
                self.reaches(back, name);
            }
        }

        fn posted(&self) -> Vec<&'static str> {
            std::mem::take(&mut self.posted.lock().unwrap())
        }
    }

    pub fn run() {
        let app = NSApplication::sharedApplication(MainThreadMarker::new().unwrap());
        app.setActivationPolicy(NSApplicationActivationPolicy::Prohibited);
        let app = App::start();
        app.dialogs_take_the_focus_and_give_it_back();
        app.questions_take_it_from_a_dialog();
        app.the_languages_take_it_and_give_it_back();
        app.a_request_interrupts_the_languages();
        app.every_list_starts_at_close();
        app.an_update_takes_it_until_it_ends();
        app.only_the_dialog_on_top_is_read();
        app.view.stop();
        app.window.close();
        // SAFETY: the monitor `start` added
        unsafe { NSEvent::removeMonitor(app.keys.as_deref().unwrap()) };
        println!("test result: ok. 7 passed");
    }

    impl App {
        fn dialogs_take_the_focus_and_give_it_back(&self) {
            for (opener, controls) in [(OPEN_SETTINGS, &SETTINGS[..]), (OPEN_DEVICES, &DEVICES)] {
                for first in [TAB, BACK] {
                    // With the accessibility action, when nothing had the focus and when another control did
                    for before in [None, Some("Copiar código")] {
                        if let Some(before) = before {
                            self.focus(before);
                        }
                        self.click(opener);
                        self.shows(controls[0]);
                        self.goes_round(controls, first);
                        self.press(ESCAPE);
                        self.hides(controls[0]);
                        match before {
                            Some(before) => self.is_on(before),
                            None => assert_eq!(self.focused(), None),
                        }
                    }
                    self.focus(opener);
                    self.press(RETURN);
                    self.shows(controls[0]);
                    self.goes_round(controls, first);
                    self.press(ESCAPE);
                    self.hides(controls[0]);
                    self.is_on(opener);
                    self.unfocus();
                }
            }
            assert!(self.posted().is_empty());
        }

        /// A request comes up. Escape leaves it there, and the keyboard answers it.
        fn is_interrupted(&self, id: &str) {
            let request = json!({ "approvalId": id, "device": "iPad", "browser": "Safari" });
            self.send(host::APPROVAL_REQUESTED, request);
            self.shows(REQUEST[0]);
            self.goes_round(&REQUEST, TAB);
            self.press(ESCAPE);
            self.reaches(TAB, REQUEST[1]);
            self.reaches(BACK, REQUEST[0]);
            assert!(self.posted().is_empty());
            // It takes no answer in its first moment
            self.until("no answer", || {
                self.press_on(RETURN, REQUEST[0]);
                self.posted() == [host::APPROVAL_ANSWER]
            });
            self.hides(REQUEST[0]);
        }

        fn questions_take_it_from_a_dialog(&self) {
            self.focus(OPEN_SETTINGS);
            self.is_interrupted("over the window");
            self.is_on(OPEN_SETTINGS);

            self.press(RETURN);
            self.shows(SETTINGS[0]);
            self.focus(SETTINGS[2]);
            self.is_interrupted("over the settings");
            self.is_on(SETTINGS[2]);
            self.press(ESCAPE);
            self.hides(SETTINGS[0]);
            self.is_on(OPEN_SETTINGS);

            self.focus(OPEN_DEVICES);
            self.press(RETURN);
            self.shows(DEVICES[0]);
            self.asks_to_revoke(DEVICES[2]);
            self.goes_round(&QUESTION, TAB);
            self.press(ESCAPE);
            self.hides(QUESTION[0]);
            self.is_on(DEVICES[2]);

            // The question leaves for the request and comes back after it
            self.asks_to_revoke(DEVICES[2]);
            self.focus(QUESTION[1]);
            self.is_interrupted("over the question");
            self.shows(QUESTION[0]);
            self.goes_round(&QUESTION, BACK);
            self.press(ESCAPE);
            self.hides(QUESTION[0]);
            self.is_on(DEVICES[2]);
            self.focus(DEVICES[0]);
            self.press(SPACE);
            self.hides(DEVICES[0]);
            self.is_on(OPEN_DEVICES);
        }

        fn the_languages_take_it_and_give_it_back(&self) {
            self.focus(OPEN_SETTINGS);
            self.press(RETURN);
            self.shows(SETTINGS[0]);
            self.reaches(TAB, SETTINGS[0]);
            self.reaches(TAB, SETTINGS[1]);
            for (open, leave) in [(RETURN, ESCAPE), (SPACE, TAB), (DOWN, BACK)] {
                self.press(open);
                self.is_on(SPANISH);
                self.reaches(DOWN, ENGLISH);
                self.press(leave);
                self.is_on(SETTINGS[1]);
                self.hides(ENGLISH);
            }
            assert!(self.posted().is_empty());
            self.press(RETURN);
            self.is_on(SPANISH);
            self.reaches(DOWN, ENGLISH);
            self.press(RETURN);
            self.is_on(SETTINGS[1]);
            self.hides(ENGLISH);
            assert_eq!(self.posted(), [host::SET_LANGUAGE]);
            self.reaches(TAB, SETTINGS[2]);
            self.reaches(BACK, SETTINGS[1]);
            self.reaches(BACK, SETTINGS[0]);
            self.press(RETURN);
            self.hides(SETTINGS[0]);
            self.is_on(OPEN_SETTINGS);
        }

        fn a_request_interrupts_the_languages(&self) {
            self.press(RETURN);
            self.shows(SETTINGS[0]);
            self.focus(SETTINGS[1]);
            self.press(RETURN);
            self.is_on(SPANISH);
            self.is_interrupted("over the languages");
            assert!(self.find(ENGLISH).is_none());
            self.is_on(SETTINGS[1]);
            self.press(ESCAPE);
            self.hides(SETTINGS[0]);
            self.is_on(OPEN_SETTINGS);
        }

        fn update(&self, stage: Stage) {
            let release = fixtures::release("update-flow").unwrap();
            self.send(host::UPDATE, json!(Status { release, stage }));
        }

        /// What AppKit exposes of the notes with the keyboard on them
        fn the_notes_are_read(&self) {
            self.focus(OFFER[0]);
            let notes = self.find(OFFER[0]).unwrap();
            assert!(notes.isAccessibilityElement());
            assert_eq!(
                notes.accessibilityRole().unwrap().to_string(),
                "AXScrollArea"
            );
            let mut read = Vec::new();
            values(&notes, &mut read);
            assert_eq!(read.first().map(String::as_str), Some("Added"));
            assert_eq!(read.last().map(String::as_str), Some("fix: la última"));
            // AppKit's answer, which may be none for a window that isn't the key one
            let focused = self.window.accessibilityFocusedUIElement();
            let on_notes = focused
                .and_then(|focused| focused.downcast::<NSView>().ok())
                .is_some_and(|focused| focused == notes);
            println!("AXFocusedUIElement is the notes: {on_notes}");
        }

        fn an_update_takes_it_until_it_ends(&self) {
            self.focus(OPEN_SETTINGS);
            self.press(RETURN);
            self.shows(SETTINGS[0]);
            self.focus(SETTINGS[4]);
            self.update(Stage::Offered);
            self.shows(OFFER[0]);
            self.goes_round(&OFFER, TAB);
            // What it covers takes no press
            for behind in [OPEN_SETTINGS, SETTINGS[0], SETTINGS[4]] {
                let behind = self.find(behind).unwrap();
                assert!(!behind.accessibilityPerformPress());
            }
            self.the_notes_are_read();
            self.press(ESCAPE);
            self.focus(OFFER[0]);
            self.is_interrupted("over the update");
            self.shows(OFFER[0]);
            self.goes_round(&OFFER, BACK);
            self.focus(OFFER[2]);
            assert!(self.posted().is_empty());
            self.until("no answer", || {
                self.press_on(RETURN, OFFER[2]);
                self.posted() == [host::INSTALL_UPDATE]
            });

            // Nothing to answer meanwhile, nor behind it
            self.update(Stage::Downloading { percent: Some(64) });
            self.hides(OFFER[2]);
            let bar = self.find(BAR).unwrap();
            let value = bar.accessibilityValue().unwrap().downcast::<NSNumber>();
            assert_eq!(value.unwrap().as_f64(), 64.0);
            self.goes_round(&[], TAB);
            for key in [TAB, BACK, ESCAPE] {
                self.press(key);
                pump(Duration::from_millis(30));
                assert_eq!(self.focused(), None);
            }
            let failure = Failure::Download;
            self.update(Stage::Failed { failure });
            self.shows(FAILED[0]);
            self.goes_round(&FAILED, TAB);
            self.focus(FAILED[0]);
            self.until("no answer", || {
                self.press_on(SPACE, FAILED[0]);
                self.posted() == [host::DISMISS_UPDATE]
            });
            self.send(host::UPDATE, json!(null));
            self.hides(FAILED[0]);
            self.is_on(SETTINGS[4]);
            self.press(ESCAPE);
            self.hides(SETTINGS[0]);
            self.is_on(OPEN_SETTINGS);
        }

        /// Of the window and the dialogs, AppKit exposes only the one with the button `dialog`, and what tells it once.
        /// Without it, only the window. One that closes is there until it has faded.
        fn reads_only(&self, dialog: Option<&str>) {
            let read = || {
                let mut found = Vec::new();
                elements(&self.view.view(), &mut found);
                found
            };
            let dialogs = [
                "Buscar actualizaciones",
                "Revocar iPhone · Safari",
                "Cancelar",
                "Instalar ahora",
                "Autorizar",
            ];
            let window = [
                "AXButton Ajustes",
                "AXStaticText Código de conexión",
                "AXStaticText 7 2 6 3 8 4",
                "AXButton Copiar código",
                "AXImage Código QR para conectar tu teléfono",
                "AXStaticText Relay conectado",
                "AXButton Dispositivos vinculados",
            ];
            let end = Instant::now() + Duration::from_secs(5);
            loop {
                let read = read();
                let times = |name: &str| read.iter().filter(|element| *element == name).count();
                let only = dialogs.iter().all(|name| {
                    times(&format!("AXButton {name}")) == usize::from(dialog == Some(*name))
                }) && window
                    .iter()
                    .all(|name| times(name) == usize::from(dialog.is_none()));
                if only {
                    return;
                }
                assert!(Instant::now() < end, "with {dialog:?} it reads {read:#?}");
                pump(Duration::from_millis(5));
            }
        }

        fn only_the_dialog_on_top_is_read(&self) {
            let request = |under: Option<&str>| {
                let request =
                    json!({ "approvalId": "read", "device": "iPad", "browser": "Safari" });
                self.send(host::APPROVAL_REQUESTED, request);
                self.reads_only(Some("Autorizar"));
                self.send(host::APPROVAL_EXPIRED, json!("read"));
                self.reads_only(under);
            };
            self.send(host::DEVICES, json!(fixtures::devices("devices")[..2]));
            self.reads_only(None);
            request(None);

            let settings = Some("Buscar actualizaciones");
            self.click(OPEN_SETTINGS);
            self.reads_only(settings);
            request(settings);
            self.update(Stage::Offered);
            self.reads_only(Some("Instalar ahora"));
            request(Some("Instalar ahora"));
            self.send(host::UPDATE, json!(null));
            self.reads_only(settings);
            self.press(ESCAPE);
            self.reads_only(None);

            let list = Some("Revocar iPhone · Safari");
            self.click(OPEN_DEVICES);
            self.reads_only(list);
            self.asks_to_revoke(DEVICES[1]);
            self.reads_only(Some("Cancelar"));
            request(Some("Cancelar"));
            self.press(ESCAPE);
            self.reads_only(list);
            self.press(ESCAPE);
            self.reads_only(None);

            // Up only for the request, and then opened by the user with it there
            self.send(host::CODE_VISIBLE, json!(false));
            let request = json!({ "approvalId": "lent", "device": "iPad", "browser": "Safari" });
            self.send(host::APPROVAL_REQUESTED, request);
            self.reads_only(Some("Autorizar"));
            self.send(host::CODE_VISIBLE, json!(true));
            pump(Duration::from_millis(300));
            self.reads_only(Some("Autorizar"));
            self.send(host::APPROVAL_EXPIRED, json!("lent"));
            self.reads_only(None);
        }

        fn every_list_starts_at_close(&self) {
            let retry = "Reintentar (198, 273)";
            for (devices, last) in [
                (json!(fixtures::devices("devices")), None),
                (json!([]), Some(DEVICES[0])),
                (json!(null), Some(retry)),
            ] {
                self.send(host::DEVICES, devices);
                self.focus(OPEN_DEVICES);
                self.press(RETURN);
                self.shows(DEVICES[0]);
                self.reaches(TAB, DEVICES[0]);
                self.press(TAB);
                if let Some(last) = last {
                    self.is_on(last);
                    self.reaches(BACK, DEVICES[0]);
                } else {
                    // Each in turn, those under the edge too
                    self.is_on("Revocar ");
                    self.press(TAB);
                    self.is_on("Revocar ");
                }
                self.press(ESCAPE);
                self.hides(DEVICES[0]);
                self.is_on(OPEN_DEVICES);
            }
        }
    }
}
