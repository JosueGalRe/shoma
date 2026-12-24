//! What the window's dialogs share: the veil, the panel and how they open.

use std::time::Duration;

use nsh_core::{
    element::{modal, Dialog},
    prelude::*,
    LiveRegion, ModalAnimation,
};

use super::{
    art,
    controls::design_text,
    view::{centered, title, PLAYFAIR},
};

/// A click meant for what was there before answers nothing
const ARMS_AFTER: Duration = Duration::from_millis(500);

/// The open dialogs, the one on top last
#[derive(Clone, Copy)]
pub struct Dialogs(pub Signal<Vec<u32>>);

/// The dialog something is in
#[derive(Clone, Copy)]
struct Within(u32);

/// Zero for the window itself
fn top(open: Signal<Vec<u32>>) -> u32 {
    open.with(|open| open.last().copied().unwrap_or_default())
}

/// Takes `view` out of the accessibility tree while a dialog is open. NSH does it by itself only on Windows: on macOS what
/// a dialog covers takes no press, but AppKit still exposes it.
pub fn unread_under_dialogs(view: View) -> View {
    let Some(Dialogs(open)) = use_context() else {
        return view;
    };

    view.accessibility_elements_hidden(move || top(open) != 0)
}

/// Puts `handle` on a control that lets go of the keyboard's focus while a dialog covers it. macOS leaves it there, or
/// gives it back there as another dialog closes. What had it as the dialog opened gets it back from the system.
pub fn yields_focus(control: View, handle: ElementRef) -> View {
    let Some(Dialogs(open)) = use_context() else {
        return control.element_ref(&handle);
    };
    let within = use_context().map_or(0, |Within(id)| id);
    let covered = computed(move || top(open) != within);
    let focused = signal(false);
    // It came while covered, so the system doesn't know to give it back
    let late = signal(false);
    effect(move || {
        if covered.get() {
            if focused.get() {
                handle.blur();
            }
        } else if late.get_untracked() {
            late.set(false);
            handle.focus();
        }
    });

    control
        .element_ref(&handle)
        .on_focus(move || {
            focused.set(true);
            late.set(covered.get_untracked());
        })
        .on_blur(move || focused.set(false))
}

/// The dialog, over the whole window. Escape only reports `on_cancel`. What goes in it is made after it.
pub fn shell(code_visible: Signal<bool>) -> Dialog {
    let mut dialog = modal();
    if let Some(Dialogs(open)) = use_context() {
        let id = untracked(|| top(open)) + 1;
        open.update(|open| open.push(id));
        cleanup(move || open.update(|open| open.retain(|other| *other != id)));
        provide_context(Within(id));
        // As `unread_under_dialogs`, for the one under another
        dialog = dialog.accessibility_elements_hidden(move || top(open) != id);
    }

    dialog
        // A window that comes up for a request has it from its first frame, not an empty one it fades over
        .animation(move || {
            if cfg!(target_os = "macos") && !code_visible.get() {
                ModalAnimation::None
            } else {
                ModalAnimation::Fade
            }
        })
        // No button starts with the keyboard: a Return or Space already on its way answers nothing
        .auto_focus(false)
        .close_on_escape(false)
}

pub fn veil() -> View {
    view()
        .absolute()
        .inset_0()
        .bg(art::alpha(0x020d18, 0.73)) // color.overlay
        .when(cfg!(target_os = "macos"), |veil| {
            veil.rounded(px(art::WINDOW_RADIUS))
        })
}

/// Whether what just appeared takes an answer yet
pub fn armed() -> Signal<bool> {
    let armed = signal(false);
    spawn(async move {
        timer(ARMS_AFTER).await;
        armed.set(true);
    });

    armed
}

/// False while `covered` and for a moment after: the second click of a double click on what covered it isn't for it
pub fn armed_after(covered: Memo<bool>) -> Signal<bool> {
    let armed = signal(true);
    let turns = signal(0_u32);
    effect(move || {
        let covered = covered.get();
        turns.update(|turns| *turns += 1);
        let turn = turns.get_untracked();
        if covered {
            armed.set(false);
        } else if !armed.get_untracked() {
            spawn(async move {
                timer(ARMS_AFTER).await;
                if turns.get_untracked() == turn {
                    armed.set(true);
                }
            });
        }
    });

    armed
}

#[derive(Clone, Copy, PartialEq)]
pub struct Frame {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// Where the questions with two answers go
pub const QUESTION: Frame = Frame {
    x: 48.0,
    y: 53.0,
    w: 512.0,
    h: 294.0,
};

/// The framed panel with its heading. What goes in it uses the window's coordinates.
pub fn panel(
    frame: impl Fn() -> Frame + Copy + 'static,
    icon: impl IntoElement,
    heading: impl Fn() -> &'static str + 'static,
) -> View {
    let x = move |from: f32| move || px(frame().x + from);
    let y = move |from: f32| move || px(frame().y + from);
    let w = move |less: f32| move || px(frame().w - less);
    let h = move |less: f32| move || px(frame().h - less);

    view()
        .absolute()
        .inset_0()
        .pointer_events(PointerEvents::BoxNone)
        .child(
            view()
                .absolute()
                .left(x(0.0))
                .top(y(0.0))
                .w(w(0.0))
                .h(h(0.0))
                .bg_linear_to_b()
                .gradient_from(rgb(art::FOCUS_RING))
                .gradient_to(rgb(0x36c8f3))
                .child(
                    view()
                        .absolute()
                        .left(px(2.0))
                        .top(px(2.0))
                        .w(w(4.0))
                        .h(h(4.0))
                        .bg(rgb(0x0c151e)), // color.background
                ),
        )
        .child(
            view()
                .absolute()
                .left(x(20.0))
                .top(y(12.0))
                .size(px(40.0))
                .items_center()
                .justify_center()
                .child(icon),
        )
        .child(
            view()
                .absolute()
                .left(x(70.0))
                .top(y(16.0))
                .h(px(32.0))
                .justify_center()
                .child(
                    title(move || SharedString::from(heading()))
                        .role(AccessibilityRole::Header)
                        .letter_spacing(px(1.84)),
                ),
        )
        .child(hairline(0.42).left(x(2.0)).top(y(62.0)).w(w(4.0)))
}

pub fn rule(x: f32, y: f32, width: f32, opacity: f32) -> impl IntoElement {
    hairline(opacity).left(px(x)).top(px(y)).w(px(width))
}

fn hairline(opacity: f32) -> View {
    view()
        .absolute()
        .h(px(1.0))
        .bg(art::alpha(art::TEXT, opacity))
}

pub fn detail<T: Into<String>>(
    y: f32,
    label: impl Fn() -> T + 'static,
    color: impl Fn() -> u32 + 'static,
) -> impl IntoElement {
    centered(304.0, y, (454.0, 23.0)).child(
        design_text(move || label().into())
            .font_family(PLAYFAIR)
            .text_size(px(16.0))
            .line_height(px(23.0))
            .letter_spacing(px(0.96))
            .text_center()
            .text_color(move || rgb(color())),
    )
}

/// Who or what a question is about
pub fn subject(y: f32, label: impl Fn() -> String + 'static) -> impl IntoElement {
    centered(304.0, y, (454.0, 56.0))
        .accessibility_live_region(|| LiveRegion::Assertive)
        .child(
            title(move || SharedString::from(label()))
                .font_weight(FontWeight::MEDIUM)
                .letter_spacing(px(1.38))
                .line_height(px(28.0))
                .number_of_lines(2),
        )
}

/// A name the phone gives, as one line of up to `chars`: nothing in it breaks, hides or reorders the text around it
pub fn plain(name: &str, chars: usize) -> String {
    let line = one_line(name.chars().take(chars.saturating_mul(20)));
    if line.chars().count() <= chars {
        return line;
    }

    cut(&line, chars)
}

fn one_line(text: impl Iterator<Item = char>) -> String {
    let visible: String = text
        .filter(|c| {
            !matches!(c, '\u{61c}' | '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}'
                | '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();

    visible.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The start of `line`, up to `chars` with the ellipsis
fn cut(line: &str, chars: usize) -> String {
    let start: String = line.chars().take(chars - 1).collect();

    format!("{}…", start.trim_end())
}

/// Text that someone else wrote, with its lines, each one as `plain`: at most one empty between two others. It ends with
/// an ellipsis if there's more to read than `chars`.
pub fn plain_lines(text: &str, chars: usize) -> String {
    let mut lines: Vec<String> = Vec::new();
    let mut left = chars;
    for line in text.lines().map(|line| one_line(line.chars())) {
        let count = line.chars().count();
        if count > left {
            if left > 0 {
                lines.push(cut(&line, left));
            } else if let Some(last) = lines.iter_mut().rfind(|line| !line.is_empty()) {
                *last = cut(last, last.chars().count());
            }
            break;
        }
        left -= count;
        if count > 0 || lines.last().is_some_and(|last| !last.is_empty()) {
            lines.push(line);
        }
    }

    lines.join("\n").trim_end().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_stays_one_short_line_of_text() {
        let plain = |name| plain(name, 32);
        assert_eq!(plain("Safari"), "Safari");
        assert_eq!(plain(" Safari\n\n\tAllowed\u{0} "), "Safari Allowed");
        assert_eq!(plain("\u{202e}irafaS\u{2066}\u{200b}"), "irafaS");
        assert_eq!(plain("\n\u{200b} "), "");
        assert_eq!(plain("Teléfono de María 📱"), "Teléfono de María 📱");

        let long = plain(&"ñ".repeat(10_000));
        assert_eq!(long.chars().count(), 32);
        assert!(long.ends_with('…'));
    }

    #[test]
    fn notes_keep_their_lines_and_nothing_else() {
        let notes = |text: &str| plain_lines(text, 40);
        assert_eq!(notes(" \n\n"), "");
        assert_eq!(
            notes("\r\n## Fixes\r\n\r\n \n\n- One\u{202e}\n- \tTwo\u{0}\n\n"),
            "## Fixes\n\n- One\n- Two"
        );

        let long = notes(&"ñ".repeat(3000));
        assert_eq!(long.chars().count(), 40);
        assert!(long.ends_with('…'));
        assert!(notes(&"line\n".repeat(1000)).chars().count() <= 50);
    }

    #[test]
    fn notes_that_dont_fit_always_say_so_and_only_then() {
        for (text, chars, shown) in [
            // Right up to the end of a line
            ("12345\n67890\nmore", 10, "12345\n6789…"),
            ("12345\n67890\n\n \u{200b}\nmore", 10, "12345\n6789…"),
            ("12345\n\nmore", 5, "1234…"),
            ("1234 6\nmore", 6, "1234…"),
            ("ñandú\n📱📱\nmás", 7, "ñandú\n📱…"),
            ("1\nmore", 1, "…"),
            // With nothing to read after it
            ("12345\n67890", 10, "12345\n67890"),
            ("12345\r\n67\r\n\r\n \t\u{0}\n\u{202e}\n", 7, "12345\n67"),
            // In the middle of a line, which is then the last, even if a space there leaves room
            ("12345\n67890", 8, "12345\n67…"),
            ("1234 678\nmore", 6, "1234…"),
            // With its own
            ("1234…\nmore", 5, "1234…"),
            ("1234…\n", 5, "1234…"),
            ("more", 0, ""),
            ("", 0, ""),
        ] {
            assert_eq!(plain_lines(text, chars), shown, "{text:?} in {chars}");
        }
    }
}
