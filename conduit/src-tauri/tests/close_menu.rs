//! What `--nsh` has of AppKit's on macOS: the menu bar, and the app hiding or being minimized. It needs the main thread, so
//! this runs without the test harness.
//!
//! It creates an `NSApplication`, with a menu bar and no window. Run it only in a macOS guest, with `--in-macos-guest`;
//! without it, it does nothing.

#[cfg(not(all(native_window, target_os = "macos")))]
fn main() {}

#[cfg(all(native_window, target_os = "macos"))]
fn main() {
    // Before anything of AppKit
    if !std::env::args_os().skip(1).eq(["--in-macos-guest"]) {
        println!("close_menu: skipped, no test ran. It only runs in a macOS guest, with --in-macos-guest alone.");
        return;
    }
    macos::the_menu_is_tauris_but_for_close_window_and_minimize();
    macos::the_menu_speaks_the_windows_language_and_does_the_same();
    macos::the_window_follows_the_app_as_it_hides();
    macos::the_code_goes_as_the_window_is_minimized();
    macos::apps_are_told_by_their_process();
    macos::the_app_without_tauri_is_asked_before_it_terminates();
    println!("test result: ok. 6 passed");
}

#[cfg(all(native_window, target_os = "macos"))]
mod macos {
    use std::sync::{mpsc, Arc};

    use conduit::{
        desktop::{termination, testing, Main},
        native::{self, app::App, app_hiding},
        preferences::PreferencesFile,
        tray::Language,
    };
    use nsh_engine::HostChannel;
    use nsh_platform_macos::{
        objc2::{
            runtime::{NSObject, NSObjectProtocol},
            sel, MainThreadMarker,
        },
        objc2_app_kit::{
            NSApplication, NSApplicationActivationPolicy, NSApplicationDelegate,
            NSApplicationDidHideNotification, NSApplicationDidUnhideNotification,
            NSApplicationTerminateReply, NSEvent, NSEventModifierFlags, NSEventType, NSMenu,
            NSWindowDidDeminiaturizeNotification, NSWindowDidMiniaturizeNotification,
        },
        objc2_foundation::{NSNotificationCenter, NSNotificationName, NSPoint, NSString},
    };
    use tray_icon::menu::MenuEvent;

    pub fn apps_are_told_by_their_process() {
        assert_eq!(
            u32::try_from(app_hiding::own_process()),
            Ok(std::process::id())
        );
        assert_ne!(app_hiding::front_app(), Some(app_hiding::own_process()));
        // One that quit meanwhile
        app_hiding::give_back(i32::MAX);
    }

    #[derive(Clone, Debug, PartialEq)]
    struct Item {
        path: String,
        key: String,
        modifiers: NSEventModifierFlags,
        action: String,
    }

    fn items(menu: &NSMenu, path: &str, found: &mut Vec<Item>) {
        for item in menu.itemArray() {
            let path = format!("{path}/{}", item.title());
            if let Some(submenu) = item.submenu() {
                items(&submenu, &path, found);
            } else {
                found.push(Item {
                    path,
                    key: item.keyEquivalent().to_string(),
                    modifiers: item.keyEquivalentModifierMask(),
                    action: item
                        .action()
                        .map(|action| action.name().to_string_lossy().into_owned())
                        .unwrap_or_default(),
                });
            }
        }
    }

    fn menu_bar(app: &NSApplication) -> Vec<Item> {
        let mut found = Vec::new();
        items(&app.mainMenu().expect("a menu bar"), "", &mut found);
        found
    }

    /// With the notifications AppKit posts for ⌘H and the Dock, as no app of this process hides
    pub fn the_window_follows_the_app_as_it_hides() {
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let preferences = PreferencesFile::new(None);
        let (app, _) = testing::app(runtime.handle(), HostChannel::new(), preferences);
        app_hiding::follow(&app);
        let shows_code = || app.view().unwrap().presence().shows_code();
        let post = |name: &NSNotificationName| {
            // SAFETY: AppKit's own names, on its thread
            unsafe { NSNotificationCenter::defaultCenter().postNotificationName_object(name, None) }
        };
        // SAFETY: AppKit's own names
        let (hid, unhid) = unsafe {
            (
                NSApplicationDidHideNotification,
                NSApplicationDidUnhideNotification,
            )
        };

        native::show(&app);
        assert!(shows_code());
        post(hid);
        assert!(!shows_code() && app.view().unwrap().presence().is_open());
        post(unhid);
        assert!(shows_code());
        native::closed(&app);
        post(hid);
        post(unhid);
        assert!(!shows_code(), "it was closed");
    }

    /// As AppKit posts them. Tao only tells of a new size, which a window that is minimized doesn't get.
    pub fn the_code_goes_as_the_window_is_minimized() {
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let preferences = PreferencesFile::new(None);
        let (app, _) = testing::app(runtime.handle(), HostChannel::new(), preferences);
        let (window, other) = (NSObject::new(), NSObject::new());
        app_hiding::follow_minimizing(&app, &window);
        let shows_code = || app.view().unwrap().presence().shows_code();
        let post = |name: &NSNotificationName, sender: &NSObject| {
            let center = NSNotificationCenter::defaultCenter();
            // SAFETY: AppKit's own names, on its thread
            unsafe { center.postNotificationName_object(name, Some(sender)) }
        };
        // SAFETY: AppKit's own names
        let (minimized, restored) = unsafe {
            (
                NSWindowDidMiniaturizeNotification,
                NSWindowDidDeminiaturizeNotification,
            )
        };

        native::show(&app);
        post(minimized, &other);
        assert!(shows_code(), "another window's");
        post(minimized, &window);
        assert!(!shows_code() && app.view().unwrap().presence().is_open());
        post(restored, &window);
        assert!(shows_code());
    }

    /// Its event loop never runs, and nothing terminates
    pub fn the_app_without_tauri_is_asked_before_it_terminates() {
        let _event_loop = tao::event_loop::EventLoopBuilder::<()>::with_user_event().build();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let preferences = PreferencesFile::new(None);
        let (app, _) = testing::app(runtime.handle(), HostChannel::new(), preferences);
        termination::ask(&app);
        let may = || {
            let ns_app = NSApplication::sharedApplication(MainThreadMarker::new().unwrap());
            let delegate = ns_app.delegate().expect("Tao's");
            assert!(delegate.respondsToSelector(sel!(applicationShouldTerminate:)));
            delegate.applicationShouldTerminate(&ns_app)
        };

        // As with the administrator's dialog. It goes first: once the end is asked, nothing else runs alone.
        let (says, said) = mpsc::channel();
        app.on_main_alone(move |_| says.send(may()).unwrap());
        assert!(app.next().is_some_and(|main| app.handle(main)));
        assert!(said.try_recv().is_err(), "it has to wait for its turn");
        app.run_alone();
        assert_eq!(
            said.try_recv(),
            Ok(NSApplicationTerminateReply::TerminateCancel)
        );
        assert!(matches!(app.next(), Some(Main::Quit)));

        // With nothing in the middle
        assert_eq!(may(), NSApplicationTerminateReply::TerminateNow);
        assert!(matches!(app.next(), Some(Main::Quit)));
    }

    const COMMAND: NSEventModifierFlags = NSEventModifierFlags::Command;
    const OPTION: NSEventModifierFlags = COMMAND.union(NSEventModifierFlags::Option);
    const SHIFT: NSEventModifierFlags = COMMAND.union(NSEventModifierFlags::Shift);
    const CONTROL: NSEventModifierFlags = COMMAND.union(NSEventModifierFlags::Control);
    /// What an item does that isn't AppKit's
    const OWN: &str = "customAction:";

    /// The default menu bar of Tauri 2, which is what users have had: each item with its shortcut and its action. The titles
    /// that end in a space go on with the app's name, and the empty ones are separators.
    const MENU: [(&str, &str, &str, NSEventModifierFlags, &str); 20] = [
        (
            "Shoma Conduit",
            "About ",
            "",
            COMMAND,
            "customShowAboutPanel:",
        ),
        ("Shoma Conduit", "", "", COMMAND, ""),
        ("Shoma Conduit", "", "", COMMAND, ""),
        ("Shoma Conduit", "Hide ", "h", COMMAND, "hide:"),
        (
            "Shoma Conduit",
            "Hide Others",
            "h",
            OPTION,
            "hideOtherApplications:",
        ),
        ("Shoma Conduit", "", "", COMMAND, ""),
        ("Shoma Conduit", "Quit ", "q", COMMAND, "terminate:"),
        ("File", "Close Window", "w", COMMAND, OWN),
        ("Edit", "Undo", "z", COMMAND, "undo:"),
        ("Edit", "Redo", "z", SHIFT, "redo:"),
        ("Edit", "", "", COMMAND, ""),
        ("Edit", "Cut", "x", COMMAND, "cut:"),
        ("Edit", "Copy", "c", COMMAND, "copy:"),
        ("Edit", "Paste", "v", COMMAND, "paste:"),
        ("Edit", "Select All", "a", COMMAND, "selectAll:"),
        (
            "View",
            "Toggle Full Screen",
            "f",
            CONTROL,
            "toggleFullScreen:",
        ),
        ("Window", "Minimize", "m", COMMAND, OWN),
        ("Window", "Zoom", "", COMMAND, "performZoom:"),
        ("Window", "", "", COMMAND, ""),
        ("Window", "Close Window", "", COMMAND, OWN),
    ];

    pub fn the_menu_is_tauris_but_for_close_window_and_minimize() {
        let app = NSApplication::sharedApplication(MainThreadMarker::new().unwrap());
        app.setActivationPolicy(NSApplicationActivationPolicy::Prohibited);
        let _menu = conduit::desktop::menu::install().unwrap();
        let bar = app.mainMenu().expect("a menu bar");
        let titles: Vec<_> = bar
            .itemArray()
            .iter()
            .map(|item| item.title().to_string())
            .collect();
        assert_eq!(
            titles,
            ["Shoma Conduit", "File", "Edit", "View", "Window", "Help"]
        );
        let first = bar.itemAtIndex(0).and_then(|item| item.submenu()).unwrap();
        let services = first.itemAtIndex(2).unwrap();
        assert!(services.title().to_string() == "Services" && services.submenu().is_some());

        let found = menu_bar(&app);
        let mut left = found.iter();
        for (menu, title, key, modifiers, action) in MENU {
            let path = format!("/{menu}/{title}");
            let is_named = title.ends_with(' ');
            // In this order. AppKit may add its own among them.
            let item = left
                .find(|item| {
                    item.path == path || is_named && item.path.starts_with(path.trim_end())
                })
                .unwrap_or_else(|| panic!("{path} isn't in its place: {found:#?}"));
            assert_eq!((&*item.key, &*item.action), (key, action), "{path}");
            assert!(key.is_empty() || item.modifiers == modifiers, "{path}");
        }
        // Nothing twice, so ⌘W belongs to one item, and AppKit's own "Close Window" and "Minimize" are gone
        let actions = MENU.map(|(.., action)| action);
        for item in &found {
            assert!(!["performClose:", "performMiniaturize:"].contains(&&*item.action));
            let times = |action: &str| actions.iter().filter(|known| **known == action).count();
            let same = found.iter().filter(|other| other.action == item.action);
            if !item.action.is_empty() && times(&item.action) > 0 {
                assert_eq!(same.count(), times(&item.action), "{}", item.path);
            }
        }
    }

    /// Nothing here has a window: only which of Conduit's items the shortcuts and the clicks choose
    pub fn the_menu_speaks_the_windows_language_and_does_the_same() {
        let app = NSApplication::sharedApplication(MainThreadMarker::new().unwrap());
        let menu = conduit::desktop::menu::install().unwrap();
        let (says, said) = mpsc::channel();
        MenuEvent::set_event_handler(Some(Arc::new(move |event: MenuEvent| {
            let _ = says.send(event.id().0.clone());
        })));
        let english = menu_bar(&app);
        for (language, window, minimize, close) in [
            (Language::En, "Window", "Minimize", "Close Window"),
            (Language::Es, "Ventana", "Minimizar", "Cerrar ventana"),
            (Language::En, "Window", "Minimize", "Close Window"),
        ] {
            menu.speak(language);
            let bar = app.mainMenu().unwrap();
            let submenu = bar
                .itemArray()
                .into_iter()
                .filter_map(|item| item.submenu())
                .find(|submenu| submenu.title().to_string() == window)
                .expect(window);
            for (title, id) in [(minimize, "minimize-window"), (close, "close-window")] {
                let position = submenu.indexOfItemWithTitle(&NSString::from_str(title));
                assert!(position >= 0, "{title}");
                submenu.performActionForItemAtIndex(position);
                assert_eq!(said.try_iter().collect::<Vec<_>>(), [id], "{title}");
            }
            for (key, code, id) in [("m", 46, "minimize-window"), ("w", 13, "close-window")] {
                let key = NSString::from_str(key);
                let event = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode(
                    NSEventType::KeyDown,
                    NSPoint::ZERO,
                    NSEventModifierFlags::Command,
                    0.0,
                    0,
                    None,
                    &key,
                    &key,
                    false,
                    code,
                )
                .unwrap();
                assert!(bar.performKeyEquivalent(&event), "⌘{key}");
                assert_eq!(said.try_iter().collect::<Vec<_>>(), [id], "⌘{key}");
            }

            // The actions, their shortcuts and their order never change
            let now = menu_bar(&app);
            assert_eq!(now.len(), english.len());
            for (now, english) in now.iter().zip(&english) {
                assert_eq!(
                    (&now.key, now.modifiers, &now.action),
                    (&english.key, english.modifiers, &english.action)
                );
            }
            if language == Language::En {
                assert_eq!(now, english);
            }
        }
        MenuEvent::set_event_handler(None);
    }
}
