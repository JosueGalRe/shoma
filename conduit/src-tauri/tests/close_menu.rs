//! What `--nsh` has of AppKit's on macOS: the menu bar, and the app hiding or being minimized. It needs the main thread, so this runs
//! without the test harness.
//!
//! It creates an `NSApplication`, with a menu bar and no window: Tauri's windows here are mocks. Run it only in a macOS guest,
//! with `--in-macos-guest`; without it, it does nothing.

#[cfg(not(all(native_window, target_os = "macos")))]
fn main() {}

#[cfg(all(native_window, target_os = "macos"))]
fn main() {
    // Before anything of AppKit
    if !std::env::args_os().skip(1).eq(["--in-macos-guest"]) {
        println!("close_menu: skipped, no test ran. It only runs in a macOS guest, with --in-macos-guest alone.");
        return;
    }
    macos::only_close_window_changes();
    macos::the_window_follows_the_app_as_it_hides();
    macos::the_code_goes_as_the_window_is_minimized();
    macos::apps_are_told_by_their_process();
    macos::the_app_without_tauri_is_asked_before_it_terminates();
    println!("test result: ok. 5 passed");
}

#[cfg(all(native_window, target_os = "macos"))]
mod macos {
    use std::sync::mpsc;

    use conduit::{
        approvals::Approvals,
        desktop::{termination, Desktop, Main},
        native::{self, app::App, app_hiding, View},
        preferences::PreferencesFile,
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
            NSApplicationTerminateReply, NSEventModifierFlags, NSMenu,
            NSWindowDidDeminiaturizeNotification, NSWindowDidMiniaturizeNotification,
        },
        objc2_foundation::{NSNotificationCenter, NSNotificationName},
    };
    use tauri::{
        test::{mock_app, mock_builder, mock_context, noop_assets},
        window::WindowBuilder,
        Manager,
    };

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
        let app = mock_app();
        app.manage(Approvals::default());
        app.manage(View::new(HostChannel::new()));
        WindowBuilder::new(&app, "native").build().unwrap();
        app_hiding::follow(app.handle());
        let shows_code = || app.state::<View>().presence().shows_code();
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

        assert!(native::show(app.handle()));
        assert!(shows_code());
        post(hid);
        assert!(!shows_code() && app.state::<View>().presence().is_open());
        post(unhid);
        assert!(shows_code());
        native::closed(app.handle());
        post(hid);
        post(unhid);
        assert!(!shows_code(), "it was closed");
    }

    /// As AppKit posts them. Tauri only tells of a new size, which a window that is minimized doesn't get.
    pub fn the_code_goes_as_the_window_is_minimized() {
        let app = mock_app();
        app.manage(Approvals::default());
        app.manage(View::new(HostChannel::new()));
        WindowBuilder::new(&app, "native").build().unwrap();
        let (window, other) = (NSObject::new(), NSObject::new());
        app_hiding::follow_minimizing(app.handle(), &window);
        let shows_code = || app.state::<View>().presence().shows_code();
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

        assert!(native::show(app.handle()));
        post(minimized, &other);
        assert!(shows_code(), "another window's");
        post(minimized, &window);
        assert!(!shows_code() && app.state::<View>().presence().is_open());
        post(restored, &window);
        assert!(shows_code());
    }

    /// Its event loop never runs, and nothing terminates
    pub fn the_app_without_tauri_is_asked_before_it_terminates() {
        let _event_loop = tao::event_loop::EventLoopBuilder::<()>::with_user_event().build();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let app = Desktop::new(
            || {},
            runtime.handle().clone(),
            HostChannel::new(),
            PreferencesFile::new(None),
        );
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

    pub fn only_close_window_changes() {
        let app = NSApplication::sharedApplication(MainThreadMarker::new().unwrap());
        app.setActivationPolicy(NSApplicationActivationPolicy::Prohibited);

        let _default = mock_builder()
            .enable_macos_default_menu(true)
            .build(mock_context(noop_assets()))
            .unwrap();
        let before = menu_bar(&app);
        let _native = conduit::native::close_menu::install(mock_builder())
            .build(mock_context(noop_assets()))
            .unwrap();
        let after = menu_bar(&app);

        assert_eq!(before.len(), after.len());
        let mut closes = Vec::new();
        for (before, after) in before.iter().zip(&after) {
            assert_eq!(before.path, after.path);
            if before.action == "performClose:" {
                closes.push((before, after));
            } else {
                assert_eq!(before, after);
            }
        }
        assert_eq!(closes.len(), 2, "File's and Window's");
        assert!(closes
            .iter()
            .all(|(_, after)| after.action != "performClose:"));

        let command_w = |item: &&Item| {
            item.key.eq_ignore_ascii_case("w") && item.modifiers == NSEventModifierFlags::Command
        };
        let shortcuts: Vec<_> = after.iter().filter(command_w).collect();
        assert_eq!(shortcuts, [closes[0].1], "⌘W belongs to one item");
        assert!(closes[1].1.key.is_empty());

        // The one without Tauri has the same, but for the app's name
        let _desktop = conduit::desktop::menu::install().unwrap();
        let named = |items: &[Item]| -> Vec<Item> {
            let first = format!("/{}/", items[0].path.split('/').nth(1).unwrap());
            let rename = |item: &Item| Item {
                path: item.path.replacen(&first, "/Conduit/", 1),
                ..item.clone()
            };
            items.iter().map(rename).collect()
        };
        assert_eq!(named(&menu_bar(&app)), named(&after));
    }
}
