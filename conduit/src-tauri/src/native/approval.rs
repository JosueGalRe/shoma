//! The dialog that asks the user whether a phone may connect.

use std::time::Duration;

use nsh_core::{element::modal, prelude::*, LiveRegion, ModalAnimation};
use serde::Deserialize;
use serde_json::json;

use super::{
    art::{self, icon},
    controls::{design_text, primary_button, secondary_button},
    copy::Language,
    host,
    view::{centered, grip, title, PLAYFAIR},
};

/// A click meant for what was there before the dialog answers nothing
const ARMS_AFTER: Duration = Duration::from_millis(500);
/// Keeps both the browser and the device in the two lines they share
const NAME_CHARS: usize = 32;

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequest {
    approval_id: String,
    device: String,
    browser: String,
}

/// Follows the requests that wait for an answer, oldest first
pub fn requests() -> Signal<Vec<ApprovalRequest>> {
    let requests = signal(Vec::<ApprovalRequest>::new());
    on_host_event(
        host::APPROVAL_REQUESTED,
        move |data| match serde_json::from_value(data.clone()) {
            Ok(request) => requests.update(|requests| requests.push(request)),
            Err(error) => tracing::error!(%error, "unexpected approval request"),
        },
    );
    on_host_event(host::APPROVAL_EXPIRED, move |data| {
        let id = data.as_str().unwrap_or_default();
        requests.update(|requests| requests.retain(|request| request.approval_id != id));
    });

    requests
}

pub fn dialog(
    requests: Signal<Vec<ApprovalRequest>>,
    code_visible: Signal<bool>,
    language: Memo<Language>,
) -> impl IntoElement {
    let current = computed(move || requests.with(|requests| requests.first().cloned()));

    when(
        move || current.with(Option::is_some),
        move || {
            modal()
                // A window that comes up for the request has it from its first frame, not an empty one it fades over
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
                .role(AccessibilityRole::AlertDialog)
                .label(move || SharedString::from(language.get().approval_title()))
                .child(
                    view()
                        .absolute()
                        .inset_0()
                        .bg(art::alpha(0x020d18, 0.73)) // color.overlay
                        .when(cfg!(target_os = "macos"), |veil| {
                            veil.rounded(px(art::WINDOW_RADIUS))
                        }),
                )
                .child(grip(art::WIDTH, 53.0))
                // Drawn anew for each request, so none inherits the readiness of the one before
                .child(dynamic(move || {
                    current
                        .get()
                        .map(|request| panel(request, requests, language))
                }))
        },
    )
}

fn panel(
    request: ApprovalRequest,
    requests: Signal<Vec<ApprovalRequest>>,
    language: Memo<Language>,
) -> impl IntoElement {
    let armed = signal(false);
    spawn(async move {
        timer(ARMS_AFTER).await;
        armed.set(true);
    });

    let ApprovalRequest {
        approval_id,
        device,
        browser,
    } = request;
    let key = approval_id.clone();
    let answer = move |approved: bool| {
        let id = approval_id.clone();
        move || {
            let waiting = requests.with_untracked(|requests| {
                requests
                    .first()
                    .is_some_and(|request| request.approval_id == id)
            });
            if !waiting || !armed.get_untracked() {
                return;
            }
            requests.update(|requests| requests.retain(|request| request.approval_id != id));
            host_post(
                host::APPROVAL_ANSWER,
                json!({ "approvalId": id, "approved": approved }),
            );
        }
    };
    let (browser, device) = (plain(&browser), plain(&device));

    view()
        // Or the next request would reuse these buttons, with the keyboard's focus still on one
        .key(key)
        .absolute()
        .inset_0()
        .pointer_events(PointerEvents::BoxNone)
        .child(
            view()
                .absolute()
                .left(px(48.0))
                .top(px(53.0))
                .w(px(512.0))
                .h(px(294.0))
                .bg_linear_to_b()
                .gradient_from(rgb(art::FOCUS_RING))
                .gradient_to(rgb(0x36c8f3))
                .child(
                    view()
                        .absolute()
                        .left(px(2.0))
                        .top(px(2.0))
                        .w(px(508.0))
                        .h(px(290.0))
                        .bg(rgb(0x0c151e)), // color.background
                ),
        )
        .child(centered(88.0, 85.0, (40.0, 40.0)).child(art::glyph(
            icon::PERSON,
            24.0,
            art::FOCUS_RING,
        )))
        .child(
            view()
                .absolute()
                .left(px(118.0))
                .top(px(69.0))
                .h(px(32.0))
                .justify_center()
                .child(
                    title(move || SharedString::from(language.get().approval_title()))
                        .role(AccessibilityRole::Header)
                        .letter_spacing(px(1.84)),
                ),
        )
        .child(rule(115.0))
        .child(
            centered(304.0, 158.0, (454.0, 56.0))
                .accessibility_live_region(|| LiveRegion::Assertive)
                .child(
                    title(move || {
                        SharedString::from(language.get().approval_from(&browser, &device))
                    })
                    .font_weight(FontWeight::MEDIUM)
                    .letter_spacing(px(1.38))
                    .line_height(px(28.0))
                    .number_of_lines(2),
                ),
        )
        .child(detail(202.0, move || language.get().approval_grants()))
        .child(detail(225.0, move || language.get().approval_warning()))
        .child(rule(265.0))
        .child(
            secondary_button(move || language.get().reject(), answer(false))
                .absolute()
                .left(px(84.5))
                .top(px(281.5)),
        )
        .child(
            primary_button(move || language.get().authorize(), answer(true))
                .absolute()
                .left(px(311.5))
                .top(px(281.5)),
        )
}

fn rule(y: f32) -> impl IntoElement {
    view()
        .absolute()
        .left(px(50.0))
        .top(px(y))
        .w(px(508.0))
        .h(px(1.0))
        .bg(art::alpha(art::TEXT, 0.42))
}

fn detail(y: f32, label: impl Fn() -> &'static str + 'static) -> impl IntoElement {
    centered(304.0, y, (454.0, 23.0)).child(
        design_text(move || label().to_string())
            .font_family(PLAYFAIR)
            .text_size(px(16.0))
            .line_height(px(23.0))
            .letter_spacing(px(0.96))
            .text_center()
            .text_color(rgb(art::MUTED)),
    )
}

/// A name the phone gives, as one short line: nothing in it breaks, hides or reorders the text around it
fn plain(name: &str) -> String {
    let visible: String = name
        .chars()
        .take(20 * NAME_CHARS)
        .filter(|c| {
            !matches!(c, '\u{61c}' | '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}'
                | '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let line = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= NAME_CHARS {
        return line;
    }
    let start: String = line.chars().take(NAME_CHARS - 1).collect();

    format!("{}…", start.trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_stays_one_short_line_of_text() {
        assert_eq!(plain("Safari"), "Safari");
        assert_eq!(plain(" Safari\n\n\tAllowed\u{0} "), "Safari Allowed");
        assert_eq!(plain("\u{202e}irafaS\u{2066}\u{200b}"), "irafaS");
        assert_eq!(plain("\n\u{200b} "), "");
        assert_eq!(plain("Teléfono de María 📱"), "Teléfono de María 📱");

        let long = plain(&"ñ".repeat(10_000));
        assert_eq!(long.chars().count(), NAME_CHARS);
        assert!(long.ends_with('…'));
    }
}
