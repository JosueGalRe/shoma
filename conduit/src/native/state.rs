//! What the native window shows, derived from the events of `ConnectionManager`.

use crate::manager::{ConduitErrorCode, ConduitState, LcuState, RelayState};

#[derive(Clone, Debug, Default, PartialEq)]
pub struct WindowState {
    pub connection: ConduitState,
    /// `None` until the relay confirms it: a persisted code may no longer be valid
    pub code: Option<String>,
    pub web_url: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Screen {
    ClientClosed,
    Preparing,
    Reconnecting { attempt: u32 },
    Problem(ConduitErrorCode),
    Ready { code: String, link: Option<String> },
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Health {
    Good,
    Pending,
    Off,
    Failed,
}

impl WindowState {
    pub fn screen(&self) -> Screen {
        let ConduitState {
            relay,
            lcu,
            error,
            reconnect_attempt,
        } = self.connection;

        if let Some(error) = error {
            return Screen::Problem(error);
        }

        match (relay, lcu, &self.code) {
            (RelayState::Connected | RelayState::Paired, _, Some(code)) => Screen::Ready {
                code: code.clone(),
                link: pairing_link(&self.web_url, code),
            },
            (RelayState::Connected | RelayState::Paired, _, None) => Screen::Preparing,
            (RelayState::Waiting | RelayState::Connecting, LcuState::Waiting, _) => {
                Screen::ClientClosed
            }
            (
                RelayState::Waiting | RelayState::Connecting,
                LcuState::Connecting | LcuState::Connected,
                _,
            ) => match reconnect_attempt {
                0 => Screen::Preparing,
                attempt => Screen::Reconnecting { attempt },
            },
        }
    }

    pub fn relay_health(&self) -> Health {
        match (self.connection.error, self.connection.relay) {
            (
                Some(
                    ConduitErrorCode::RelayUnreachable
                    | ConduitErrorCode::RegistrationFailed
                    | ConduitErrorCode::ServerError,
                ),
                _,
            ) => Health::Failed,
            (_, RelayState::Connected | RelayState::Paired) => Health::Good,
            (_, RelayState::Connecting) => Health::Pending,
            (_, RelayState::Waiting) => Health::Off,
        }
    }

    pub fn lcu_health(&self) -> Health {
        match (self.connection.error, self.connection.lcu) {
            (Some(ConduitErrorCode::LcuUnavailable), _) => Health::Failed,
            (_, LcuState::Connected) => Health::Good,
            (_, LcuState::Connecting) => Health::Pending,
            (_, LcuState::Waiting) => Health::Off,
        }
    }
}

/// Keeps a new attempt on screen for a moment: a relay that is down turns it away in milliseconds, and the last failure
/// would look like it never went. The attempt's own failure waits behind it.
#[derive(Clone, Default, PartialEq)]
pub struct AttemptHold {
    attempt: u32,
    holding: bool,
    failure: Option<ConduitState>,
}

impl AttemptHold {
    /// What to show for `next`, if anything yet, and the attempt to `release` later when one starts
    pub fn take(
        &mut self,
        shown: &ConduitState,
        next: ConduitState,
    ) -> (Option<ConduitState>, Option<u32>) {
        if self.holding && next.error.is_some() {
            self.failure = Some(next);
            return (None, None);
        }

        let trying = next.error.is_none()
            && next.lcu != LcuState::Waiting
            && matches!(next.relay, RelayState::Waiting | RelayState::Connecting);
        let starts = trying && shown.error.is_some();
        if starts {
            self.attempt += 1;
        }
        self.holding = trying && (starts || self.holding);
        self.failure = None;

        (Some(next), starts.then_some(self.attempt))
    }

    /// Ends the moment of `attempt`; its failure, if it came meanwhile
    pub fn release(&mut self, attempt: u32) -> Option<ConduitState> {
        if attempt != self.attempt {
            return None;
        }
        self.holding = false;
        self.failure.take()
    }
}

/// The link the web UI's QR carries too (`access-code-section.tsx`)
fn pairing_link(web_url: &str, code: &str) -> Option<String> {
    let base = web_url.trim();
    let base = base.strip_suffix('/').unwrap_or(base);

    (!base.is_empty()).then(|| format!("{base}/?code={code}"))
}

/// "726384" as "726 384"; any other shape as it comes
pub fn spaced_code(code: &str) -> String {
    match (code.len(), code.is_ascii()) {
        (6, true) => format!("{} {}", &code[..3], &code[3..]),
        _ => code.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(relay: RelayState, lcu: LcuState) -> WindowState {
        WindowState {
            connection: ConduitState {
                relay,
                lcu,
                error: None,
                reconnect_attempt: 0,
            },
            code: Some("726384".into()),
            web_url: "https://loom.example/".into(),
        }
    }

    #[test]
    fn a_known_code_stays_hidden_until_the_relay_connects() {
        assert_eq!(
            state(RelayState::Waiting, LcuState::Waiting).screen(),
            Screen::ClientClosed
        );
        assert_eq!(
            state(RelayState::Connecting, LcuState::Connected).screen(),
            Screen::Preparing
        );
    }

    #[test]
    fn ready_carries_the_link_of_the_current_code() {
        assert_eq!(
            state(RelayState::Paired, LcuState::Connected).screen(),
            Screen::Ready {
                code: "726384".into(),
                link: Some("https://loom.example/?code=726384".into()),
            }
        );
    }

    #[test]
    fn connected_without_a_code_keeps_preparing() {
        let mut state = state(RelayState::Connected, LcuState::Connected);
        state.code = None;
        assert_eq!(state.screen(), Screen::Preparing);
    }

    #[test]
    fn an_attempt_after_a_failure_is_a_reconnection() {
        let mut state = state(RelayState::Waiting, LcuState::Connecting);
        state.connection.reconnect_attempt = 2;
        assert_eq!(state.screen(), Screen::Reconnecting { attempt: 2 });
    }

    #[test]
    fn a_new_attempt_shows_before_its_failure_and_never_hides_success() {
        let failed = ConduitState {
            error: Some(ConduitErrorCode::RelayUnreachable),
            ..state(RelayState::Waiting, LcuState::Connected).connection
        };
        let trying = state(RelayState::Connecting, LcuState::Connected).connection;
        let connected = state(RelayState::Connected, LcuState::Connected).connection;
        let mut hold = AttemptHold::default();

        // The first failure has no attempt to wait for
        assert_eq!(
            hold.take(&trying, failed.clone()),
            (Some(failed.clone()), None)
        );
        assert_eq!(
            hold.take(&failed, trying.clone()),
            (Some(trying.clone()), Some(1))
        );
        assert_eq!(hold.take(&trying, failed.clone()), (None, None));
        assert_eq!(hold.release(1), Some(failed.clone()));

        // A connection shows at once, and dropping it does too
        hold.take(&failed, trying.clone());
        assert_eq!(
            hold.take(&trying, connected.clone()),
            (Some(connected.clone()), None)
        );
        assert_eq!(
            hold.take(&connected, failed.clone()),
            (Some(failed.clone()), None)
        );
        assert_eq!(hold.release(2), None);

        // An earlier attempt's moment doesn't cut a later one's
        hold.take(&failed, trying.clone());
        hold.take(&trying, failed.clone());
        assert_eq!(hold.release(2), None);
        assert_eq!(hold.release(3), Some(failed));
    }

    #[test]
    fn a_failure_only_marks_its_own_side() {
        let mut relay = state(RelayState::Waiting, LcuState::Connected);
        relay.connection.error = Some(ConduitErrorCode::RelayUnreachable);
        assert_eq!(
            (relay.relay_health(), relay.lcu_health()),
            (Health::Failed, Health::Good)
        );

        let mut lcu = state(RelayState::Paired, LcuState::Waiting);
        lcu.connection.error = Some(ConduitErrorCode::LcuUnavailable);
        assert_eq!(
            (lcu.relay_health(), lcu.lcu_health()),
            (Health::Good, Health::Failed)
        );
        assert_eq!(
            lcu.screen(),
            Screen::Problem(ConduitErrorCode::LcuUnavailable)
        );
    }
}
