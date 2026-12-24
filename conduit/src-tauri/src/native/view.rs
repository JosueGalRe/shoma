//! The native window's root component: 608 × 400, laid out as the design's coordinates.

use std::time::Duration;

use nsh_core::{
    element::{run_on_main_thread, ClipboardWrite},
    prelude::*,
    LiveRegion,
};

use super::{
    approval,
    art::{self, icon},
    controls::{design_text, icon_button, link, secondary_button},
    copy::Language,
    devices::{self, Devices},
    dialog::{unread_under_dialogs, Dialogs},
    host,
    settings::{self, Settings},
    state::{spaced_code, AttemptHold, Health, Screen, WindowState},
    update,
};
use crate::manager::ConduitState;

pub const MARCELLUS: &str = "Marcellus";
pub const PLAYFAIR: &str = "Playfair";

const FONTS: [&[u8]; 3] = [
    include_bytes!("../../../../packages/ui/src/fonts/marcellus-latin.woff2"),
    include_bytes!("fonts/playfair-regular.woff2"),
    include_bytes!("fonts/playfair-medium.woff2"),
];
const COPIED_FOR: Duration = Duration::from_secs(2);
const ATTEMPT_SHOWS_FOR: Duration = Duration::from_millis(900);

/// The screens that share their elements, so a change within one only updates its text
#[derive(Clone, Copy, PartialEq)]
enum Layout {
    Ready,
    Loading,
    ClientClosed,
    Problem,
    Concealed,
}

impl From<&Screen> for Layout {
    fn from(screen: &Screen) -> Self {
        match screen {
            Screen::Ready { .. } => Self::Ready,
            Screen::Preparing | Screen::Reconnecting { .. } => Self::Loading,
            Screen::ClientClosed => Self::ClientClosed,
            Screen::Problem(_) => Self::Problem,
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum CopyResult {
    Idle,
    Copied,
    Failed,
}

#[component]
pub fn ConduitWindow() -> impl IntoElement {
    let state = signal(WindowState::default());
    let chosen = signal(None::<Language>);
    let language = computed(move || {
        chosen
            .get()
            .unwrap_or_else(|| Language::from_tag(&locale().to_string()))
    });

    let hold = signal(AttemptHold::default());
    on_host_event(host::CONNECTION, move |data| {
        match serde_json::from_value::<ConduitState>(data.clone()) {
            Ok(connection) => show_connection(state, hold, connection),
            Err(error) => {
                tracing::error!(%error, "unexpected connection state for the native window")
            }
        }
    });
    on_host_event(host::CODE, move |data| {
        let code = data
            .as_str()
            .filter(|code| !code.is_empty())
            .map(str::to_string);
        state.update(|state| state.code = code);
    });
    let code_visible = signal(false);
    on_host_event(host::CODE_VISIBLE, move |data| {
        code_visible.set(data.as_bool().unwrap_or(false))
    });
    on_host_event(host::PRESENT, move |data| {
        let revision = data.clone();
        #[cfg(target_os = "macos")]
        let minimizes = data.get(super::MINIMIZE).is_some();
        spawn(async move {
            // The main thread takes it after it mounts what changed until now
            let _ = run_on_main_thread(|| {}).await;
            // What is mounted reaches Core Animation as that turn of the main thread ends, and the screen a frame or two later
            #[cfg(target_os = "macos")]
            if minimizes {
                next_frame().await;
                next_frame().await;
            }
            host_post(host::PRESENTABLE, revision);
        });
    });
    on_host_event(host::WEB_URL, move |data| {
        let web_url = data.as_str().unwrap_or_default().to_string();
        state.update(|state| state.web_url = web_url);
    });
    on_host_event(host::LANGUAGE, move |data| {
        chosen.set(data.as_str().map(Language::from_tag))
    });

    provide_context(Dialogs(signal(Vec::new())));
    let requests = approval::requests();
    let asked = computed(move || requests.with(|requests| !requests.is_empty()));
    let update = update::update();
    // Not over a request, nor in a window that is only up for one
    let updates =
        computed(move || update.with(Option::is_some) && !asked.get() && code_visible.get());
    let waits = computed(move || asked.get() || updates.get());
    let devices = devices::devices();
    let settings = settings::settings();

    effect(move || host_post(host::TEXT_SCALE, serde_json::json!(font_scale())));
    effect(move || host_post(host::SPEAKS, language.get().tag().into()));

    // Nothing is drawn with a fallback font first
    let fonts_ready = signal(false);
    spawn(async move {
        for font in FONTS {
            if let Err(error) = register_font(font).await {
                tracing::error!(%error, "failed to register a font of the native window");
            }
        }
        fonts_ready.set(true);
    });

    view()
        .w(px(art::WIDTH))
        .h(px(art::HEIGHT))
        .overflow_hidden()
        .bg(rgb(0x09131d))
        // Windows rounds the window itself; there the view is an opaque child window
        .when(cfg!(target_os = "macos"), |window| {
            window
                .rounded(px(art::WINDOW_RADIUS))
                .border_1()
                .border_color(art::alpha(0x9ec4d8, 0.27))
        })
        .child(art::backdrop())
        .child(when(
            move || fonts_ready.get(),
            move || {
                let content = content(state, code_visible, devices, settings, language);
                view()
                    .absolute()
                    .inset_0()
                    .child(unread_under_dialogs(content))
                    .child(devices::list(devices, waits, code_visible, language))
                    .child(settings::dialog(settings, waits, code_visible, language))
                    .child(devices::question(devices, waits, code_visible, language))
                    .child(update::dialog(
                        update,
                        updates,
                        settings.version,
                        code_visible,
                        language,
                    ))
                    .child(approval::dialog(requests, code_visible, language))
            },
        ))
}

fn show_connection(state: Signal<WindowState>, hold: Signal<AttemptHold>, next: ConduitState) {
    let shown = state.with_untracked(|state| state.connection.clone());
    let mut taken = (None, None);
    hold.update(|hold| taken = hold.take(&shown, next));
    let (connection, attempt) = taken;
    if let Some(connection) = connection {
        state.update(|state| state.connection = connection);
    }
    let Some(attempt) = attempt else {
        return;
    };
    spawn(async move {
        timer(ATTEMPT_SHOWS_FOR).await;
        let mut failure = None;
        hold.update(|hold| failure = hold.release(attempt));
        if let Some(failure) = failure {
            state.update(|state| state.connection = failure);
        }
    });
}

fn content(
    state: Signal<WindowState>,
    code_visible: Signal<bool>,
    devices: Devices,
    settings: Settings,
    language: Memo<Language>,
) -> View {
    let screen = computed(move || state.with(WindowState::screen));
    let layout = computed(move || match screen.with(|screen| Layout::from(screen)) {
        Layout::Ready if !code_visible.get() => Layout::Concealed,
        layout => layout,
    });

    view()
        .absolute()
        .inset_0()
        .child(header(settings, language))
        .child(dynamic(move || {
            let body = appearing();
            match layout.get() {
                Layout::Ready => body.child(ready(screen, language)),
                Layout::Concealed => body,
                Layout::Loading => body
                    .child(art::motif(150.0))
                    .child(centered(304.0, 150.0, (48.0, 48.0)).child(art::loader()))
                    .child(message(211.0, screen, language)),
                Layout::ClientClosed => body
                    .child(art::motif(150.0))
                    .child(centered(304.0, 150.0, (48.0, 48.0)).child(art::glyph(
                        icon::INFO,
                        48.0,
                        art::FOCUS_RING,
                    )))
                    .child(message(211.0, screen, language)),
                Layout::Problem => body
                    .child(art::motif(122.0))
                    .child(centered(304.0, 122.0, (48.0, 48.0)).child(art::glyph(
                        icon::ERROR,
                        48.0,
                        art::DANGER,
                    )))
                    .child(message(177.0, screen, language))
                    .child(
                        secondary_button(move || language.get().retry(), || post(host::RETRY))
                            .absolute()
                            .left(px(198.5))
                            .top(px(249.5)),
                    ),
            }
        }))
        .child(footer(state, devices, language))
}

/// A layer over the whole window that fades in
pub fn appearing() -> View {
    fading_in(view())
        .absolute()
        .inset_0()
        .pointer_events(PointerEvents::BoxNone)
}

pub fn fading_in(view: View) -> View {
    view.bind_motion(
        &motion().entering(
            MotionPreset::FadeIn
                .spec()
                .timing(|_| KeyframeTiming::new(200.0)),
        ),
    )
}

fn post(name: &'static str) {
    host_post(name, serde_json::Value::Null);
}

/// A box of `size` centered on a point of the window, its children centered in it
pub fn centered(x: f32, y: f32, size: (f32, f32)) -> View {
    view()
        .absolute()
        .left(px(x - size.0 / 2.0))
        .top(px(y - size.1 / 2.0))
        .w(px(size.0))
        .h(px(size.1))
        .items_center()
        .justify_center()
}

/// Where dragging moves the window, from its top left corner
pub fn grip(width: f32, height: f32) -> View {
    let grip = view()
        .absolute()
        .left_0()
        .top_0()
        .w(px(width))
        .h(px(height));
    // On Windows the view is a child window, and only its parent can start the move
    #[cfg(windows)]
    let grip = grip.on_press_down(|| post(host::DRAG));
    #[cfg(target_os = "macos")]
    let grip = grip.window_drag(true).child(
        native(super::double_click::NAME)
            .test_id(super::double_click::NAME)
            .absolute()
            .inset_0(),
    );

    grip
}

fn header(settings: Settings, language: Memo<Language>) -> impl IntoElement {
    let bar = view()
        .absolute()
        .left_0()
        .top_0()
        .w(px(art::WIDTH))
        .h(px(72.0));

    // Up to the buttons, so pressing one doesn't move the window
    bar.child(grip(490.0, 72.0))
        .child(
            view()
                .absolute()
                .left(px(27.0))
                .top(px(14.0))
                .h(px(44.0))
                .justify_center()
                .pointer_events(PointerEvents::None)
                .child(
                    design_text("Sho’ma")
                        .role(AccessibilityRole::Header)
                        .font_family(MARCELLUS)
                        .text_size(px(34.0))
                        .letter_spacing(px(-0.12))
                        .text_color(rgb(0xd9c99b)),
                ),
        )
        .child(
            icon_button(
                icon::SETTINGS,
                move || language.get().settings(),
                move || settings.show(),
            )
            .absolute()
            .left(px(498.0))
            .top(px(16.0)),
        )
        .child(
            icon_button(
                icon::CLOSE,
                move || language.get().close(),
                || post(host::CLOSE),
            )
            .absolute()
            .left(px(547.0))
            .top(px(16.0)),
        )
}

pub fn title(label: impl IntoReactive<SharedString>) -> Text {
    design_text(label)
        .font_family(PLAYFAIR)
        .text_size(px(23.0))
        .text_center()
        .text_color(rgb(art::TEXT))
}

fn ready(screen: Memo<Screen>, language: Memo<Language>) -> impl IntoElement {
    let code = computed(move || {
        screen.with(|screen| match screen {
            Screen::Ready { code, .. } => code.clone(),
            _ => String::new(),
        })
    });
    let pairing = computed(move || {
        screen.with(|screen| match screen {
            Screen::Ready { link, .. } => link.clone(),
            _ => None,
        })
    });

    view()
        .absolute()
        .inset_0()
        .pointer_events(PointerEvents::BoxNone)
        .child(art::divider())
        .child(
            centered(161.0, 116.0, (270.0, 32.0)).child(
                title(move || SharedString::from(language.get().code_title()))
                    .font_weight(FontWeight::MEDIUM),
            ),
        )
        .child(
            centered(161.0, 191.0, (270.0, 60.0)).child(
                design_text(move || code.with(|code| spaced_code(code)))
                    // Read digit by digit, not as a number
                    .label(move || {
                        let digits: Vec<_> = code.get().chars().map(String::from).collect();
                        SharedString::from(digits.join(" "))
                    })
                    .font_family(MARCELLUS)
                    .text_size(px(47.0))
                    .letter_spacing(px(3.0))
                    .text_color(rgb(0xfff9eb)),
            ),
        )
        .child(
            copy_button(code, language)
                .absolute()
                .left(px(55.5))
                .top(px(247.5)),
        )
        .child(
            centered(447.0, 116.0, (290.0, 32.0)).child(
                title(move || SharedString::from(language.get().qr_title()))
                    .font_weight(FontWeight::MEDIUM),
            ),
        )
        .child(when(
            move || pairing.with(Option::is_some),
            move || {
                centered(447.0, 226.0, (art::QR_BOX, art::QR_BOX))
                    .rounded(px(12.0))
                    .shadow([BoxShadow {
                        offset_y: px(3.0),
                        blur: px(12.0),
                        color: art::alpha(0x01080e, 0.4).into(),
                        ..BoxShadow::default()
                    }])
                    .role(AccessibilityRole::Image)
                    .label(move || SharedString::from(language.get().qr_label()))
                    .test_id("qr")
                    .child(
                        canvas(move || {
                            pairing.with(|link| art::qr_code(link.as_deref().unwrap_or_default()))
                        })
                        .size(px(art::QR_BOX)),
                    )
            },
        ))
}

fn copy_button(code: Memo<String>, language: Memo<Language>) -> View {
    let result = signal(CopyResult::Idle);
    let presses = signal(0_u32);
    // A new code hasn't been copied yet
    effect(move || {
        code.with(|_| ());
        result.set(CopyResult::Idle);
    });

    let label = move || match result.get() {
        CopyResult::Idle => language.get().copy(),
        CopyResult::Copied => language.get().copied(),
        CopyResult::Failed => language.get().copy_failed(),
    };
    let copy = move || {
        let copied = code.get_untracked();
        presses.update(|presses| *presses += 1);
        let press = presses.get_untracked();
        spawn(async move {
            let written = set_clipboard_text(copied.clone()).await;
            if code.get_untracked() != copied {
                return;
            }
            result.set(match written {
                ClipboardWrite::Failed => CopyResult::Failed,
                ClipboardWrite::Written | ClipboardWrite::Requested => CopyResult::Copied,
            });
            announce_for_accessibility(untracked(label));
            timer(COPIED_FOR).await;
            if presses.get_untracked() == press {
                result.set(CopyResult::Idle);
            }
        });
    };

    secondary_button(label, copy)
}

/// The title at `y` and its detail under it
fn message(y: f32, screen: Memo<Screen>, language: Memo<Language>) -> impl IntoElement {
    let texts = computed(move || screen.with(|screen| language.get().message(screen)));

    view()
        .absolute()
        .left(px(32.0))
        .top(px(y - 16.0))
        .w(px(544.0))
        .items_center()
        .gap(px(9.0))
        .accessibility_live_region(|| LiveRegion::Polite)
        .child(
            title(move || SharedString::from(texts.with(|(title, _)| title.clone())))
                .letter_spacing(px(1.84))
                .line_height(px(32.0)),
        )
        .child(
            design_text(move || texts.with(|(_, detail)| detail.clone()))
                .font_family(PLAYFAIR)
                .text_size(px(18.0))
                .line_height(px(26.0))
                .letter_spacing(px(1.08))
                .text_center()
                .text_color(rgb(art::MUTED)),
        )
}

fn footer(
    state: Signal<WindowState>,
    devices: Devices,
    language: Memo<Language>,
) -> impl IntoElement {
    let relay = computed(move || state.with(WindowState::relay_health));
    let lcu = computed(move || state.with(WindowState::lcu_health));

    view()
        .absolute()
        .left_0()
        .top(px(art::FOOTER_TOP))
        .w(px(art::WIDTH))
        .h(px(art::HEIGHT - art::FOOTER_TOP))
        .child(status(
            24.0,
            move || language.get().relay(relay.get()),
            move || health_color(relay.get(), art::GOLD),
        ))
        .child(status(
            172.0,
            move || language.get().lcu(lcu.get()),
            move || health_color(lcu.get(), art::GREY),
        ))
        .child(centered(468.0, 30.0, (250.0, 32.0)).child(link(
            20.0,
            move || language.get().devices(),
            move || devices.show(),
        )))
}

fn health_color(health: Health, off: u32) -> u32 {
    match health {
        Health::Good => art::MINT,
        Health::Pending => art::GOLD,
        Health::Off => off,
        Health::Failed => art::DANGER,
    }
}

fn status(
    left: f32,
    label: impl Fn() -> &'static str + 'static,
    color: impl Fn() -> u32 + Copy + 'static,
) -> impl IntoElement {
    view()
        .absolute()
        .left(px(left))
        .top_0()
        .h(px(60.0))
        .flex_row()
        .items_center()
        .gap(px(5.0))
        .child(
            view()
                .size(px(13.0))
                .rounded_full()
                .items_center()
                .justify_center()
                .bg(move || art::alpha(color(), 0.08))
                .transition_colors()
                .duration(200.0)
                .child(
                    view()
                        .size(px(7.0))
                        .rounded_full()
                        .bg(move || rgb(color()))
                        .transition_colors()
                        .duration(200.0),
                ),
        )
        .child(
            design_text(move || label().to_string())
                .accessibility_live_region(|| LiveRegion::Polite)
                .font_family(PLAYFAIR)
                .font_weight(FontWeight::MEDIUM)
                .text_size(px(15.5))
                .letter_spacing(px(0.1))
                .text_color(rgb(art::MUTED)),
        )
}
