//! "Close Window" for the fixtures' window, which has no title bar: AppKit's own (`performClose:`) leaves it open.

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    AppHandle, Builder, Manager, Runtime,
};

use crate::desktop::menu::perform_close;

const CLOSE: &str = "close-window";

/// Tauri's default menu, with its "Close Window" items closing the focused window as its own button does
pub fn install<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder.menu(menu).on_menu_event(|app, event| {
        if event.id() == CLOSE {
            close_focused(app);
        }
    })
}

fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    // `&` marks a mnemonic, which only an item outside a menu still shows
    let title = PredefinedMenuItem::close_window(app, None)?
        .text()?
        .replace('&', "");
    // The default menu has the item twice, and a shortcut belongs to one
    let mut shortcut = Some("CmdOrCtrl+W");
    for item in menu.items()? {
        let Some(submenu) = item.as_submenu() else {
            continue;
        };
        for (position, item) in submenu.items()?.iter().enumerate() {
            let Some(item) = item.as_predefined_menuitem() else {
                continue;
            };
            if item.text()?.replace('&', "") == title {
                let close = MenuItem::with_id(app, CLOSE, &title, true, shortcut.take())?;
                submenu.remove_at(position)?;
                submenu.insert(&close, position)?;
            }
        }
    }

    Ok(menu)
}

fn close_focused<R: Runtime>(app: &AppHandle<R>) {
    let focused = app
        .windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false));
    if let Some(window) = focused {
        let _ = window.close();
    } else {
        perform_close();
    }
}
