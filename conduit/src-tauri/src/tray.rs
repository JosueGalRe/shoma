use std::sync::{Arc, Mutex};

use serde::Deserialize;
use serde_json::Value;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Listener, Manager,
};

use crate::webview_window::bring_to_front;

const CODE_CHANGED: &str = "access-code-changed";
const CONNECTION_CHANGED: &str = "connection-state-changed";

#[derive(Default)]
pub(crate) struct TrayState {
    code: Option<String>,
    connection_state: Option<ConduitStatePayload>,
}

#[derive(Clone, Copy)]
pub(crate) enum Language {
    En,
    Es,
}

#[derive(Deserialize)]
struct AccessCodeChangedPayload {
    code: Option<String>,
}

#[derive(Deserialize)]
struct ConnectionStateChangedPayload {
    state: ConduitStatePayload,
}

#[derive(Clone, Deserialize)]
struct ConduitStatePayload {
    relay: String,
}

pub fn show_main_window(app: &AppHandle) {
    #[cfg(native_window)]
    if crate::native::show(app) {
        return;
    }

    if let Some(window) = app.get_webview_window("main") {
        bring_to_front(&window.as_ref().window());
    }
}

pub(crate) fn detect_language() -> Language {
    ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .filter_map(|key| std::env::var(key).ok())
        .map(|value| value.to_lowercase())
        .find(|value| !value.is_empty())
        .map(|value| {
            if value.starts_with("es") {
                Language::Es
            } else {
                Language::En
            }
        })
        .unwrap_or(Language::En)
}

pub(crate) fn t(language: Language, key: &str) -> &'static str {
    match (language, key) {
        (Language::Es, "app.name") => "Sho'ma Conduit",
        (Language::Es, "status.connected") => "Conectado",
        (Language::Es, "status.waiting") => "Esperando",
        (Language::Es, "tray.show") => "Mostrar Sho'ma Conduit",
        (_, "app.name") => "Sho'ma Conduit",
        (_, "status.connected") => "Connected",
        (_, "status.waiting") => "Waiting",
        (_, "tray.show") => "Show Sho'ma Conduit",
        (_, "tray.quit") => "Quit",
        _ => "",
    }
}

impl TrayState {
    pub(crate) fn new() -> Self {
        Self {
            code: crate::persistence::get_hub_code().unwrap_or(None),
            connection_state: None,
        }
    }

    /// Takes what an event of the connection says; `false` if it's nothing the tray shows
    pub(crate) fn hear(&mut self, event: &str, payload: Value) -> bool {
        match event {
            CODE_CHANGED => serde_json::from_value::<AccessCodeChangedPayload>(payload)
                .map(|payload| self.code = payload.code)
                .is_ok(),
            CONNECTION_CHANGED => serde_json::from_value::<ConnectionStateChangedPayload>(payload)
                .map(|payload| self.connection_state = Some(payload.state))
                .is_ok(),
            _ => false,
        }
    }
}

pub(crate) fn tooltip_for_state(state: &TrayState, language: Language) -> String {
    match (&state.connection_state, &state.code) {
        (Some(connection_state), Some(code)) if connection_state.relay == "connected" => {
            format!(
                "{} - {}: {code}",
                t(language, "app.name"),
                t(language, "status.connected")
            )
        }
        _ => format!(
            "{} - {}",
            t(language, "app.name"),
            t(language, "status.waiting")
        ),
    }
}

fn update_tooltip(tray: &TrayIcon, state: &Arc<Mutex<TrayState>>, language: Language) {
    let tooltip = state
        .lock()
        .map(|state| tooltip_for_state(&state, language))
        .unwrap_or_else(|_| {
            format!(
                "{} - {}",
                t(language, "app.name"),
                t(language, "status.waiting")
            )
        });

    let _ = tray.set_tooltip(Some(tooltip));
}

pub fn setup_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let language = detect_language();
    let show = MenuItem::with_id(app, "show", t(language, "tray.show"), true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", t(language, "tray.quit"), true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&show, &separator, &quit])?;

    #[cfg(target_os = "macos")]
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-mac-template.png"))
        .unwrap_or_else(|e| {
            eprintln!("Warning: failed to load embedded tray icon: {e}");
            app.default_window_icon()
                .cloned()
                .expect("default window icon not found")
        });

    #[cfg(not(target_os = "macos"))]
    let icon = app
        .default_window_icon()
        .cloned()
        .expect("default window icon not found");

    let tray_state = Arc::new(Mutex::new(TrayState::new()));
    let initial_tooltip = tray_state
        .lock()
        .map(|state| tooltip_for_state(&state, language))
        .unwrap_or_else(|_| {
            format!(
                "{} - {}",
                t(language, "app.name"),
                t(language, "status.waiting")
            )
        });

    let tray = {
        let builder = TrayIconBuilder::new()
            .icon(icon)
            .tooltip(&initial_tooltip)
            .menu(&menu)
            .on_tray_icon_event(|tray, event| match event {
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } => {
                    show_main_window(tray.app_handle());
                }
                _ => {}
            })
            .on_menu_event(|app, event| match event.id.as_ref() {
                "show" => {
                    show_main_window(app);
                }
                "quit" => {
                    #[cfg(all(native_window, feature = "nsh-fixtures"))]
                    crate::desktop::in_tauri::ends(app);
                    app.exit(0);
                }
                _ => {}
            });

        #[cfg(target_os = "macos")]
        let builder = builder.icon_as_template(true);

        builder.build(app)?
    };

    for name in [CODE_CHANGED, CONNECTION_CHANGED] {
        let (tray, state) = (tray.clone(), Arc::clone(&tray_state));
        app.listen(name, move |event| {
            let Ok(payload) = serde_json::from_str(event.payload()) else {
                return;
            };
            let heard = state
                .lock()
                .is_ok_and(|mut state| state.hear(name, payload));
            if heard {
                update_tooltip(&tray, &state, language);
            }
        });
    }

    Ok(())
}
