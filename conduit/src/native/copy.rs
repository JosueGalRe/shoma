//! The native window's labels and the data its messages need.

use std::borrow::Cow;
use time::OffsetDateTime;

use super::state::{Health, Screen};
pub use crate::i18n::Language;
use crate::{
    i18n::{format, text},
    manager::ConduitErrorCode,
    updates::Failure,
};

macro_rules! labels {
    ($($method:ident => $id:literal),* $(,)?) => {
        $(pub fn $method(self) -> String {
            text(self, $id)
        })*
    };
}

impl Language {
    labels! {
        brand => "window-brand",
        code_title => "code-title",
        qr_title => "qr-title",
        qr_label => "qr-label",
        copy => "copy-code",
        copied => "copied",
        copy_failed => "copy-failed",
        retry => "retry",
        close => "close",
        cancel => "cancel",
        settings => "settings",
        language => "language",
        autostart => "autostart",
        autostart_unreadable => "autostart-unreadable",
        autostart_failed => "autostart-failed",
        project_link => "project-link",
        check_update => "check-update",
        checking_update => "checking-update",
        up_to_date => "up-to-date",
        update_failed => "update-failed",
        update_title => "update-title",
        downloading_title => "downloading-title",
        installing_title => "installing-title",
        update_failed_title => "update-failed-title",
        restart_needed => "restart-needed",
        restarts_by_itself => "restarts-by-itself",
        release_notes => "release-notes",
        later => "later",
        install_now => "install-now",
        devices => "devices",
        devices_note => "devices-note",
        devices_unreadable => "devices-unreadable",
        revoke => "revoke",
        revoke_title => "revoke-title",
        approval_title => "approval-title",
        approval_grants => "approval-grants",
        approval_warning => "approval-warning",
        reject => "reject",
        authorize => "authorize",
    }

    pub fn name_of(self, other: Self) -> String {
        text(self, &format!("language-{}", other.tag()))
    }

    pub fn settings_version(self, version: &str) -> String {
        format(self, "settings-version", &[("version", version)])
    }

    pub fn update_available(self, version: &str) -> String {
        format(self, "update-available", &[("version", version)])
    }

    pub fn update_version(self, version: &str) -> String {
        format(self, "update-version", &[("version", version)])
    }

    pub fn released(self, at: OffsetDateTime) -> String {
        format(self, "released", &[("date", &self.day(at))])
    }

    pub fn installed(self, version: &str) -> String {
        format(self, "installed", &[("version", version)])
    }

    pub fn percent(self, percent: u8) -> String {
        format(self, "percent", &[("percent", &percent.to_string())])
    }

    /// What failed, and what to do
    pub fn update_failure(self, failure: Option<Failure>) -> (String, String) {
        let (error, action) = match failure {
            Some(Failure::NotInstalled) => ("update-not-installed", "update-open-app"),
            Some(Failure::Gone) => ("update-gone", "update-next"),
            Some(Failure::Install) => ("install-failed", "try-again"),
            Some(Failure::Download) | None => ("download-failed", "try-again"),
        };
        (text(self, error), text(self, action))
    }

    /// Loom sends English names; lists from before Conduit kept them say "Unknown".
    fn browser(self, name: &str) -> Cow<'_, str> {
        match name {
            "" | "Unknown" | "Unknown Browser" => text(self, "unknown-browser").into(),
            name => name.into(),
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

    pub fn approval_from(self, browser: &str, device: &str) -> String {
        let browser = self.browser(browser);
        let device = Self::device(device)
            .map(Cow::Borrowed)
            .unwrap_or_else(|| text(self, "approval-unknown-device").into());
        format(
            self,
            "approval-from",
            &[("browser", &browser), ("device", &device)],
        )
    }

    pub fn device_name(self, browser: &str, device: &str) -> String {
        let browser = self.browser(browser);
        let unknown = text(self, "unknown-device");
        let device = match Self::device(device) {
            None if browser == self.browser("") => return unknown,
            device => device.unwrap_or(&unknown),
        };
        format(
            self,
            "device-name",
            &[("device", device), ("browser", &browser)],
        )
    }

    /// `tag` tells otherwise identical devices apart.
    pub fn authorized(self, at: Option<OffsetDateTime>, tag: Option<&str>) -> String {
        let date = match at {
            Some(at) => format(
                self,
                "authorized",
                &[("date", &self.day(at)), ("time", &self.time(at))],
            ),
            None => text(self, "unknown-date"),
        };
        match tag {
            Some(tag) => format(self, "authorized-tagged", &[("date", &date), ("tag", tag)]),
            None => date,
        }
    }

    fn time(self, at: OffsetDateTime) -> String {
        let hour = at.hour();
        let id = if hour < 12 { "time-am" } else { "time-pm" };
        let hour = if self.uses_12_hour_clock() {
            ((hour + 11) % 12 + 1).to_string()
        } else {
            format!("{hour:02}")
        };
        format(
            self,
            id,
            &[("hour", &hour), ("minute", &format!("{:02}", at.minute()))],
        )
    }

    fn day(self, at: OffsetDateTime) -> String {
        let month = text(self, &format!("month-{}", u8::from(at.month())));
        format(
            self,
            "date",
            &[
                ("day", &at.day().to_string()),
                ("month", &month),
                ("year", &at.year().to_string()),
            ],
        )
    }

    pub fn devices_none(self) -> (String, String) {
        (text(self, "devices-none"), text(self, "devices-link"))
    }

    pub fn revoke_device(self, device: &str, tag: Option<&str>) -> String {
        match tag {
            Some(tag) => format(
                self,
                "revoke-device-tagged",
                &[("device", device), ("tag", tag)],
            ),
            None => format(self, "revoke-device", &[("device", device)]),
        }
    }

    pub fn revoke_subject(self, device: &str, tag: &str) -> String {
        format(self, "revoke-subject", &[("tag", tag), ("device", device)])
    }

    pub fn revoke_details(self, failed: bool) -> (String, String) {
        if failed {
            return (text(self, "revoke-failed"), text(self, "try-again"));
        }
        (
            text(self, "revoke-session"),
            text(self, "revoke-permission"),
        )
    }

    pub fn relay(self, health: Health) -> String {
        text(
            self,
            match health {
                Health::Good => "relay-good",
                Health::Pending => "relay-pending",
                Health::Off => "relay-off",
                Health::Failed => "relay-failed",
            },
        )
    }

    pub fn lcu(self, health: Health) -> String {
        text(
            self,
            match health {
                Health::Good => "lcu-good",
                Health::Pending => "lcu-pending",
                Health::Off => "lcu-off",
                Health::Failed => "lcu-failed",
            },
        )
    }

    /// The title and detail of the screens without a code
    pub fn message(self, screen: &Screen) -> (String, String) {
        let id = match screen {
            Screen::Ready { .. } => return (String::new(), String::new()),
            Screen::ClientClosed => "client-closed",
            Screen::Preparing => "preparing",
            Screen::Reconnecting { attempt } => {
                return (
                    text(self, "reconnecting"),
                    format(
                        self,
                        "reconnecting-detail",
                        &[("attempt", &attempt.to_string())],
                    ),
                );
            }
            Screen::Problem(ConduitErrorCode::RelayUnreachable) => "relay-unreachable",
            Screen::Problem(ConduitErrorCode::RegistrationFailed) => "registration-failed",
            Screen::Problem(ConduitErrorCode::ServerError) => "server-error",
            Screen::Problem(ConduitErrorCode::LcuUnavailable) => "lcu-unavailable",
        };
        (text(self, id), text(self, &format!("{id}-detail")))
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
