//! The menu bar: Tauri's default one, which users had up to 0.3.0, item by item, in the window's language. AppKit's own
//! "Close Window" and "Minimize" do nothing for a window without a title bar, so here they are Conduit's.

use nsh_platform_macos::{
    objc2::{runtime::Sel, sel, MainThreadMarker},
    objc2_app_kit::{NSApplication, NSRunningApplication},
};
use tray_icon::menu::{
    accelerator::Accelerator, AboutMetadata, IsMenuItem, Menu, MenuItem, MenuItemKind,
    PredefinedMenuItem as Item, Result, Submenu,
};

use super::{version, CLOSE, MINIMIZE, NAME};
use crate::i18n::{format, Language};

#[derive(Default)]
struct Titles(Vec<(MenuItemKind, &'static str)>);

impl Titles {
    fn add<T: IsMenuItem>(&mut self, id: &'static str, item: T) -> T {
        self.0.push((item.kind(), id));
        item
    }
}

/// Its items only work while it's kept
pub struct MenuBar {
    menu: Menu,
    titles: Titles,
    name: String,
}

impl MenuBar {
    /// Only the titles change
    pub fn speak(&self, language: Language) {
        for (item, id) in &self.titles.0 {
            let title = title(language, id, &self.name);
            match item {
                MenuItemKind::MenuItem(item) => item.set_text(title),
                MenuItemKind::Submenu(item) => item.set_text(title),
                MenuItemKind::Predefined(item) => item.set_text(title),
                MenuItemKind::Check(_) | MenuItemKind::Icon(_) => {}
            }
        }
    }
}

fn title(language: Language, id: &str, name: &str) -> String {
    format(language, id, &[("name", name)])
}

/// Puts it in the app, which must exist
pub fn install() -> Result<MenuBar> {
    let about = AboutMetadata {
        name: Some(NAME.into()),
        version: Some(version()),
        ..AboutMetadata::default()
    };
    let mut titles = Titles::default();
    // A shortcut belongs to one of the two
    let close = |shortcut: Option<Accelerator>| MenuItem::with_id(CLOSE, "", true, shortcut);
    let command_w = "CmdOrCtrl+W".parse().ok();
    let command_m = "CmdOrCtrl+M".parse().ok();
    let app = Submenu::with_items(
        NAME,
        true,
        &[
            &titles.add("menu-about", Item::about(None, Some(about))),
            &Item::separator(),
            &titles.add("menu-services", Item::services(None)),
            &Item::separator(),
            &titles.add("menu-hide", Item::hide(None)),
            &titles.add("menu-hide-others", Item::hide_others(None)),
            &Item::separator(),
            &titles.add("menu-quit", Item::quit(None)),
        ],
    )?;
    let file = Submenu::with_items("", true, &[&titles.add("menu-close", close(command_w))])?;
    let edit = Submenu::with_items(
        "",
        true,
        &[
            &titles.add("menu-undo", Item::undo(None)),
            &titles.add("menu-redo", Item::redo(None)),
            &Item::separator(),
            &titles.add("menu-cut", Item::cut(None)),
            &titles.add("menu-copy", Item::copy(None)),
            &titles.add("menu-paste", Item::paste(None)),
            &titles.add("menu-select-all", Item::select_all(None)),
        ],
    )?;
    let view = Submenu::with_items(
        "",
        true,
        &[&titles.add("menu-fullscreen", Item::fullscreen(None))],
    )?;
    let window = Submenu::with_items(
        "",
        true,
        &[
            &titles.add(
                "menu-minimize",
                MenuItem::with_id(MINIMIZE, "", true, command_m),
            ),
            &titles.add("menu-zoom", Item::maximize(None)),
            &Item::separator(),
            &titles.add("menu-close", close(None)),
        ],
    )?;
    let window = titles.add("menu-window", window);
    let help = titles.add("menu-help", Submenu::new("", true));
    let menu = Menu::with_items(&[
        &app,
        &titles.add("menu-file", file),
        &titles.add("menu-edit", edit),
        &titles.add("menu-view", view),
        &window,
        &help,
    ])?;
    // Match the name macOS uses for About, Hide and Quit. `&` marks a menu mnemonic.
    let name = NSRunningApplication::currentApplication()
        .localizedName()
        .map(|name| name.to_string().trim().replace('&', "&&"))
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| NAME.into());
    let bar = MenuBar { menu, titles, name };
    bar.speak(Language::En);
    bar.menu.init_for_nsapp();
    window.set_as_windows_menu_for_nsapp();
    help.set_as_help_menu_for_nsapp();

    Ok(bar)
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
        for (id, english, spanish) in [
            (
                "menu-about",
                "About Shoma Conduit",
                "Acerca de Shoma Conduit",
            ),
            ("menu-hide", "Hide Shoma Conduit", "Ocultar Shoma Conduit"),
            ("menu-hide-others", "Hide Others", "Ocultar otros"),
            ("menu-quit", "Quit Shoma Conduit", "Salir de Shoma Conduit"),
            ("menu-close", "Close Window", "Cerrar ventana"),
            ("menu-minimize", "Minimize", "Minimizar"),
            ("menu-zoom", "Zoom", "Zoom"),
        ] {
            assert_eq!(title(Language::En, id, NAME), english);
            assert_eq!(title(Language::Es, id, NAME), spanish);
        }
    }
}
