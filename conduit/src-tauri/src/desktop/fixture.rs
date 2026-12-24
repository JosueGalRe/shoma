//! `--fixture <state>`: Conduit's own window and event loop on the synthetic data of `native/fixtures.rs`. For QA. It has
//! none of what `run` starts: no single instance, tray, connection or stored data.

use std::{convert::Infallible, error::Error, rc::Rc, time::Duration};

use tao::{
    event::{Event, StartCause},
    event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopWindowTarget},
};
use tokio::runtime::{Handle, Runtime};

#[cfg(target_os = "macos")]
use super::menu;
use super::{create_from, while_busy, window, Desktop, Main, ENDING};
use crate::{
    native::{self, app::App, fixtures, View},
    preferences::PreferencesFile,
};

/// With an update, how long the window takes to come back once it's closed
const AWAY: Duration = Duration::from_secs(5);

/// What the end of the window means, as there's no tray to open it again from
pub struct Fixture {
    app: Desktop,
    comes_back: bool,
    /// The last time it closed that was acted on
    closed: u64,
}

impl Fixture {
    /// Hidden, with all of the state `name` told to the view that `put_view` puts in the window
    pub fn start(
        app: &Desktop,
        name: &str,
        language: Option<&str>,
        put_view: impl FnOnce(&Desktop) -> Result<(), Box<dyn Error>>,
    ) -> Result<Self, Box<dyn Error>> {
        fixtures::start(app, name, language, put_view)?;

        Ok(Self {
            app: app.clone(),
            comes_back: fixtures::release(name).is_some(),
            closed: 0,
        })
    }

    /// After each event: once the window closes the fixture ends, or the window comes back later. One event may have
    /// closed it and opened it again, or the other way round.
    pub fn follow(&mut self) {
        let Some(turns) = self.app.view().map(View::turns) else {
            return;
        };
        if std::mem::replace(&mut self.closed, turns.closed()) == turns.closed() {
            return;
        }
        if !self.comes_back {
            self.app.post(Main::Quit);
            return;
        }
        if turns.has_opened_since() {
            return;
        }
        let app = self.app.clone();
        self.app.runtime().spawn(async move {
            tokio::time::sleep(AWAY).await;
            // Looked at in its turn: the window may have opened, or closed again, or the end been asked, until then
            app.post(Main::Run(Box::new(move |app| {
                let is_away = app.view().is_some_and(|view| view.turns() == turns);
                if is_away && !app.queue().ends {
                    native::show(app);
                }
            })));
        });
    }
}

/// Ctrl+Q and nothing else, by what Windows says of a key that goes down
#[cfg(any(windows, test))]
fn is_ctrl_q(message: u32, key: usize, [control, alt, shift]: [bool; 3]) -> bool {
    const WM_KEYDOWN: u32 = 0x0100;

    message == WM_KEYDOWN && key == usize::from(b'Q') && control && !alt && !shift
}

/// The app's event loop, which on Windows ends with Ctrl+Q in the window too: there's no tray, and Alt+F4 only closes it.
/// On macOS the menu bar has ⌘Q.
fn create(runtime: Handle, preferences: PreferencesFile) -> (EventLoop<()>, Desktop) {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut builder = EventLoopBuilder::with_user_event();
    #[cfg(windows)]
    let asks = {
        use nsh_platform_windows::windows::Win32::UI::{
            Input::KeyboardAndMouse::{GetKeyState, VIRTUAL_KEY, VK_CONTROL, VK_MENU, VK_SHIFT},
            WindowsAndMessaging::MSG,
        };
        use tao::platform::windows::EventLoopBuilderExtWindows;

        let app = Rc::new(std::cell::OnceCell::<Desktop>::new());
        let asks = app.clone();
        builder.with_msg_hook(move |message| {
            // SAFETY: Tao gives the `MSG` it has just taken from this thread's queue
            let message = unsafe { &*message.cast::<MSG>() };
            // SAFETY: it only reads this thread's keyboard; the high bit is for a key that's down
            let is_down = |key: VIRTUAL_KEY| unsafe { GetKeyState(i32::from(key.0)) } < 0;
            let held = [VK_CONTROL, VK_MENU, VK_SHIFT].map(is_down);
            let quits = is_ctrl_q(message.message, message.wParam.0, held);
            if let (true, Some(app)) = (quits, asks.get()) {
                app.post(Main::Quit);
            }

            quits
        });
        app
    };
    let (event_loop, app) = create_from(builder, runtime, preferences);
    #[cfg(windows)]
    let _ = asks.set(app.clone());

    (event_loop, app)
}

/// Runs only the window until the user closes it or quits. An unknown `name` is an error before anything starts.
pub fn run(name: &str, language: Option<String>) -> Result<Infallible, Box<dyn Error>> {
    fixtures::check(name)?;
    let name = name.to_string();
    let runtime = Runtime::new()?;
    let preferences = PreferencesFile::new(None);
    let (event_loop, app) = create(runtime.handle().clone(), preferences);
    let mut runtime = Some(runtime);
    let mut fixture = None;
    #[cfg(target_os = "macos")]
    let menu = menu::install()?;
    #[cfg(target_os = "macos")]
    app.hear_menus();

    let open = move |app: &Desktop, target: &EventLoopWindowTarget<()>| {
        app.set_window(Some(Rc::new(window::Window::new(target, app.clone())?)));
        let fixture = Fixture::start(app, &name, language.as_deref(), native::put_view)?;
        native::show(app);

        Ok::<_, Box<dyn Error>>(fixture)
    };
    event_loop.run(move |event, target, flow| match event {
        Event::NewEvents(StartCause::Init) => {
            *flow = ControlFlow::Wait;
            match while_busy(|_| open(&app, target)) {
                Ok(opened) => fixture = Some(opened),
                Err(error) => {
                    eprintln!("the fixture can't start: {error}");
                    *flow = ControlFlow::ExitWithCode(2);
                }
            }
        }
        Event::LoopDestroyed => while_busy(|_| {
            fixture = None;
            app.release_window();
            app.finish();
            if let Some(runtime) = runtime.take() {
                runtime.shutdown_timeout(ENDING);
            }
        }),
        event => {
            let Some(running) = &mut fixture else {
                return;
            };
            let goes_on = app.hear(event, |_main| {
                #[cfg(target_os = "macos")]
                if let Main::Speaks(language) = _main {
                    menu.speak(*language);
                }
            });
            running.follow();
            if !goes_on {
                fixture = None;
                *flow = ControlFlow::Exit;
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_ctrl_q_going_down_quits() {
        const Q: usize = 0x51;
        let control = [true, false, false];
        assert!(is_ctrl_q(0x0100, Q, control));
        // Going up, with Alt, as a character, and the control character it would be
        for message in [0x0101, 0x0104, 0x0102, 0x0010] {
            assert!(!is_ctrl_q(message, Q, control));
        }
        for key in [0x11, 0x57, 0x71, 0x73] {
            assert!(!is_ctrl_q(0x0100, key, control));
        }
        // Alone, with AltGr, which is Ctrl+Alt, and with Shift
        for held in [
            [false, false, false],
            [true, true, false],
            [true, false, true],
        ] {
            assert!(!is_ctrl_q(0x0100, Q, held));
        }
    }

    /// Tao's event loop only exists on the main thread, so getting to it would panic here
    #[test]
    fn an_unknown_state_ends_before_anything_starts() {
        for name in ["", "other", "Connected", "connected ", "--language"] {
            let error = run(name, None).unwrap_err().to_string();
            assert!(error.starts_with(&format!("unknown fixture {name:?}")));
            for known in fixtures::NAMES {
                assert!(error.contains(known), "{error}");
            }
        }
    }
}
