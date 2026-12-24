//! The dialog that asks the user whether a phone may connect.

use nsh_core::prelude::*;
use serde::Deserialize;
use serde_json::json;

use super::{
    art::{self, icon},
    controls::{primary_button, secondary_button},
    copy::Language,
    dialog::{armed, detail, panel, plain, rule, shell, subject, veil, QUESTION},
    host,
    view::grip,
};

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
            shell(code_visible)
                .role(AccessibilityRole::AlertDialog)
                .label(move || SharedString::from(language.get().approval_title()))
                .child(veil())
                .child(grip(art::WIDTH, QUESTION.y))
                // Drawn anew for each request, so none inherits the readiness of the one before
                .child(dynamic(move || {
                    current
                        .get()
                        .map(|request| question(request, requests, language))
                }))
        },
    )
}

fn question(
    request: ApprovalRequest,
    requests: Signal<Vec<ApprovalRequest>>,
    language: Memo<Language>,
) -> impl IntoElement {
    let armed = armed();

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
    let (browser, device) = (plain(&browser, NAME_CHARS), plain(&device, NAME_CHARS));

    panel(
        || QUESTION,
        art::glyph(icon::PERSON, 24.0, art::FOCUS_RING),
        move || language.get().approval_title(),
    )
    // Or the next request would reuse these buttons, with the keyboard's focus still on one
    .key(key)
    .child(subject(158.0, move || {
        language.get().approval_from(&browser, &device)
    }))
    .child(detail(
        202.0,
        move || language.get().approval_grants(),
        || art::MUTED,
    ))
    .child(detail(
        225.0,
        move || language.get().approval_warning(),
        || art::MUTED,
    ))
    .child(rule(50.0, 265.0, 508.0, 0.42))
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
