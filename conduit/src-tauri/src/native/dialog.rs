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
    if let Some(Dialogs(open)) = use_context() {
        let id = untracked(|| top(open)) + 1;
        open.update(|open| open.push(id));
        cleanup(move || open.update(|open| open.retain(|other| *other != id)));
        provide_context(Within(id));
    }

    modal()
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

#[derive(Clone, Copy)]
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
    frame: Frame,
    icon: impl IntoElement,
    heading: impl Fn() -> &'static str + 'static,
) -> View {
    let Frame { x, y, w, h } = frame;

    view()
        .absolute()
        .inset_0()
        .pointer_events(PointerEvents::BoxNone)
        .child(
            view()
                .absolute()
                .left(px(x))
                .top(px(y))
                .w(px(w))
                .h(px(h))
                .bg_linear_to_b()
                .gradient_from(rgb(art::FOCUS_RING))
                .gradient_to(rgb(0x36c8f3))
                .child(
                    view()
                        .absolute()
                        .left(px(2.0))
                        .top(px(2.0))
                        .w(px(w - 4.0))
                        .h(px(h - 4.0))
                        .bg(rgb(0x0c151e)), // color.background
                ),
        )
        .child(centered(x + 40.0, y + 32.0, (40.0, 40.0)).child(icon))
        .child(
            view()
                .absolute()
                .left(px(x + 70.0))
                .top(px(y + 16.0))
                .h(px(32.0))
                .justify_center()
                .child(
                    title(move || SharedString::from(heading()))
                        .role(AccessibilityRole::Header)
                        .letter_spacing(px(1.84)),
                ),
        )
        .child(rule(x + 2.0, y + 62.0, w - 4.0, 0.42))
}

pub fn rule(x: f32, y: f32, width: f32, opacity: f32) -> impl IntoElement {
    view()
        .absolute()
        .left(px(x))
        .top(px(y))
        .w(px(width))
        .h(px(1.0))
        .bg(art::alpha(art::TEXT, opacity))
}

pub fn detail(
    y: f32,
    label: impl Fn() -> &'static str + 'static,
    color: impl Fn() -> u32 + 'static,
) -> impl IntoElement {
    centered(304.0, y, (454.0, 23.0)).child(
        design_text(move || label().to_string())
            .font_family(PLAYFAIR)
            .text_size(px(16.0))
            .line_height(px(23.0))
            .letter_spacing(px(0.96))
            .text_center()
            .text_color(move || rgb(color())),
    )
}

/// Who a question is about
pub fn subject(label: impl Fn() -> String + 'static) -> impl IntoElement {
    centered(304.0, 158.0, (454.0, 56.0))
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
    let visible: String = name
        .chars()
        .take(chars.saturating_mul(20))
        .filter(|c| {
            !matches!(c, '\u{61c}' | '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}'
                | '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let line = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= chars {
        return line;
    }
    let start: String = line.chars().take(chars - 1).collect();

    format!("{}…", start.trim_end())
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
}
