//! The menu bar: Tauri's default one, which users had up to 0.3.0, item by item, in the window's language. AppKit's own
//! "Close Window" and "Minimize" do nothing for a window without a title bar, so here they are Conduit's.

use nsh_platform_macos::{
    objc2::{runtime::Sel, sel, MainThreadMarker},
    objc2_app_kit::NSApplication,
};
use tray_icon::menu::{
    accelerator::Accelerator, AboutMetadata, Menu, MenuItem, MenuItemKind,
    PredefinedMenuItem as Item, Result, Submenu,
};

use super::{version, CLOSE, MINIMIZE, NAME};
use crate::tray::Language;

/// Its items only work while it's kept
pub struct MenuBar {
    _menu: Menu,
    /// With their titles in English
    items: Vec<(MenuItemKind, String)>,
}

impl MenuBar {
    /// Only the titles change
    pub fn speak(&self, language: Language) {
        for (item, english) in &self.items {
            let title = match language {
                Language::En => english.clone(),
                Language::Es => spanish(&english.replace('&', "")),
            };
            match item {
                MenuItemKind::MenuItem(item) => item.set_text(title),
                MenuItemKind::Submenu(item) => item.set_text(title),
                MenuItemKind::Predefined(item) => item.set_text(title),
                MenuItemKind::Check(_) | MenuItemKind::Icon(_) => {}
            }
        }
    }
}

/// As macOS's own apps say it
fn spanish(english: &str) -> String {
    let title = match english {
        "Services" => "Servicios",
        "Hide Others" => "Ocultar otros",
        "File" => "Archivo",
        "Close Window" => "Cerrar ventana",
        "Edit" => "Edición",
        "Undo" => "Deshacer",
        "Redo" => "Rehacer",
        "Cut" => "Cortar",
        "Copy" => "Copiar",
        "Paste" => "Pegar",
        "Select All" => "Seleccionar todo",
        "View" => "Visualización",
        "Toggle Full Screen" => "Pantalla completa",
        "Window" => "Ventana",
        "Minimize" => "Minimizar",
        "Help" => "Ayuda",
        _ => {
            for (verb, spanish) in [
                ("About ", "Acerca de "),
                ("Hide ", "Ocultar "),
                ("Quit ", "Salir de "),
            ] {
                if let Some(name) = english.strip_prefix(verb) {
                    return format!("{spanish}{name}");
                }
            }
            // The app's name, and "Zoom"
            english
        }
    };

    title.into()
}

fn titles(items: Vec<MenuItemKind>, found: &mut Vec<(MenuItemKind, String)>) {
    for item in items {
        let title = match &item {
            MenuItemKind::MenuItem(item) => item.text(),
            MenuItemKind::Submenu(menu) => {
                titles(menu.items(), found);
                menu.text()
            }
            MenuItemKind::Predefined(item) => item.text(),
            MenuItemKind::Check(_) | MenuItemKind::Icon(_) => continue,
        };
        if !title.is_empty() {
            found.push((item, title));
        }
    }
}

/// Puts it in the app, which must exist
pub fn install() -> Result<MenuBar> {
    let about = AboutMetadata {
        name: Some(NAME.into()),
        version: Some(version()),
        ..AboutMetadata::default()
    };
    // `&` marks a mnemonic, which only an item outside a menu still shows
    let title = |item: Item| item.text().replace('&', "");
    // A shortcut belongs to one of the two
    let close = |shortcut: Option<Accelerator>| {
        MenuItem::with_id(CLOSE, title(Item::close_window(None)), true, shortcut)
    };
    let command_w = "CmdOrCtrl+W".parse().ok();
    let command_m = "CmdOrCtrl+M".parse().ok();
    let minimize = MenuItem::with_id(MINIMIZE, title(Item::minimize(None)), true, command_m);

    let window = Submenu::with_items(
        "Window",
        true,
        &[
            &minimize,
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

    let mut items = Vec::new();
    titles(menu.items(), &mut items);

    Ok(MenuBar { _menu: menu, items })
}

/// Closes AppKit's own windows, such as the About panel, as before
pub(crate) fn perform_close() {
    perform(sel!(performClose:));
}

/// Minimizes them, if they can be
pub(crate) fn perform_miniaturize() {
    perform(sel!(performMiniaturize:));
}

fn perform(action: Sel) {
    if let Some(mtm) = MainThreadMarker::new() {
        // SAFETY: a standard action, sent as its menu item did
        unsafe {
            NSApplication::sharedApplication(mtm).sendAction_to_from(action, None, None);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn its_titles_in_spanish_keep_the_apps_name() {
        for (english, title) in [
            ("About Shoma Conduit", "Acerca de Shoma Conduit"),
            ("Hide Shoma Conduit", "Ocultar Shoma Conduit"),
            ("Hide Others", "Ocultar otros"),
            ("Quit Shoma Conduit", "Salir de Shoma Conduit"),
            ("Close Window", "Cerrar ventana"),
            ("Minimize", "Minimizar"),
            (NAME, NAME),
        ] {
            assert_eq!(spanish(english), title);
        }
    }
}
