//! The native window's text, in the web UI's two languages.

use super::state::{Health, Screen};
use crate::manager::ConduitErrorCode;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Language {
    En,
    Es,
}

impl Language {
    /// From a language tag (`es-SV`): Spanish, or English for any other
    pub fn from_tag(tag: &str) -> Self {
        match tag.split(['-', '_']).next() {
            Some(primary) if primary.eq_ignore_ascii_case("es") => Self::Es,
            _ => Self::En,
        }
    }

    fn pick(self, en: &'static str, es: &'static str) -> &'static str {
        match self {
            Self::En => en,
            Self::Es => es,
        }
    }

    pub fn code_title(self) -> &'static str {
        self.pick("Connection code", "Código de conexión")
    }

    pub fn qr_title(self) -> &'static str {
        self.pick("Scan with the app", "Escanea con la app")
    }

    pub fn qr_label(self) -> &'static str {
        self.pick(
            "QR code to connect your phone",
            "Código QR para conectar tu teléfono",
        )
    }

    pub fn copy(self) -> &'static str {
        self.pick("Copy code", "Copiar código")
    }

    pub fn copied(self) -> &'static str {
        self.pick("Copied!", "¡Copiado!")
    }

    pub fn copy_failed(self) -> &'static str {
        self.pick("Not copied", "No se copió")
    }

    pub fn retry(self) -> &'static str {
        self.pick("Retry", "Reintentar")
    }

    pub fn settings(self) -> &'static str {
        self.pick("Settings", "Ajustes")
    }

    pub fn close(self) -> &'static str {
        self.pick("Close", "Cerrar")
    }

    pub fn devices(self) -> &'static str {
        self.pick("Linked devices", "Dispositivos vinculados")
    }

    pub fn approval_title(self) -> &'static str {
        self.pick("Connection request", "Solicitud de conexión")
    }

    /// Who asks, as the phone says it: loom names the browser and the device in English
    pub fn approval_from(self, browser: &str, device: &str) -> String {
        let browser = match browser {
            "" | "Unknown Browser" => self.pick("Unknown browser", "Navegador desconocido"),
            browser => browser,
        };
        let device = match device {
            "" | "Unknown Device" => self.pick("unknown device", "dispositivo desconocido"),
            "Android device" => "Android",
            "Kindle device" => "Kindle",
            "Palm device" => "Palm",
            "Linux computer" => "Linux",
            "macOS computer" => "macOS",
            "Windows computer" => "Windows",
            device => device,
        };

        format!("{browser} {} {device}", self.pick("on", "en"))
    }

    pub fn approval_grants(self) -> &'static str {
        self.pick(
            "It can control LoL without asking again.",
            "Podrá controlar LoL sin volver a pedir permiso.",
        )
    }

    pub fn approval_warning(self) -> &'static str {
        self.pick(
            "Authorize only if you started the connection.",
            "Autoriza solo si tú iniciaste la conexión.",
        )
    }

    pub fn reject(self) -> &'static str {
        self.pick("Reject", "Rechazar")
    }

    pub fn authorize(self) -> &'static str {
        self.pick("Authorize", "Autorizar")
    }

    pub fn relay(self, health: Health) -> &'static str {
        match health {
            Health::Good => self.pick("Relay connected", "Relay conectado"),
            Health::Pending => self.pick("Connecting relay", "Conectando relay"),
            Health::Off => self.pick("Relay on hold", "Relay en espera"),
            Health::Failed => self.pick("Relay offline", "Relay sin conexión"),
        }
    }

    pub fn lcu(self, health: Health) -> &'static str {
        match health {
            Health::Good => self.pick("LoL connected", "LoL conectado"),
            Health::Pending => self.pick("Connecting LoL", "Conectando LoL"),
            Health::Off => self.pick("LoL closed", "LoL cerrado"),
            Health::Failed => self.pick("LoL offline", "LoL sin conexión"),
        }
    }

    /// The title and detail of the screens without a code
    pub fn message(self, screen: &Screen) -> (String, String) {
        let (title, detail) = match screen {
            Screen::Ready { .. } => ("", ""),
            Screen::ClientClosed => (
                self.pick("Open League of Legends", "Abre League of Legends"),
                self.pick(
                    "Conduit will connect once it detects the client.",
                    "Conduit se conectará cuando detecte el cliente.",
                ),
            ),
            Screen::Preparing => (
                self.pick("Preparing the connection", "Preparando la conexión"),
                self.pick(
                    "The code and the QR will show once connected.",
                    "El código y el QR aparecerán al conectar.",
                ),
            ),
            Screen::Reconnecting { attempt } => {
                return (
                    self.pick("Reconnecting to the server", "Reconectando al servidor")
                        .into(),
                    match self {
                        Self::En => format!("Attempt {attempt}. Your devices are still linked."),
                        Self::Es => {
                            format!("Intento {attempt}. Tus dispositivos siguen vinculados.")
                        }
                    },
                );
            }
            Screen::Problem(ConduitErrorCode::RelayUnreachable) => (
                self.pick(
                    "Couldn’t reach the server",
                    "No se pudo contactar con el servidor",
                ),
                self.pick(
                    "Check your connection. Conduit will try again.",
                    "Revisa tu conexión. Conduit volverá a intentarlo.",
                ),
            ),
            Screen::Problem(ConduitErrorCode::RegistrationFailed) => (
                self.pick("Couldn’t get a code", "No se pudo obtener un código"),
                self.pick(
                    "The server rejected the registration. Try again.",
                    "El servidor rechazó el registro. Vuelve a intentarlo.",
                ),
            ),
            Screen::Problem(ConduitErrorCode::ServerError) => (
                self.pick("Something went wrong", "Algo salió mal"),
                self.pick(
                    "The connection couldn’t be prepared. Try again.",
                    "No se pudo preparar la conexión. Vuelve a intentarlo.",
                ),
            ),
            Screen::Problem(ConduitErrorCode::LcuUnavailable) => (
                self.pick("Couldn’t connect to LoL", "No se pudo conectar con LoL"),
                self.pick(
                    "The client is open but isn’t responding.",
                    "El cliente está abierto, pero no responde.",
                ),
            ),
        };

        (title.into(), detail.into())
    }
}
