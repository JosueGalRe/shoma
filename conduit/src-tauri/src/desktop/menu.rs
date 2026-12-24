//! The menu bar: Tauri's default one with "Close Window" as `native::close_menu` leaves it, item by item.

use tray_icon::menu::{
    accelerator::Accelerator, AboutMetadata, Menu, MenuItem, PredefinedMenuItem as Item, Result,
    Submenu,
};

use super::{version, CLOSE, NAME};

/// Puts it in the app, which must exist. The items only work while it's kept.
pub fn install() -> Result<Menu> {
    let about = AboutMetadata {
        name: Some(NAME.into()),
        version: Some(version()),
        ..AboutMetadata::default()
    };
    // `&` marks a mnemonic, which only an item outside a menu still shows
    let title = Item::close_window(None).text().replace('&', "");
    // A shortcut belongs to one of the two
    let close = |shortcut: Option<Accelerator>| MenuItem::with_id(CLOSE, &title, true, shortcut);
    let command_w = "CmdOrCtrl+W".parse().ok();

    let window = Submenu::with_items(
        "Window",
        true,
        &[
            &Item::minimize(None),
            &Item::maximize(None),
            &Item::separator(),
            &close(None),
        ],
    )?;
    let help = Submenu::new("Help", true);
    let menu = Menu::with_items(&[
        &Submenu::with_items(
            NAME,
            true,
            &[
                &Item::about(None, Some(about)),
                &Item::separator(),
                &Item::services(None),
                &Item::separator(),
                &Item::hide(None),
                &Item::hide_others(None),
                &Item::separator(),
                &Item::quit(None),
            ],
        )?,
        &Submenu::with_items("File", true, &[&close(command_w)])?,
        &Submenu::with_items(
            "Edit",
            true,
            &[
                &Item::undo(None),
                &Item::redo(None),
                &Item::separator(),
                &Item::cut(None),
                &Item::copy(None),
                &Item::paste(None),
                &Item::select_all(None),
            ],
        )?,
        &Submenu::with_items("View", true, &[&Item::fullscreen(None)])?,
        &window,
        &help,
    ])?;
    menu.init_for_nsapp();
    window.set_as_windows_menu_for_nsapp();
    help.set_as_help_menu_for_nsapp();

    Ok(menu)
}
