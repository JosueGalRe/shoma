//! Whether the user has the native window open, apart from the times a device approval shows it on its own.

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct Presence {
    open: bool,
    minimized: bool,
    /// Up only for the device approvals, until the last one is over
    lent: bool,
    /// macOS hid the whole app for the user, even while a request brings it back (`lifted`)
    hidden: bool,
    lifted: bool,
    /// The app the requests took the user from, by its process, while the user stays here
    #[cfg(target_os = "macos")]
    interrupted: Option<i32>,
    /// The user minimizes it, which waits until the code is off the screen. The number tells this time from another.
    #[cfg(target_os = "macos")]
    minimizing: Option<u64>,
}

/// How the window goes back to where the user had it
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Leave {
    Hide,
    Minimize,
}

impl Presence {
    /// The user asked for the window, which makes it theirs even while a request waits
    pub fn opened(&mut self) {
        *self = Self {
            open: true,
            ..Self::default()
        };
    }

    pub fn closed(&mut self) {
        *self = Self {
            hidden: self.hidden,
            lifted: self.lifted,
            ..Self::default()
        };
    }

    /// The app hid or came back, by the user or for a request
    #[cfg(target_os = "macos")]
    pub fn app_hidden(&mut self, hidden: bool) {
        if hidden || !self.lifted {
            self.hidden = hidden;
            self.lifted = false;
        }
        if hidden {
            self.minimizing = None;
        }
    }

    /// The user minimizes the window: the code goes first. `false` if it's already on its way.
    #[cfg(target_os = "macos")]
    pub fn minimizes(&mut self, time: u64) -> bool {
        if self.minimizing.is_some() {
            return false;
        }
        self.minimizing = Some(time);

        true
    }

    /// The code is off the screen for that `time`. Whether the window goes now: not if something else happened since,
    /// nor if it doesn't have the keyboard any more, which brings the code back.
    #[cfg(target_os = "macos")]
    pub fn minimizes_now(&mut self, time: u64, is_focused: bool) -> bool {
        if self.minimizing != Some(time) {
            return false;
        }
        self.minimizing = None;
        if is_focused {
            self.resized(true);
        }

        is_focused
    }

    /// A request needs the window, which stays
    #[cfg(target_os = "macos")]
    pub fn stays(&mut self) {
        self.minimizing = None;
    }

    /// The window changed size, which is how it tells it was minimized or restored
    pub fn resized(&mut self, minimized: bool) {
        // One that a request restored is still minimized for the user
        if self.open && (minimized || !self.lent) {
            self.minimized = minimized;
            self.lent = false;
        }
    }

    /// The window is up for a request
    pub fn request_shown(&mut self) {
        #[cfg(target_os = "macos")]
        self.stays();
        self.lent = !self.shows_code();
        self.lifted = self.hidden;
    }

    /// No request waits any longer; what to do with the window, unless it stays
    pub fn requests_over(&mut self) -> Option<Leave> {
        let lent = std::mem::take(&mut self.lent);
        let leave = match (self.open, self.minimized) {
            (false, _) => lent.then_some(Leave::Hide),
            (true, minimized) => (lent && minimized).then_some(Leave::Minimize),
        };
        // It goes now, so nothing is left to wait for
        #[cfg(target_os = "macos")]
        if leave.is_some() {
            self.minimizing = None;
        }

        leave
    }

    /// Whether the app has to hide again too, once `requests_over`
    #[cfg(target_os = "macos")]
    pub fn hides_app(&mut self) -> bool {
        std::mem::take(&mut self.lifted)
    }

    /// A request comes up; `front` is the app in front, unless it's this one
    #[cfg(target_os = "macos")]
    pub fn interrupts(&mut self, front: Option<i32>) {
        if front.is_some() {
            self.interrupted = front;
        }
    }

    /// The user went to another app
    #[cfg(target_os = "macos")]
    pub fn left(&mut self) {
        self.interrupted = None;
        self.minimizing = None;
    }

    /// The app to give the user back to, once no request waits. `front` is the one in front, this one's being `own`,
    /// where the user may be in another window than the request's; it's still the interrupted one when a request ends
    /// before its window gets there.
    #[cfg(target_os = "macos")]
    pub fn returns_to(
        &mut self,
        front: Option<i32>,
        own: i32,
        in_other_window: bool,
    ) -> Option<i32> {
        self.interrupted
            .take()
            .filter(|_| !in_other_window)
            .filter(|app| front.is_some_and(|front| front == own || front == *app))
    }

    pub fn is_open(self) -> bool {
        self.open
    }

    /// Whether the user or a request has the window up
    pub fn on_screen(self) -> bool {
        (self.lent || self.shows_code()) && (self.lifted || !self.hidden)
    }

    /// The code and the QR are drawn only while the user has the window in sight
    pub fn shows_code(self) -> bool {
        #[cfg(target_os = "macos")]
        if self.minimizing.is_some() {
            return false;
        }

        self.open && !self.minimized && !self.hidden
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opened() -> Presence {
        let mut presence = Presence::default();
        presence.opened();
        presence
    }

    #[test]
    fn a_hidden_window_hides_again_after_the_last_request() {
        let mut presence = Presence::default();
        presence.request_shown();
        presence.request_shown();
        assert!(presence.on_screen() && !presence.shows_code());
        assert_eq!(presence.requests_over(), Some(Leave::Hide));
        assert_eq!(presence, Presence::default());
        assert_eq!(presence.requests_over(), None);
    }

    #[test]
    fn an_open_window_stays() {
        let mut presence = opened();
        presence.request_shown();
        assert!(presence.shows_code());
        assert_eq!(presence.requests_over(), None);
        assert_eq!(presence, opened());
    }

    #[test]
    fn what_the_user_does_during_a_request_counts() {
        let mut presence = Presence::default();
        presence.request_shown();
        presence.opened();
        assert_eq!(presence.requests_over(), None);
        assert!(presence.shows_code());

        presence.request_shown();
        presence.closed();
        assert!(!presence.on_screen());
        assert_eq!(presence.requests_over(), None);

        // A second request after the user closed the window on the first
        presence.request_shown();
        assert_eq!(presence.requests_over(), Some(Leave::Hide));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_hidden_app_hides_again_with_its_window_as_it_was() {
        for (mut presence, leave) in [(opened(), None), (Presence::default(), Some(Leave::Hide))] {
            let before = presence;
            presence.app_hidden(true);
            assert!(!presence.on_screen() && !presence.shows_code());

            for _ in 0..2 {
                presence.request_shown();
                presence.app_hidden(false);
                assert!(presence.on_screen() && !presence.shows_code());
            }
            assert_eq!(presence.requests_over(), leave);
            assert!(presence.hides_app());
            assert!(!presence.on_screen() && !presence.shows_code());
            presence.app_hidden(true);

            presence.app_hidden(false);
            assert_eq!(presence, before);
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn hiding_or_showing_the_app_during_a_request_counts() {
        // Hidden on the request, before or after which it was already hidden
        for hidden_before in [false, true] {
            let mut presence = opened();
            presence.app_hidden(hidden_before);
            presence.request_shown();
            presence.app_hidden(false);
            presence.app_hidden(true);
            assert!(!presence.on_screen() && !presence.shows_code());
            assert_eq!(presence.requests_over(), None);
            assert!(!presence.hides_app(), "it's hidden already");
            presence.app_hidden(false);
            assert!(presence.shows_code());
        }

        // From the Dock or the tray
        let mut presence = opened();
        presence.app_hidden(true);
        presence.request_shown();
        presence.opened();
        assert!(presence.shows_code());
        assert_eq!(presence.requests_over(), None);
        assert!(!presence.hides_app());

        // ⌘W
        presence.app_hidden(true);
        presence.request_shown();
        presence.closed();
        assert_eq!(presence.requests_over(), None);
        assert!(presence.hides_app());
        presence.app_hidden(false);
        assert_eq!(presence, Presence::default());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_app_a_request_interrupted_comes_back_unless_the_user_chose() {
        const OWN: i32 = 1;
        const EDITOR: i32 = 2;
        const BROWSER: i32 = 3;
        let interrupted = |during: fn(&mut Presence)| {
            let mut presence = Presence::default();
            presence.interrupts(Some(EDITOR));
            presence.request_shown();
            during(&mut presence);
            presence
        };

        // The second request finds this app in front, because of the first
        let mut presence = interrupted(|presence| presence.interrupts(None));
        assert_eq!(presence.returns_to(Some(OWN), OWN, false), Some(EDITOR));
        assert_eq!(presence.returns_to(Some(OWN), OWN, false), None, "once");
        assert_eq!(
            interrupted(|_| {}).returns_to(Some(EDITOR), OWN, false),
            Some(EDITOR),
            "this app was still on its way to the front"
        );

        // The user went elsewhere, or did something with the window
        assert_eq!(
            interrupted(|_| {}).returns_to(Some(BROWSER), OWN, false),
            None
        );
        for during in [Presence::left, Presence::opened, Presence::closed] {
            assert_eq!(interrupted(during).returns_to(Some(OWN), OWN, false), None);
        }

        // The user is in another window of this app, such as About
        assert_eq!(interrupted(|_| {}).returns_to(Some(OWN), OWN, true), None);

        // From where another request takes them
        let mut presence = interrupted(|presence| {
            presence.left();
            presence.interrupts(Some(BROWSER));
        });
        assert_eq!(presence.returns_to(Some(OWN), OWN, false), Some(BROWSER));

        // This app was already in front
        let mut presence = opened();
        presence.interrupts(None);
        assert_eq!(presence.returns_to(Some(OWN), OWN, false), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn minimizing_waits_for_the_code_to_go_and_only_for_its_own_time() {
        let minimizing = |time| {
            let mut presence = opened();
            assert!(presence.minimizes(time) && !presence.shows_code());
            presence
        };
        let mut presence = minimizing(1);
        assert!(!presence.minimizes(2), "it's on its way");
        assert!(!presence.minimizes_now(2, true));
        assert!(presence.minimizes_now(1, true) && !presence.shows_code());
        assert!(!presence.minimizes_now(1, true), "once");
        presence.resized(false);
        assert_eq!(presence, opened());

        // Another window has the keyboard
        let mut presence = minimizing(1);
        assert!(!presence.minimizes_now(1, false));
        assert_eq!(presence, opened());

        // What happens meanwhile counts, and the answer comes late
        let hides: fn(&mut Presence) = |presence| {
            presence.app_hidden(true);
            presence.app_hidden(false);
        };
        for (during, after) in [
            (Presence::opened as fn(&mut Presence), opened()),
            (Presence::stays, opened()),
            (Presence::request_shown, opened()),
            (Presence::left, opened()),
            (hides, opened()),
            (Presence::closed, Presence::default()),
        ] {
            let mut presence = minimizing(1);
            during(&mut presence);
            assert_eq!(presence, after);
            assert!(!presence.minimizes_now(1, true));
            // Nor does it answer for the next time
            assert!(presence.minimizes(2) && !presence.minimizes_now(1, true));
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_minimized_window_that_is_minimized_on_a_request_stays_so() {
        // Already there as the request ends, or on its way
        for ends_first in [false, true] {
            let mut presence = opened();
            presence.resized(true);
            presence.request_shown();
            assert!(presence.minimizes(1));
            if ends_first {
                assert_eq!(presence.requests_over(), Some(Leave::Minimize));
                assert!(!presence.minimizes_now(1, true));
            } else {
                assert!(presence.minimizes_now(1, true));
                assert_eq!(presence.requests_over(), None);
            }
            assert!(!presence.shows_code());
            presence.resized(false);
            assert_eq!(presence, opened());
        }
    }

    #[test]
    fn a_minimized_window_goes_back_to_the_taskbar() {
        let mut presence = opened();
        presence.resized(true);
        assert!(!presence.shows_code());

        presence.request_shown();
        presence.resized(false);
        assert!(presence.on_screen() && !presence.shows_code());
        assert_eq!(presence.requests_over(), Some(Leave::Minimize));
        presence.resized(true);
        assert!(!presence.on_screen());

        // Minimized by the user on a request, then restored
        presence.request_shown();
        presence.resized(false);
        presence.resized(true);
        assert_eq!(presence.requests_over(), None);
        presence.resized(false);
        assert_eq!(presence, opened());
    }
}
