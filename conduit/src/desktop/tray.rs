//! The tray, with the texts and the state of `crate::tray`, in the window's language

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
    show: MenuItem,
    quit: MenuItem,
    state: TrayState,
    language: Language,
}

impl Tray {
    /// On the main thread, once the event loop runs. In the environment's language until the window says its own.
    pub fn new() -> Result<Self, Box<dyn Error>> {
        let language = detect_language();
        let show = MenuItem::with_id(SHOW, t(language, "tray.show"), true, None);
        let quit = MenuItem::with_id(QUIT, t(language, "tray.quit"), true, None);
        let menu = Menu::with_items(&[&show, &PredefinedMenuItem::separator(), &quit])?;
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
            show,
            quit,
            state,
            language,
        })
    }

    pub fn hear(&mut self, event: &str, payload: Value) {
        if self.state.hear(event, payload) {
            self.show_state();
        }
    }

    /// What it knows of the connection stays
    pub fn speak(&mut self, language: Language) {
        self.language = language;
        self.show.set_text(t(language, "tray.show"));
        self.quit.set_text(t(language, "tray.quit"));
        self.show_state();
    }

    fn show_state(&self) {
        let tooltip = tooltip_for_state(&self.state, self.language);
        if let Err(error) = self.icon.set_tooltip(Some(tooltip)) {
            tracing::error!(%error, "failed to change what the tray says");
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
    use crate::manager::{
        ConduitErrorCode, ConduitState,
        RelayState::{Connected, Connecting, Paired, Waiting},
    };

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
        assert_eq!(
            tooltip_for_state(&state, Language::En),
            "Sho'ma Conduit - Connected: 726384"
        );
        assert!(state.hear("connection-state-changed", relay("waiting")));
        assert_eq!(says(&state), "Sho'ma Conduit - Esperando");

        for (event, payload) in [
            ("approved-devices-changed", Value::Null),
            ("connection-state-changed", json!({})),
        ] {
            assert!(!state.hear(event, payload));
        }
    }

    /// As the connection itself tells it. A phone's session doesn't mean that the user approved it.
    #[test]
    fn a_phone_leaves_it_connected_without_the_code() {
        let mut state = TrayState::default();
        let error = Some(ConduitErrorCode::RelayUnreachable);

        for (relay, error, code, en, es) in [
            (Waiting, None, None, "Waiting", "Esperando"),
            (Connecting, None, None, "Waiting", "Esperando"),
            (Paired, None, None, "Connected", "Conectado"),
            (Connecting, None, Some("42"), "Waiting", "Esperando"),
            (Connected, None, None, "Connected: 42", "Conectado: 42"),
            (Paired, None, None, "Connected", "Conectado"),
            // A new code while the phone is there
            (Paired, None, Some("43"), "Connected", "Conectado"),
            (Connected, None, None, "Connected: 43", "Conectado: 43"),
            (Paired, None, None, "Connected", "Conectado"),
            (Waiting, error, None, "Waiting", "Esperando"),
            (Connecting, None, None, "Waiting", "Esperando"),
        ] {
            if let Some(code) = code {
                assert!(state.hear("access-code-changed", json!({ "code": code })));
            }
            let connection = ConduitState {
                relay,
                error,
                ..ConduitState::default()
            };
            assert!(state.hear("connection-state-changed", json!({ "state": connection })));
            for (language, status) in [(Language::En, en), (Language::Es, es)] {
                assert_eq!(
                    tooltip_for_state(&state, language),
                    format!("Sho'ma Conduit - {status}"),
                    "{relay:?}"
                );
            }
        }
    }

    #[test]
    fn its_items_are_in_both_languages() {
        for (language, show, quit) in [
            (Language::En, "Show Sho'ma Conduit", "Quit"),
            (Language::Es, "Mostrar Sho'ma Conduit", "Salir"),
        ] {
            assert_eq!(t(language, "tray.show"), show);
            assert_eq!(t(language, "tray.quit"), quit);
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_icon_is_in_the_app() {
        template().unwrap();
    }
}
