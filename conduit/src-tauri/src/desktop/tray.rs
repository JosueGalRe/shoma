//! The tray, with the texts and the state of Tauri's (`crate::tray`)

use std::error::Error;

use serde_json::Value;
use tray_icon::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent,
};

use super::{QUIT, SHOW};
use crate::tray::{detect_language, t, tooltip_for_state, Language, TrayState};

pub struct Tray {
    icon: TrayIcon,
    state: TrayState,
    language: Language,
}

impl Tray {
    /// On the main thread, once the event loop runs
    pub fn new() -> Result<Self, Box<dyn Error>> {
        let language = detect_language();
        let menu = Menu::with_items(&[
            &MenuItem::with_id(SHOW, t(language, "tray.show"), true, None),
            &PredefinedMenuItem::separator(),
            &MenuItem::with_id(QUIT, t(language, "tray.quit"), true, None),
        ])?;
        let state = TrayState::new();
        let builder = TrayIconBuilder::new()
            .with_tooltip(tooltip_for_state(&state, language))
            .with_menu(Box::new(menu));
        #[cfg(target_os = "macos")]
        let builder = builder.with_icon_templated(template()?);
        #[cfg(windows)]
        let builder = {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetSystemMetrics, SM_CXICON, SM_CYICON,
            };

            // SAFETY: plain queries
            let size = unsafe { [GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON)] };
            let [width, height] = size.map(|side| u32::try_from(side).unwrap_or(32));
            builder.with_icon(Icon::from_resource(super::ICON, Some((width, height)))?)
        };

        Ok(Self {
            icon: builder.build()?,
            state,
            language,
        })
    }

    pub fn hear(&mut self, event: &str, payload: Value) {
        if self.state.hear(event, payload) {
            let tooltip = tooltip_for_state(&self.state, self.language);
            if let Err(error) = self.icon.set_tooltip(Some(tooltip)) {
                tracing::error!(%error, "failed to change what the tray says");
            }
        }
    }
}

#[cfg(target_os = "macos")]
fn template() -> Result<Icon, Box<dyn Error>> {
    let file = &include_bytes!("../../icons/tray-mac-template.png")[..];
    let mut decoder = png::Decoder::new(std::io::Cursor::new(file));
    decoder.set_transformations(
        png::Transformations::normalize_to_color8() | png::Transformations::ALPHA,
    );
    let mut reader = decoder.read_info()?;
    let mut pixels = vec![
        0;
        reader
            .output_buffer_size()
            .ok_or("the tray's icon is too large")?
    ];
    let frame = reader.next_frame(&mut pixels)?;

    Ok(Icon::from_rgba(pixels, frame.width, frame.height)?)
}

/// Whether the user asks for the window: a click, and both of a double one
pub fn shows(event: &TrayIconEvent) -> bool {
    matches!(
        event,
        TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        }
    )
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tray_icon::{dpi::PhysicalPosition, Rect, TrayIconId};

    use super::*;

    #[test]
    fn only_a_finished_left_click_shows_the_window() {
        let click = |button, button_state| TrayIconEvent::Click {
            id: TrayIconId::new("tray"),
            position: PhysicalPosition::default(),
            rect: Rect::default(),
            button,
            button_state,
        };
        assert!(shows(&click(MouseButton::Left, MouseButtonState::Up)));
        assert!(!shows(&click(MouseButton::Left, MouseButtonState::Down)));
        assert!(!shows(&click(MouseButton::Right, MouseButtonState::Up)));
        // Its second click also comes up
        assert!(!shows(&TrayIconEvent::DoubleClick {
            id: TrayIconId::new("tray"),
            position: PhysicalPosition::default(),
            rect: Rect::default(),
            button: MouseButton::Left,
        }));
    }

    #[test]
    fn the_tooltip_has_the_code_only_while_connected() {
        let mut state = TrayState::default();
        let says = |state: &TrayState| tooltip_for_state(state, Language::Es);
        assert_eq!(says(&state), "Sho'ma Conduit - Esperando");
        assert!(state.hear("access-code-changed", json!({ "code": "726384" })));
        assert_eq!(says(&state), "Sho'ma Conduit - Esperando");
        let relay = |relay: &str| json!({ "state": { "relay": relay, "lcu": "connected" } });
        assert!(state.hear("connection-state-changed", relay("connected")));
        assert_eq!(says(&state), "Sho'ma Conduit - Conectado: 726384");
        assert!(state.hear("connection-state-changed", relay("waiting")));
        assert_eq!(says(&state), "Sho'ma Conduit - Esperando");

        for (event, payload) in [
            ("approved-devices-changed", Value::Null),
            ("connection-state-changed", json!({})),
        ] {
            assert!(!state.hear(event, payload));
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_icon_is_in_the_app() {
        template().unwrap();
    }
}
