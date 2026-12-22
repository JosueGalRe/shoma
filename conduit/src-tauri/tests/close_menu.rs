//! The menu bar of `--nsh` on macOS. AppKit's menus need the main thread, so this runs without the test harness;
//! nothing shows: the process can't activate and opens no window.

#[cfg(not(all(native_window, target_os = "macos")))]
fn main() {}

#[cfg(all(native_window, target_os = "macos"))]
fn main() {
    macos::only_close_window_changes();
    println!("test result: ok. 1 passed");
}

#[cfg(all(native_window, target_os = "macos"))]
mod macos {
    use nsh_platform_macos::{
        objc2::MainThreadMarker,
        objc2_app_kit::{
            NSApplication, NSApplicationActivationPolicy, NSEventModifierFlags, NSMenu,
        },
    };
    use tauri::test::{mock_builder, mock_context, noop_assets};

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
    }
}
