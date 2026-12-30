//! What the tray says: its state, and its texts in each language

use serde::Deserialize;
use serde_json::Value;

const CODE_CHANGED: &str = "access-code-changed";
const CONNECTION_CHANGED: &str = "connection-state-changed";

#[derive(Default)]
pub(crate) struct TrayState {
    code: Option<String>,
    connection_state: Option<ConduitStatePayload>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Language {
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
        (Language::Es, "tray.quit") => "Salir",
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
        // With a phone's session open, approved or not
        (Some(connection_state), _) if connection_state.relay == "paired" => format!(
            "{} - {}",
            t(language, "app.name"),
            t(language, "status.connected")
        ),
        _ => format!(
            "{} - {}",
            t(language, "app.name"),
            t(language, "status.waiting")
        ),
    }
}
