//! What the tray says: its state, and its texts in each language

use serde::Deserialize;
use serde_json::Value;

pub use crate::i18n::Language;
use crate::i18n::{format, text};

const CODE_CHANGED: &str = "access-code-changed";
const CONNECTION_CHANGED: &str = "connection-state-changed";

#[derive(Default)]
pub struct TrayState {
    code: Option<String>,
    connection_state: Option<ConduitStatePayload>,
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

#[cfg(native_window)]
pub(crate) fn detect_language() -> Language {
    ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .filter_map(|key| std::env::var(key).ok())
        .find(|value| !value.is_empty())
        .map(|value| Language::from_tag(value.split('.').next().unwrap_or_default()))
        .unwrap_or(Language::En)
}

impl TrayState {
    #[cfg(native_window)]
    pub(crate) fn new() -> Self {
        Self {
            code: crate::persistence::get_hub_code().unwrap_or(None),
            connection_state: None,
        }
    }

    /// Takes what an event of the connection says; `false` if it's nothing the tray shows
    pub fn hear(&mut self, event: &str, payload: Value) -> bool {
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

pub fn tooltip_for_state(state: &TrayState, language: Language) -> String {
    match (&state.connection_state, &state.code) {
        (Some(connection_state), Some(code)) if connection_state.relay == "connected" => {
            format(language, "tray-tooltip-code", &[("code", code)])
        }
        // With a phone's session open, approved or not
        (Some(connection_state), _) if connection_state.relay == "paired" => {
            text(language, "tray-tooltip-connected")
        }
        _ => text(language, "tray-tooltip-waiting"),
    }
}
