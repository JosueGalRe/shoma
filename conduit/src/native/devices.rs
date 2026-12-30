//! The approved devices, and the question before one is revoked.

use std::collections::HashMap;

use nsh_core::{
    element::animate_layout, prelude::*, LayoutAnimation, LayoutCurve, LayoutTransition, LiveRegion,
};
use serde::Deserialize;
use serde_json::{json, Value};
use time::{OffsetDateTime, UtcOffset};

use super::{
    art::{self, icon},
    controls::{design_text, icon_button, primary_button, secondary_button, tertiary_button},
    copy::Language,
    dialog::{
        armed, armed_after, detail, panel, plain, rule, shell, subject, veil, Frame, QUESTION,
    },
    host,
    view::{appearing, centered, grip, PLAYFAIR},
};
use crate::persistence::DeviceEntry;

const PANEL: Frame = Frame {
    x: 36.0,
    y: 48.0,
    w: 536.0,
    h: 304.0,
};
const ROW: f32 = 76.0;
/// The rest scrolls, with a row cut in half to show it
const LIST_HEIGHT: f32 = 168.0;
const NAME_CHARS: usize = 32;
/// Of the line with a name, in a row and in the question. The question's has two, but a long word may leave most of the
/// first one empty.
const ROW_NAME: f32 = 325.0;
const QUESTION_NAME: f32 = 454.0;
/// The question's type is larger than a row's
const QUESTION_TYPE: f32 = 23.0 / 20.0;

#[derive(Clone, Copy)]
pub struct Devices {
    open: Signal<bool>,
    /// `None` when they can't be read
    list: Signal<Option<Vec<DeviceEntry>>>,
    /// The identity the question is about
    asked: Signal<Option<String>>,
    /// The question hasn't been on the screen yet
    fresh: Signal<bool>,
    /// The attempt the user confirmed and the app hasn't answered yet
    revoking: Signal<Option<u64>>,
    last_attempt: Signal<u64>,
    failed: Signal<bool>,
    tags: Signal<Tags>,
}

/// How an attempt to revoke ended
#[derive(Deserialize)]
struct Ended {
    attempt: u64,
    revoked: bool,
}

/// Numbers for the devices that may look the same. Each keeps its own until the list opens again, whatever comes or goes.
#[derive(Clone, Default, PartialEq)]
struct Tags {
    last: u32,
    given: HashMap<String, u32>,
}

impl Tags {
    fn follow(&mut self, list: &[DeviceEntry]) {
        self.given
            .retain(|id, _| list.iter().any(|device| device.identity == *id));
        let looks: Vec<_> = list.iter().map(looks).collect();
        for (at, device) in list.iter().enumerate() {
            let shared = looks.iter().enumerate().any(|(other, others)| {
                other != at && others.iter().zip(&looks[at]).any(|(a, b)| a == b)
            });
            if shared && !self.given.contains_key(&device.identity) {
                self.last += 1;
                self.given.insert(device.identity.clone(), self.last);
            }
        }
    }

    fn of(&self, device: &DeviceEntry) -> Option<String> {
        self.given
            .get(&device.identity)
            .map(|tag| format!("#{tag}"))
    }
}

/// What is sure to be seen of a device, in a row and in the question, in each language
fn looks(device: &DeviceEntry) -> [String; 4] {
    let [en, es] = [Language::En, Language::Es].map(|language| {
        [
            surely_seen(&row_name(language, device), ROW_NAME),
            surely_seen(
                &question_name(language, device),
                QUESTION_NAME / QUESTION_TYPE,
            ),
        ]
    });
    let ([en_row, en_question], [es_row, es_question]) = (en, es);

    [en_row, en_question, es_row, es_question]
}

/// The start of `line` that fits in `width`, whatever its letters and with room for the "…" of a line that is cut
fn surely_seen(line: &str, width: f32) -> String {
    let mut left = width - 18.0;
    line.chars()
        .take_while(|c| {
            left -= widest(*c);
            left >= 0.0
        })
        .collect()
}

/// At least as wide as `c` is in Playfair at 20 px, with its spacing
fn widest(c: char) -> f32 {
    match c {
        ' ' | '·' => 7.0,
        'm' | 'w' => 18.0,
        'a'..='z' | '0'..='9' => 13.0,
        ' '..='~' => 20.5,
        // Of any other font
        _ => 40.0,
    }
}

fn row_name(language: Language, device: &DeviceEntry) -> String {
    language.device_name(
        &plain(&device.browser, NAME_CHARS),
        &plain(&device.device, NAME_CHARS),
    )
}

fn question_name(language: Language, device: &DeviceEntry) -> String {
    language.approval_from(
        &plain(&device.browser, NAME_CHARS),
        &plain(&device.device, NAME_CHARS),
    )
}

#[derive(Clone, Copy, PartialEq)]
enum Content {
    Rows,
    Nobody,
    Unreadable,
}

/// Follows the app's list
pub fn devices() -> Devices {
    let devices = Devices {
        open: signal(false),
        list: signal(None),
        asked: signal(None),
        fresh: signal(false),
        revoking: signal(None),
        last_attempt: signal(0),
        failed: signal(false),
        tags: signal(Tags::default()),
    };
    on_host_event(host::DEVICES, move |data| {
        match serde_json::from_value(data.clone()) {
            Ok(list) => devices.changed(list),
            Err(error) => {
                tracing::error!(%error, "unexpected devices for the native window");
                devices.changed(None);
            }
        }
    });
    on_host_event(host::REVOKE_ENDED, move |data| {
        match Ended::deserialize(data) {
            Ok(ended) => devices.ended(&ended),
            Err(error) => tracing::error!(%error, "unexpected end of a revocation"),
        }
    });
    on_host_event(host::CLOSED, move |_| {
        devices.dismiss();
        devices.open.set(false);
    });

    devices
}

impl Devices {
    pub fn show(self) {
        host_post(host::LIST_DEVICES, Value::Null);
        self.tags.set(Tags::default());
        self.list
            .with_untracked(|list| self.follow(list.as_deref()));
        self.open.set(true);
    }

    fn changed(self, next: Option<Vec<DeviceEntry>>) {
        let count = |list: &Option<Vec<DeviceEntry>>| list.as_ref().map(Vec::len);
        if self.open.get_untracked() && self.list.with_untracked(count) != count(&next) {
            // Not what goes: it's for all that changes with the list, and the code may go then, which has to be at once
            animate_layout(LayoutAnimation {
                delete: None,
                ..LayoutAnimation::all(LayoutTransition::new(LayoutCurve::EaseInEaseOut, 200.0))
            });
        }
        let gone = self.asked.with_untracked(|asked| {
            asked
                .as_ref()
                .is_some_and(|id| !next.iter().flatten().any(|device| device.identity == *id))
        });
        self.follow(next.as_deref());
        self.list.set(next);
        // Or it would ask again by itself if the device came back
        if gone {
            self.dismiss();
        }
    }

    /// A list that can't be read leaves the tags for when it can
    fn follow(self, list: Option<&[DeviceEntry]>) {
        if let Some(list) = list {
            self.tags.update(|tags| tags.follow(list));
        }
    }

    fn ask(self, id: String) {
        self.failed.set(false);
        self.fresh.set(true);
        self.asked.set(Some(id));
    }

    /// Whatever the app still has to answer is no longer for a question on the screen
    fn dismiss(self) {
        self.revoking.set(None);
        self.asked.set(None);
    }

    fn cancel(self) {
        if self.revoking.get_untracked().is_none() {
            self.dismiss();
        }
    }

    fn ended(self, ended: &Ended) {
        if self.revoking.get_untracked() != Some(ended.attempt) {
            return;
        }
        if ended.revoked {
            self.dismiss();
            // The app says it when the list changes, but the answer doesn't depend on that
            host_post(host::LIST_DEVICES, Value::Null);
        } else {
            self.revoking.set(None);
            self.failed.set(true);
        }
    }

    fn revoke(self) {
        let Some(id) = self.asked.get_untracked() else {
            return;
        };
        if self.revoking.get_untracked().is_none() {
            let attempt = self.last_attempt.get_untracked() + 1;
            self.last_attempt.set(attempt);
            self.revoking.set(Some(attempt));
            host_post(
                host::REVOKE_DEVICE,
                json!({ "identity": id, "attempt": attempt }),
            );
        }
    }

    fn tag(self, device: &DeviceEntry) -> Option<String> {
        self.tags.with(|tags| tags.of(device))
    }
}

/// The list. It steps aside, as it is, for its question and for a request (`waits`).
pub fn list(
    devices: Devices,
    waits: Memo<bool>,
    code_visible: Signal<bool>,
    language: Memo<Language>,
) -> impl IntoElement {
    let covered = computed(move || waits.get() || devices.asked.with(Option::is_some));
    let armed = armed_after(covered);
    let close = move || devices.open.set(false);

    when(
        move || devices.open.get(),
        move || {
            shell(code_visible)
                .label(move || SharedString::from(language.get().devices()))
                .on_cancel(close)
                .child(
                    view()
                        .absolute()
                        .inset_0()
                        .opacity(move || if covered.get() { 0.0_f32 } else { 1.0 })
                        .transition_opacity()
                        .duration(200.0)
                        .child(veil())
                        .child(grip(art::WIDTH, PANEL.y))
                        .child(
                            panel(
                                || PANEL,
                                icon_button(icon::CLOSE, move || language.get().close(), close),
                                move || language.get().devices(),
                            )
                            .child(content(devices, armed, language)),
                        ),
                )
        },
    )
}

fn content(devices: Devices, armed: Signal<bool>, language: Memo<Language>) -> impl IntoElement {
    let content = computed(move || {
        devices.list.with(|list| match list.as_deref() {
            None => Content::Unreadable,
            Some([]) => Content::Nobody,
            Some(_) => Content::Rows,
        })
    });

    // From under the heading: macOS's Tab follows where the views are, and one over the whole window goes before "Close"
    let top = PANEL.y + 63.0;
    let content = dynamic(move || match content.get() {
        Content::Rows => appearing().child(rows(devices, armed, language)),
        Content::Nobody => appearing()
            .child(centered(304.0, 180.0, (48.0, 48.0)).child(art::glyph(
                icon::PERSON,
                40.0,
                art::FOCUS_RING,
            )))
            .child(headline(move || language.get().devices_none().0))
            .child(detail(
                272.0,
                move || language.get().devices_none().1,
                || art::MUTED,
            )),
        Content::Unreadable => appearing()
            .child(centered(304.0, 180.0, (48.0, 48.0)).child(art::glyph(
                icon::ERROR,
                40.0,
                art::DANGER,
            )))
            .child(headline(move || language.get().devices_unreadable()))
            .child(
                secondary_button(
                    move || language.get().retry(),
                    || host_post(host::LIST_DEVICES, Value::Null),
                )
                .absolute()
                .left(px(198.5))
                .top(px(273.5)),
            ),
    });

    view()
        .absolute()
        .left_0()
        .top(px(top))
        .w(px(art::WIDTH))
        .h(px(art::HEIGHT - top))
        .pointer_events(PointerEvents::BoxNone)
        .child(
            view()
                .absolute()
                .left_0()
                .top(px(-top))
                .w(px(art::WIDTH))
                .h(px(art::HEIGHT))
                .pointer_events(PointerEvents::BoxNone)
                .child(content),
        )
}

fn headline(label: impl Fn() -> &'static str + 'static) -> impl IntoElement {
    centered(304.0, 234.0, (480.0, 28.0))
        .accessibility_live_region(|| LiveRegion::Polite)
        .child(
            design_text(move || label().to_string())
                .font_family(PLAYFAIR)
                .text_size(px(20.0))
                .letter_spacing(px(1.2))
                .text_center()
                .text_color(rgb(art::TEXT)),
        )
}

fn rows(devices: Devices, armed: Signal<bool>, language: Memo<Language>) -> impl IntoElement {
    let height = move || {
        let count = devices.list.with(|list| list.iter().flatten().count());
        #[allow(clippy::cast_precision_loss)]
        px((count as f32 * ROW).min(LIST_HEIGHT))
    };
    let frame = move || {
        view()
            .absolute()
            .left(px(64.0))
            .top(px(170.0))
            .w(px(480.0))
            .h(height)
            .rounded(px(8.0))
    };

    view()
        .absolute()
        .inset_0()
        .pointer_events(PointerEvents::BoxNone)
        .child(
            view()
                .absolute()
                .left(px(64.0))
                .top(px(130.0))
                .h(px(24.0))
                .justify_center()
                .child(
                    design_text(move || language.get().devices_note().to_string())
                        .font_family(PLAYFAIR)
                        .text_size(px(16.0))
                        .letter_spacing(px(0.96))
                        .text_color(rgb(art::MUTED)),
                ),
        )
        .child(frame().overflow_hidden().child(
            scroll().absolute().inset_0().test_id("devices").child(each(
                move || devices.list.get().unwrap_or_default(),
                |device| device.identity.clone(),
                move |device, index| row(devices, device, index, armed, language),
            )),
        ))
        .child(
            frame()
                .border_1()
                .border_color(art::alpha(art::TEXT, 0.54))
                .pointer_events(PointerEvents::None),
        )
}

fn row(
    devices: Devices,
    device: ReadSignal<DeviceEntry>,
    index: ReadSignal<usize>,
    armed: Signal<bool>,
    language: Memo<Language>,
) -> impl IntoElement {
    let name = move || device.with(|device| row_name(language.get(), device));
    let tag = computed(move || device.with(|device| devices.tag(device)));
    let line = |top: f32, height: f32| {
        view()
            .absolute()
            .left(px(18.0))
            .top(px(top))
            .w(px(ROW_NAME))
            .h(px(height))
            .justify_center()
    };

    view()
        .w(px(480.0))
        .h(px(ROW))
        .flex_shrink_0()
        .child(when(
            move || index.get() > 0,
            || rule(1.0, 0.0, 478.0, 0.38),
        ))
        .child(
            line(12.0, 26.0).child(
                design_text(name)
                    .font_family(PLAYFAIR)
                    .text_size(px(20.0))
                    .letter_spacing(px(1.2))
                    .number_of_lines(1)
                    .text_color(rgb(art::TEXT)),
            ),
        )
        .child(
            line(42.0, 20.0).child(
                design_text(move || {
                    let at = device.with(|device| local(device.last_connected));
                    tag.with(|tag| language.get().authorized(at, tag.as_deref()))
                })
                .font_family(PLAYFAIR)
                .text_size(px(14.0))
                .letter_spacing(px(0.84))
                .number_of_lines(1)
                .text_color(rgb(art::MUTED)),
            ),
        )
        .child(
            tertiary_button(
                116.0,
                move || language.get().revoke(),
                move || {
                    let (verb, name) = (language.get().revoke(), name());
                    tag.with(|tag| match tag {
                        Some(tag) => format!("{verb} {name} · {tag}"),
                        None => format!("{verb} {name}"),
                    })
                },
                move || {
                    if armed.get_untracked() {
                        devices.ask(device.with_untracked(|device| device.identity.clone()));
                    }
                },
            )
            .absolute()
            .left(px(351.0))
            .top(px(14.0)),
        )
}

/// `None` for a device from before Conduit kept the date
pub fn local(timestamp: i64) -> Option<OffsetDateTime> {
    if timestamp <= 0 {
        return None;
    }
    let at = OffsetDateTime::from_unix_timestamp(timestamp).ok()?;

    Some(at.to_offset(UtcOffset::local_offset_at(at).ok()?))
}

/// Asks before revoking. It gives way to a request (`waits`) and comes back after it as new, so no click meant for the
/// request confirms it.
pub fn question(
    devices: Devices,
    waits: Memo<bool>,
    code_visible: Signal<bool>,
    language: Memo<Language>,
) -> impl IntoElement {
    let device = computed(move || {
        devices.asked.with(|asked| {
            let id = asked.as_ref()?;
            devices.list.with(|list| {
                list.iter()
                    .flatten()
                    .find(|device| device.identity == *id)
                    .cloned()
            })
        })
    });
    let about = move || {
        device.with(|device| {
            let Some(device) = device else {
                return String::new();
            };
            let name = question_name(language.get(), device);

            // First, where a name that is cut leaves it
            match devices.tag(device) {
                Some(tag) => format!("{tag} · {name}"),
                None => name,
            }
        })
    };
    let details = move || language.get().revoke_details(devices.failed.get());
    let color = move || {
        if devices.failed.get() {
            art::DANGER
        } else {
            art::MUTED
        }
    };

    when(
        move || device.with(Option::is_some) && !waits.get(),
        move || {
            let armed = armed();
            let comes_back = !devices.fresh.get_untracked();
            devices.fresh.set(false);
            // The second click on "Reject" falls on it. A key, which has no clicks, is always for it.
            let cancel = move |press: &PressEvent| {
                if !comes_back || press.clicks == 0 || armed.get_untracked() {
                    devices.cancel();
                }
            };
            shell(code_visible)
                .role(AccessibilityRole::AlertDialog)
                .label(move || SharedString::from(language.get().revoke_title()))
                .on_cancel(move || devices.cancel())
                .child(veil())
                .child(grip(art::WIDTH, QUESTION.y))
                .child(
                    panel(
                        || QUESTION,
                        art::glyph(icon::WARNING, 24.0, art::DANGER),
                        move || language.get().revoke_title(),
                    )
                    .child(subject(158.0, about))
                    .child(
                        view()
                            .absolute()
                            .inset_0()
                            .pointer_events(PointerEvents::None)
                            .accessibility_live_region(|| LiveRegion::Assertive)
                            .child(detail(202.0, move || details().0, color))
                            .child(detail(225.0, move || details().1, color)),
                    )
                    .child(rule(50.0, 265.0, 508.0, 0.42))
                    .child(
                        secondary_button(move || language.get().cancel(), cancel)
                            .absolute()
                            .left(px(84.5))
                            .top(px(281.5)),
                    )
                    .child(
                        primary_button(
                            move || language.get().revoke(),
                            move || {
                                if armed.get_untracked() {
                                    devices.revoke();
                                }
                            },
                        )
                        .absolute()
                        .left(px(311.5))
                        .top(px(281.5)),
                    ),
                )
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(identity: &str, device: &str, browser: &str) -> DeviceEntry {
        DeviceEntry {
            identity: identity.into(),
            device: device.into(),
            browser: browser.into(),
            last_connected: 0,
        }
    }

    fn tags(tags: &Tags, list: &[DeviceEntry]) -> Vec<String> {
        list.iter()
            .map(|device| tags.of(device).unwrap_or_default())
            .collect()
    }

    #[test]
    fn only_devices_that_may_look_the_same_are_numbered() {
        let long = "Teléfono con un nombre larguísimo";
        for (a, b, same) in [
            (("iPad", "Safari"), ("iPad", "Safari"), true),
            (("Android device", "Chrome"), ("Android", "Chrome"), true),
            (("Unknown Device", ""), ("Unknown", "Unknown Browser"), true),
            // Only in one of the languages
            (("Unknown", "Safari"), ("Unknown device", "Safari"), true),
            (("iPad\u{200b}", "Safari"), (" iPad", "Safari\n"), true),
            // Alike as far as a row shows
            ((long, "Safari"), (long, "Chrome"), true),
            (
                ("WWWWWWWWWWWWWWWWWWWA", "X"),
                ("WWWWWWWWWWWWWWWWWWWB", "X"),
                true,
            ),
            (("iPad", "Safari"), ("iPhone", "Safari"), false),
            (
                ("Android tablet", "Chrome"),
                ("Android tablet", "Firefox"),
                false,
            ),
        ] {
            let list = [device("a", a.0, a.1), device("b", b.0, b.1)];
            let mut given = Tags::default();
            given.follow(&list);
            let expected = if same { ["#1", "#2"] } else { ["", ""] };
            assert_eq!(tags(&given, &list), expected, "{a:?} {b:?}");
        }
    }

    #[test]
    fn a_number_stays_with_its_device() {
        let [a, b, c] = ["x-same", "y-same", "same"].map(|id| device(id, "iPad", "Safari"));
        let mut given = Tags::default();
        given.follow(&[a.clone(), b.clone()]);
        let reordered = [c.clone(), b.clone(), a.clone()];
        given.follow(&reordered);
        assert_eq!(tags(&given, &reordered), ["#3", "#2", "#1"]);

        // Not another's once it's gone, not even its own
        given.follow(std::slice::from_ref(&b));
        assert_eq!(given.of(&b).unwrap(), "#2");
        given.follow(&[a.clone(), b.clone()]);
        assert_eq!(tags(&given, &[a, b]), ["#4", "#2"]);
    }

    /// Whoever reads the list keeps the others out until it's sent, so none can send a newer one first
    #[cfg(feature = "nsh-fixtures")]
    #[test]
    fn a_list_from_before_a_change_never_comes_after_the_one_with_it() {
        use std::time::SystemTime;

        use nsh_core::{
            platform::{Idiom, Os},
            time::Clock,
        };
        use nsh_engine::EngineConfig;
        use nsh_testing::Headless;

        use crate::{
            desktop::testing,
            host::Host,
            native::{app::App, fixtures, read_and_send, root, send_devices, DEVICES_CHANGED},
            persistence,
            preferences::PreferencesFile,
        };

        const IPHONE: &str = "iPhone · Safari";
        const ANDROID: &str = "Android · Chrome";

        let _guard = persistence::device_path_test_guard();
        let dir = tempfile::tempdir().unwrap();
        persistence::set_device_path_override(Some(dir.path().join("devices")));
        persistence::approve_device("iphone", "iPhone", "Safari").unwrap();

        let mut config = EngineConfig {
            viewport: size(px(608.0), px(400.0)),
            clock: Clock::manual(SystemTime::UNIX_EPOCH),
            ..EngineConfig::new(root())
        };
        config.environment.os = Os::Web;
        config.environment.idiom = Idiom::Desktop;
        let mut screen = Headless::start(config).unwrap();
        let connected = fixtures::connection("connected").unwrap();
        screen.send_host_event(host::LANGUAGE, json!("es")).unwrap();
        screen.send_host_event(host::CONNECTION, connected).unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let preferences = PreferencesFile::new(None);
        let (app, _) = testing::app(runtime.handle(), screen.host().clone(), preferences);
        send_devices(&app);
        screen
            .wait_for("role:button[Dispositivos vinculados]")
            .unwrap();
        screen
            .press("role:button[Dispositivos vinculados]")
            .unwrap();
        screen.wait_for(IPHONE).unwrap();

        let view = app.view().unwrap();
        let keeps_others_out = || view.devices.try_lock().is_err();
        let approve = || persistence::approve_device("android", "Android", "Chrome");
        let revoke = || persistence::revoke_device("iphone");
        for (change, before, after) in [
            (
                &approve as &dyn Fn() -> _,
                &["iphone"][..],
                &["iphone", "android"][..],
            ),
            (&revoke, &["iphone", "android"], &["android"]),
        ] {
            let read = || {
                assert!(keeps_others_out(), "another can read while it's read");
                persistence::list_approved_devices()
            };
            let send = |list: Value| {
                // The latest that a change can come: this list no longer has it
                change().unwrap();
                assert!(keeps_others_out(), "another can send before it's sent");
                let list: Vec<DeviceEntry> = serde_json::from_value(list).unwrap();
                assert!(list.iter().map(|device| &device.identity).eq(before));
            };
            read_and_send(view, read, send);
            assert!(!keeps_others_out(), "nobody else can send");

            // What announces it is read again, and it's what the window shows
            app.emit(DEVICES_CHANGED, Value::Null).unwrap();
            screen.settle();
            for (identity, name) in [("iphone", IPHONE), ("android", ANDROID)] {
                assert_eq!(screen.screen().shows(name), after.contains(&identity));
            }
        }
    }
}
