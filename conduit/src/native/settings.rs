//! The settings: the language, starting with the system, and the version with its updates.

use std::time::Duration;

use nsh_core::{
    element::{on_key_with, open_url, KeyOptions},
    prelude::*,
    AccessibilityState, AccessibilityValue, Checked, LiveRegion,
};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{
    art::{self, icon},
    controls::{button, design_text, icon_button, link, pressable, tertiary_button},
    copy::Language,
    dialog::{armed_after, panel, plain, rule, shell, veil, yields_focus, Frame},
    host,
    view::{appearing, fading_in, grip, MARCELLUS, PLAYFAIR},
};

const PROJECT: &str = "https://github.com/JosueGalRe/shoma";
const PANEL: Frame = Frame {
    x: 34.0,
    y: 59.0,
    w: 540.0,
    h: 282.0,
};
const SELECT: Frame = Frame {
    x: 354.0,
    y: 137.0,
    w: 188.0,
    h: 48.0,
};
/// Keeps the dropdown inside the settings panel (bottom 341px - select bottom 185px - 8px margin)
/// while showing a peeking row when more than 3 languages are available.
const LIST_MAX_HEIGHT: f32 = PANEL.y + PANEL.h - (SELECT.y + SELECT.h) - 8.0;
/// From the panel's left margin to what is at its right
const COLUMN: f32 = 230.0;
pub const VERSION_CHARS: usize = 14;
const FADE: Duration = Duration::from_millis(150);

#[derive(Clone, Copy, PartialEq)]
enum Autostart {
    /// The app hasn't said yet
    Unknown,
    Unreadable,
    Is(bool),
}

#[derive(Clone, PartialEq)]
enum Check {
    Idle,
    Running(u64),
    UpToDate,
    Available(String),
    Failed,
}

#[derive(Deserialize)]
struct AutostartRead {
    enabled: Option<bool>,
    attempt: Option<u64>,
    #[serde(default)]
    failed: bool,
}

#[derive(Deserialize)]
struct UpdateChecked {
    attempt: u64,
    failed: bool,
    version: Option<String>,
}

#[derive(Clone, Copy)]
pub struct Settings {
    open: Signal<bool>,
    selecting: Signal<bool>,
    /// The installed one
    pub version: Signal<String>,
    autostart: Signal<Autostart>,
    /// The attempt to change it that the app hasn't answered yet
    switching: Signal<Option<u64>>,
    switch_failed: Signal<bool>,
    check: Signal<Check>,
    last_attempt: Signal<u64>,
}

/// Follows what the app says of them
pub fn settings() -> Settings {
    let settings = Settings {
        open: signal(false),
        selecting: signal(false),
        version: signal(String::new()),
        autostart: signal(Autostart::Unknown),
        switching: signal(None),
        switch_failed: signal(false),
        check: signal(Check::Idle),
        last_attempt: signal(0),
    };
    on_host_event(host::VERSION, move |data| {
        settings
            .version
            .set(data.as_str().unwrap_or_default().into());
    });
    on_host_event(
        host::AUTOSTART,
        move |data| match AutostartRead::deserialize(data) {
            Ok(read) => settings.autostart_read(&read),
            Err(error) => tracing::error!(%error, "unexpected autostart for the native window"),
        },
    );
    on_host_event(
        host::UPDATE_CHECKED,
        move |data| match UpdateChecked::deserialize(data) {
            Ok(checked) => settings.update_checked(checked),
            Err(error) => tracing::error!(%error, "unexpected end of an update check"),
        },
    );
    on_host_event(host::CLOSED, move |_| settings.close());

    settings
}

impl Settings {
    pub fn show(self) {
        host_post(host::READ_AUTOSTART, Value::Null);
        self.open.set(true);
    }

    /// Whatever the app still has to answer is no longer for what's on the screen
    fn close(self) {
        self.selecting.set(false);
        self.open.set(false);
        self.switching.set(None);
        self.switch_failed.set(false);
        self.check.set(Check::Idle);
    }

    fn next_attempt(self) -> u64 {
        self.last_attempt.update(|attempt| *attempt += 1);
        self.last_attempt.get_untracked()
    }

    /// The state is always the last one read, whoever asked; the failure is only of the attempt on the screen
    fn autostart_read(self, read: &AutostartRead) {
        self.autostart
            .set(read.enabled.map_or(Autostart::Unreadable, Autostart::Is));
        if read.attempt.is_some() && read.attempt == self.switching.get_untracked() {
            self.switching.set(None);
            self.switch_failed.set(read.failed);
        }
    }

    fn switch_autostart(self) {
        let Autostart::Is(enabled) = self.autostart.get_untracked() else {
            return;
        };
        if self.switching.get_untracked().is_none() {
            let attempt = self.next_attempt();
            self.switching.set(Some(attempt));
            self.switch_failed.set(false);
            host_post(
                host::SET_AUTOSTART,
                json!({ "enable": !enabled, "attempt": attempt }),
            );
        }
    }

    fn check_update(self) {
        if !self.is_checking() {
            let attempt = self.next_attempt();
            self.check.set(Check::Running(attempt));
            host_post(host::CHECK_UPDATE, attempt.into());
        }
    }

    fn is_checking(self) -> bool {
        self.check.with(|check| matches!(check, Check::Running(_)))
    }

    fn update_checked(self, checked: UpdateChecked) {
        if self.check.get_untracked() != Check::Running(checked.attempt) {
            return;
        }
        self.check.set(match checked.version {
            _ if checked.failed => Check::Failed,
            Some(version) => Check::Available(plain(&version, VERSION_CHARS)),
            None => Check::UpToDate,
        });
    }
}

/// They step aside, as they are, for an update or a request (`waits`)
pub fn dialog(
    settings: Settings,
    waits: Memo<bool>,
    code_visible: Signal<bool>,
    language: Memo<Language>,
) -> impl IntoElement {
    let armed = armed_after(waits);
    effect(move || {
        if waits.get() {
            settings.selecting.set(false);
        }
    });

    when(
        move || settings.open.get(),
        move || {
            let dialog = shell(code_visible);
            let (field, options) = select(settings, language);
            dialog
                .label(move || SharedString::from(language.get().settings()))
                .on_cancel(move || {
                    if settings.selecting.get_untracked() {
                        settings.selecting.set(false);
                    } else {
                        settings.close();
                    }
                })
                .child(
                    view()
                        .absolute()
                        .inset_0()
                        .opacity(move || if waits.get() { 0.0_f32 } else { 1.0 })
                        .transition_opacity()
                        .duration(200.0)
                        .child(veil())
                        .child(grip(art::WIDTH, PANEL.y))
                        .child(
                            panel(
                                || PANEL,
                                icon_button(
                                    icon::CLOSE,
                                    move || language.get().close(),
                                    move || settings.close(),
                                ),
                                move || language.get().settings(),
                            )
                            .child(row_label(161.0, 20.0, move || language.get().language()))
                            .child(field)
                            .child(rule(66.0, 200.0, 476.0, 0.15))
                            .child(autostart(settings, language))
                            .child(rule(36.0, 268.0, 536.0, 0.42))
                            .child(updates(settings, armed, language))
                            .child(options),
                        ),
                )
        },
    )
}

/// A line of text from the panel's left margin, centered on `y`
fn line(y: f32, height: f32) -> View {
    view()
        .absolute()
        .left(px(66.0))
        .top(px(y - height / 2.0))
        .h(px(height))
        .justify_center()
}

fn row_label(y: f32, size: f32, label: impl Fn() -> String + 'static) -> impl IntoElement {
    line(y, 28.0).child(
        design_text(label)
            .font_family(PLAYFAIR)
            .text_size(px(size))
            .letter_spacing(px(size * 0.06))
            .text_color(rgb(art::TEXT)),
    )
}

/// How something ended, in the room kept for it under its line, so nothing moves
fn outcome(y: f32, text: impl Fn() -> Option<(String, u32)> + 'static) -> impl IntoElement {
    let text = computed(text);

    line(y, 18.0)
        .w(px(COLUMN))
        .accessibility_live_region(|| LiveRegion::Polite)
        .child(dynamic(move || {
            text.get().map(|(text, color)| {
                fading_in(view()).child(
                    design_text(text)
                        .font_family(PLAYFAIR)
                        .text_size(px(14.0))
                        .letter_spacing(px(0.84))
                        .number_of_lines(1)
                        .text_color(rgb(color)),
                )
            })
        }))
}

// These go straight into the panel: macOS's Tab follows where the views are, and one over the whole window goes first
fn autostart(settings: Settings, language: Memo<Language>) -> [AnyElement; 3] {
    let is_on = move || settings.autostart.get() == Autostart::Is(true);
    let is_known = move || matches!(settings.autostart.get(), Autostart::Is(_));

    [
        row_label(235.0, 18.0, move || language.get().autostart()).into_element(),
        outcome(256.0, move || {
            let language = language.get();
            let text = if settings.autostart.get() == Autostart::Unreadable {
                language.autostart_unreadable()
            } else if settings.switch_failed.get() {
                language.autostart_failed()
            } else {
                return None;
            };
            Some((text, art::DANGER))
        })
        .into_element(),
        button(
            move || SharedString::from(language.get().autostart()),
            move || settings.switch_autostart(),
        )
        .role(AccessibilityRole::Switch)
        .accessibility_state(move || AccessibilityState {
            checked: Some(if is_on() {
                Checked::True
            } else {
                Checked::False
            }),
            disabled: !is_known(),
            busy: settings.switching.get().is_some(),
            ..AccessibilityState::default()
        })
        .absolute()
        .left(px(489.0))
        .top(px(221.0))
        .w(px(53.0))
        .h(px(28.0))
        .rounded(px(14.0))
        .border_1()
        .border_color(rgb(art::TEXT))
        .bg(move || rgb(if is_on() { 0x4c1541 } else { 0x6b6b6b }))
        .opacity(move || if is_known() { 1.0_f32 } else { 0.5 })
        .transition_colors()
        .duration(150.0)
        .child(
            art::dot(20.0, art::TEXT)
                .absolute()
                .left(px(3.0))
                .top(px(3.0))
                .translate_x(move || px(if is_on() { 25.0 } else { 0.0 }))
                .transition_transform()
                .duration(150.0),
        )
        .into_element(),
    ]
}

fn updates(settings: Settings, armed: Signal<bool>, language: Memo<Language>) -> [AnyElement; 3] {
    // The second click on an answer to a request falls on these. A key, which has no clicks, is always for them.
    let is_for_this = move |press: &PressEvent| press.clicks == 0 || armed.get_untracked();
    let check = move || {
        if settings.is_checking() {
            language.get().checking_update()
        } else {
            language.get().check_update()
        }
    };

    [
        line(301.0, 32.0)
            .w(px(COLUMN))
            .flex_row()
            .items_center()
            .gap(px(8.0))
            .child(
                design_text(move || language.get().settings_version(&settings.version.get()))
                    .font_family(PLAYFAIR)
                    .text_size(px(16.0))
                    .letter_spacing(px(0.96))
                    .number_of_lines(1)
                    .flex_shrink(1.0)
                    .text_color(rgb(art::MUTED)),
            )
            .child(
                link(
                    16.0,
                    move || language.get().project_link(),
                    move |press: &PressEvent| {
                        if is_for_this(press) {
                            drop(open_url(PROJECT));
                        }
                    },
                )
                .flex_shrink_0(),
            )
            .into_element(),
        outcome(323.0, move || {
            let language = language.get();
            settings.check.with(|check| match check {
                Check::Idle | Check::Running(_) => None,
                Check::UpToDate => Some((language.up_to_date(), art::MUTED)),
                Check::Available(version) => Some((language.update_available(version), art::MINT)),
                Check::Failed => Some((language.update_failed(), art::DANGER)),
            })
        })
        .into_element(),
        tertiary_button(252.0, check, check, move |press: &PressEvent| {
            if is_for_this(press) {
                settings.check_update();
            }
        })
        .accessibility_state(move || AccessibilityState {
            busy: settings.is_checking(),
            ..AccessibilityState::default()
        })
        .absolute()
        .left(px(298.0))
        .top(px(277.0))
        .into_element(),
    ]
}

/// The language and its options, which go over the rest of the panel. The keyboard goes to the options and back.
fn select(settings: Settings, language: Memo<Language>) -> (impl IntoElement, impl IntoElement) {
    let selecting = settings.selecting;
    let trigger = element_ref();
    let list = element_ref();
    // The list stays while it fades
    let drawn = signal(false);
    effect(move || {
        if selecting.get() {
            drawn.set(true);
        } else if drawn.get_untracked() {
            trigger.focus_back(list);
            spawn(async move {
                timer(FADE).await;
                if !selecting.get_untracked() {
                    drawn.set(false);
                }
            });
        }
    });
    let open = move || {
        trigger.focus_back_origin();
        selecting.set(true);
    };
    let has_keyboard = signal(false);
    effect(move || {
        if has_keyboard.get() && !selecting.get() {
            bind("up", open);
            bind("down", open);
        }
    });

    let field = pressable(move || SharedString::from(language.get().language()), open);
    let field = yields_focus(field, trigger)
        .role(AccessibilityRole::Combobox)
        .accessibility_value(move || {
            let language = language.get();
            Some(AccessibilityValue {
                text: Some(language.name_of(language).into()),
                ..AccessibilityValue::default()
            })
        })
        .accessibility_state(move || AccessibilityState {
            expanded: Some(selecting.get()),
            has_popup: true,
            ..AccessibilityState::default()
        })
        .on_focus(move || has_keyboard.set(true))
        .on_blur(move || has_keyboard.set(false))
        .absolute()
        .left(px(SELECT.x))
        .top(px(SELECT.y))
        .w(px(SELECT.w))
        .h(px(SELECT.h))
        .bg(art::alpha(art::PRESSED, 0.06))
        .border_1()
        .border_color(move || {
            rgb(if selecting.get() {
                art::FOCUS_RING
            } else {
                0x3a6977
            })
        })
        .child(option_text(move || {
            let language = language.get();
            language.name_of(language)
        }))
        .child(
            view()
                .absolute()
                .left(px(151.0))
                .top(px(13.0))
                .rotate(move || deg(if selecting.get() { 180.0 } else { 0.0 }))
                .transition_transform()
                .duration(150.0)
                .child(art::glyph(icon::ARROW_DOWN, 20.0, art::TEXT)),
        );
    let options = when(
        move || drawn.get(),
        move || options(settings, list, language),
    );

    (field, options)
}

fn options(settings: Settings, list: ElementRef, language: Memo<Language>) -> impl IntoElement {
    let selecting = settings.selecting;
    let options = Language::ALL.map(|option| (option, element_ref()));
    let focus = move |at: usize| options[at].1.focus();
    let chosen = move || {
        Language::ALL
            .iter()
            .position(|option| *option == language.get_untracked())
            .unwrap_or_default()
    };
    // What has the keyboard, to move from it
    let focused = signal(chosen());
    // It may open again before it's gone
    effect(move || {
        if selecting.get() {
            focused.set(chosen());
        }
    });
    // Nothing can get it before it's in the window
    let placed = signal(false);
    effect(move || {
        if placed.get() && selecting.get() {
            focus(focused.get());
        }
    });
    effect(move || {
        if selecting.get() {
            let last = Language::ALL.len() - 1;
            bind("up", move || {
                focused.update(|at| *at = at.saturating_sub(1))
            });
            bind("down", move || {
                focused.update(|at| *at = (*at + 1).min(last))
            });
            bind("home", move || focused.set(0));
            bind("end", move || focused.set(last));
            bind("tab", move || selecting.set(false));
            bind("shift+tab", move || selecting.set(false));
        }
    });

    view()
        .absolute()
        .inset_0()
        .pointer_events(move || {
            if selecting.get() {
                PointerEvents::Auto
            } else {
                PointerEvents::None
            }
        })
        // A press outside only closes it
        .child(
            view()
                .absolute()
                .inset_0()
                .on_press_down(move || selecting.set(false)),
        )
        .child(
            appearing().child(
                view()
                    .element_ref(&list)
                    .on_layout(move |_: &_| placed.set(true))
                    .role(AccessibilityRole::Listbox)
                    .label(move || SharedString::from(language.get().language()))
                    .absolute()
                    .left(px(SELECT.x))
                    .top(px(SELECT.y + SELECT.h))
                    .w(px(SELECT.w))
                    .h(px(
                        ((Language::ALL.len() as f32) * SELECT.h).min(LIST_MAX_HEIGHT)
                    ))
                    .rounded(px(4.0))
                    .overflow_hidden()
                    .bg(rgb(0x121e27))
                    .opacity(move || if selecting.get() { 1.0_f32 } else { 0.0 })
                    .transition_opacity()
                    .duration(150.0)
                    .child(
                        scroll()
                            .w(px(SELECT.w))
                            .h(px(
                                ((Language::ALL.len() as f32) * SELECT.h).min(LIST_MAX_HEIGHT)
                            ))
                            .child(view().children(options.map(|(option, handle)| {
                                let is_chosen = move || language.get() == option;
                                let choice = pressable(
                                    move || SharedString::from(language.get().name_of(option)),
                                    move || {
                                        if !selecting.get_untracked() {
                                            return;
                                        }
                                        if language.get_untracked() != option {
                                            host_post(host::SET_LANGUAGE, option.tag().into());
                                        }
                                        selecting.set(false);
                                    },
                                );
                                yields_focus(choice, handle)
                                    .role(AccessibilityRole::Option)
                                    .accessibility_state(move || AccessibilityState {
                                        selected: is_chosen(),
                                        ..AccessibilityState::default()
                                    })
                                    .focus_visible(|style| style.outline_offset(px(-2.0)))
                                    .w(px(SELECT.w))
                                    .h(px(SELECT.h))
                                    .child(
                                        // Over the hover color, which this one doesn't take
                                        view()
                                            .test_id(&format!("chosen-{}", option.tag()))
                                            .absolute()
                                            .inset_0()
                                            .bg(rgb(0x2d515c))
                                            .opacity(
                                                move || if is_chosen() { 1.0_f32 } else { 0.0 },
                                            )
                                            .transition_opacity()
                                            .duration(150.0),
                                    )
                                    .child(option_text(move || language.get().name_of(option)))
                            }))),
                    ),
            ),
        )
}

fn option_text(label: impl Fn() -> String + 'static) -> impl IntoElement {
    view()
        .absolute()
        .left(px(16.0))
        .top_0()
        .h(px(SELECT.h))
        .justify_center()
        .child(
            design_text(label)
                .font_family(MARCELLUS)
                .text_size(px(16.0))
                .letter_spacing(px(1.28))
                .text_color(rgb(art::TEXT)),
        )
}

/// `act` on a `key` of what has the keyboard, for as long as the effect that binds it holds
fn bind(key: &str, act: impl Fn() + 'static) {
    let options = KeyOptions {
        for_focus: true,
        repeat: true,
        ..KeyOptions::default()
    };
    on_key_with(key, options, move |_| act());
}
