//! The native window's text, in the web UI's two languages.

use time::OffsetDateTime;

use super::state::{Health, Screen};
use crate::{manager::ConduitErrorCode, updates::Failure};

const MONTHS_EN: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const MONTHS_ES: [&str; 12] = [
    "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic",
];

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

    pub fn language(self) -> &'static str {
        self.pick("Language", "Idioma")
    }

    /// What `other` is called in this one
    pub fn name_of(self, other: Self) -> &'static str {
        match other {
            Self::En => self.pick("English", "Inglés"),
            Self::Es => self.pick("Spanish", "Español"),
        }
    }

    pub fn tag(self) -> &'static str {
        self.pick("en", "es")
    }

    pub fn autostart(self) -> &'static str {
        self.pick(
            "Start Conduit with the system",
            "Iniciar Conduit con el sistema",
        )
    }

    pub fn autostart_unreadable(self) -> &'static str {
        self.pick(
            "Couldn’t read this setting.",
            "No se pudo leer este ajuste.",
        )
    }

    pub fn autostart_failed(self) -> &'static str {
        self.pick(
            "Couldn’t change this setting.",
            "No se pudo cambiar este ajuste.",
        )
    }

    pub fn check_update(self) -> &'static str {
        self.pick("Check for updates", "Buscar actualizaciones")
    }

    pub fn checking_update(self) -> &'static str {
        self.pick("Checking…", "Buscando…")
    }

    pub fn up_to_date(self) -> &'static str {
        self.pick("You’re up to date.", "Tienes la última versión.")
    }

    pub fn update_available(self, version: &str) -> String {
        format!(
            "{} {version} {}",
            self.pick("Version", "Versión"),
            self.pick("available.", "disponible.")
        )
    }

    pub fn update_failed(self) -> &'static str {
        self.pick("Couldn’t check.", "No se pudo buscar.")
    }

    pub fn update_title(self) -> &'static str {
        self.pick("Update available", "Actualización disponible")
    }

    pub fn downloading_title(self) -> &'static str {
        self.pick("Downloading the update", "Descargando la actualización")
    }

    pub fn installing_title(self) -> &'static str {
        self.pick("Installing the update", "Instalando la actualización")
    }

    pub fn update_failed_title(self) -> &'static str {
        self.pick("Couldn’t update", "No se pudo actualizar")
    }

    /// When a version came out
    pub fn released(self, at: OffsetDateTime) -> String {
        format!(
            "{} {}",
            self.pick("Released on", "Publicada el"),
            self.day(at)
        )
    }

    pub fn installed(self, version: &str) -> String {
        match self {
            Self::En => format!("You have version {version} installed."),
            Self::Es => format!("Tienes instalada la versión {version}."),
        }
    }

    pub fn restart_needed(self) -> &'static str {
        self.pick(
            "To update, Conduit will have to restart.",
            "Para actualizar, Conduit deberá reiniciarse.",
        )
    }

    pub fn restarts_by_itself(self) -> &'static str {
        self.pick(
            "Conduit will restart when it’s done.",
            "Conduit se reiniciará al terminar.",
        )
    }

    pub fn release_notes(self) -> &'static str {
        self.pick("What’s new in this version", "Novedades de esta versión")
    }

    pub fn percent(self, percent: u8) -> String {
        match self {
            Self::En => format!("{percent}%"),
            Self::Es => format!("{percent}\u{a0}%"),
        }
    }

    pub fn later(self) -> &'static str {
        self.pick("Later", "Más tarde")
    }

    pub fn install_now(self) -> &'static str {
        self.pick("Install now", "Instalar ahora")
    }

    /// What failed, and what to do
    pub fn update_failure(self, failure: Option<Failure>) -> (&'static str, &'static str) {
        match failure {
            Some(Failure::NotInstalled) => (
                self.pick(
                    "Conduit isn’t running from its app.",
                    "Conduit no se abrió desde su app.",
                ),
                self.pick("Open it from Applications.", "Ábrelo desde Aplicaciones."),
            ),
            Some(Failure::Gone) => (
                self.pick(
                    "This version is no longer available.",
                    "Esta versión ya no está disponible.",
                ),
                self.pick(
                    "Conduit will offer the next one.",
                    "Conduit te avisará de la siguiente.",
                ),
            ),
            Some(Failure::Install) => (
                self.pick("It couldn’t be installed.", "No se pudo instalar."),
                self.pick("Try again.", "Vuelve a intentarlo."),
            ),
            Some(Failure::Download) | None => (
                self.pick("It couldn’t be downloaded.", "No se pudo descargar."),
                self.pick("Try again.", "Vuelve a intentarlo."),
            ),
        }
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

    /// The names a phone gives: loom's are in English, and a list from before Conduit kept them says "Unknown"
    fn browser(self, name: &str) -> &str {
        match name {
            "" | "Unknown" | "Unknown Browser" => {
                self.pick("Unknown browser", "Navegador desconocido")
            }
            name => name,
        }
    }

    fn device(name: &str) -> Option<&str> {
        match name {
            "" | "Unknown" | "Unknown Device" => None,
            "Android device" => Some("Android"),
            "Kindle device" => Some("Kindle"),
            "Palm device" => Some("Palm"),
            "Linux computer" => Some("Linux"),
            "macOS computer" => Some("macOS"),
            "Windows computer" => Some("Windows"),
            name => Some(name),
        }
    }

    /// Who asks
    pub fn approval_from(self, browser: &str, device: &str) -> String {
        let browser = self.browser(browser);
        let device = Self::device(device)
            .unwrap_or_else(|| self.pick("unknown device", "dispositivo desconocido"));

        format!("{browser} {} {device}", self.pick("on", "en"))
    }

    /// A device in the list
    pub fn device_name(self, browser: &str, device: &str) -> String {
        let unknown = self.pick("Unknown device", "Dispositivo desconocido");
        let browser = self.browser(browser);
        match Self::device(device) {
            None if browser == self.browser("") => unknown.into(),
            device => format!("{} · {browser}", device.unwrap_or(unknown)),
        }
    }

    /// When a device was authorized, as the web UI writes dates. `tag` tells it from others that look the same.
    pub fn authorized(self, at: Option<OffsetDateTime>, tag: Option<&str>) -> String {
        let date = self.date(at);

        match tag {
            Some(tag) => format!("{date} · {tag}"),
            None => date,
        }
    }

    fn date(self, at: Option<OffsetDateTime>) -> String {
        let Some(at) = at else {
            return self.pick("Unknown date", "Fecha desconocida").into();
        };
        let (hour, minute) = (at.hour(), at.minute());
        let time = match self {
            Self::En => {
                let half = if hour < 12 { "AM" } else { "PM" };
                format!("{}:{minute:02} {half}", (hour + 11) % 12 + 1)
            }
            Self::Es => format!("{hour:02}:{minute:02}"),
        };

        format!(
            "{} {}, {time}",
            self.pick("Authorized on", "Autorizado el"),
            self.day(at)
        )
    }

    fn day(self, at: OffsetDateTime) -> String {
        let (day, year) = (at.day(), at.year());
        let month = usize::from(u8::from(at.month())) - 1;

        match self {
            Self::En => format!("{} {day}, {year}", MONTHS_EN[month]),
            Self::Es => format!("{day} {} {year}", MONTHS_ES[month]),
        }
    }

    pub fn devices_note(self) -> &'static str {
        self.pick(
            "They can reconnect without asking for permission.",
            "Pueden volver a conectarse sin pedir permiso.",
        )
    }

    pub fn devices_none(self) -> (&'static str, &'static str) {
        (
            self.pick("No authorized devices.", "No hay dispositivos autorizados."),
            self.pick(
                "Link one with the code or the QR.",
                "Vincula uno con el código o el QR.",
            ),
        )
    }

    pub fn devices_unreadable(self) -> &'static str {
        self.pick(
            "Couldn’t read the devices.",
            "No se pudieron leer los dispositivos.",
        )
    }

    pub fn revoke(self) -> &'static str {
        self.pick("Revoke", "Revocar")
    }

    pub fn cancel(self) -> &'static str {
        self.pick("Cancel", "Cancelar")
    }

    pub fn revoke_title(self) -> &'static str {
        self.pick("Revoke access?", "¿Revocar el acceso?")
    }

    /// What revoking does, or that it `failed`
    pub fn revoke_details(self, failed: bool) -> (&'static str, &'static str) {
        if failed {
            return (
                self.pick("Couldn’t revoke access.", "No se pudo revocar el acceso."),
                self.pick("Try again.", "Vuelve a intentarlo."),
            );
        }

        (
            self.pick(
                "Any session on this device will close.",
                "Se cerrará cualquier sesión de este dispositivo.",
            ),
            self.pick(
                "It will need your permission to reconnect.",
                "Para volver a conectarse, necesitará tu permiso.",
            ),
        )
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_read_as_the_web_ui_writes_them() {
        let at = |timestamp| Some(OffsetDateTime::from_unix_timestamp(timestamp).unwrap());
        let (afternoon, midnight) = (at(1_797_956_640), at(1_788_220_800));

        for (at, es, en) in [
            (afternoon, "22 dic 2026, 16:24", "Dec 22, 2026, 4:24 PM"),
            (midnight, "1 sept 2026, 00:00", "Sep 1, 2026, 12:00 AM"),
        ] {
            assert_eq!(
                Language::Es.authorized(at, None),
                format!("Autorizado el {es}")
            );
            assert_eq!(
                Language::En.authorized(at, None),
                format!("Authorized on {en}")
            );
            assert_eq!(
                Language::Es.authorized(at, Some("#2")),
                format!("Autorizado el {es} · #2")
            );
        }
        assert_eq!(Language::Es.authorized(None, None), "Fecha desconocida");
    }
}
