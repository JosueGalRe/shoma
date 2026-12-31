//! The updates: what's new, its download and its installation, or that it failed. All of it as the app tells.

use nsh_core::{
    element::{animate_layout, reduce_motion},
    prelude::*,
    AccessibilityValue, LayoutAnimation, LayoutCurve, LayoutTransition, LiveRegion,
};
use serde::Deserialize;

use super::{
    art::{self, icon},
    controls::{design_text, primary_button, secondary_button},
    copy::Language,
    devices::local,
    dialog::{
        armed, detail, panel, plain, plain_lines, rule, shell, subject, veil, Frame, QUESTION,
    },
    host,
    settings::VERSION_CHARS,
    view::{centered, fading_in, grip, PLAYFAIR},
};
use crate::updates::{Release, Stage, Status};

/// With notes, which need more room than the question alone
const NOTES: Frame = Frame {
    x: 48.0,
    y: 20.0,
    w: 512.0,
    h: 360.0,
};
const PROGRESS: Frame = Frame {
    x: 48.0,
    y: 83.0,
    w: 512.0,
    h: 234.0,
};
/// Where the bar and the notes go in their panels
const LEFT: f32 = 84.0;
const WIDTH: f32 = 440.0;
const NOTES_CHARS: usize = 4000;
/// Between the notes and the ring that shows they have the keyboard
const NOTES_ROOM: f32 = 8.0;

/// What takes its own elements. The rest only changes in them.
#[derive(Clone, PartialEq)]
enum Body {
    Offer(Release),
    Progress,
    Failed(Release),
}

impl From<&Status> for Body {
    fn from(status: &Status) -> Self {
        let release = || Release {
            notes: status
                .release
                .notes
                .as_deref()
                .map(|notes| plain_lines(notes, NOTES_CHARS))
                .filter(|notes| !notes.is_empty()),
            ..status.release.clone()
        };
        match status.stage {
            Stage::Offered => Self::Offer(release()),
            Stage::Downloading { .. } | Stage::Installing => Self::Progress,
            Stage::Failed { .. } => Self::Failed(release()),
        }
    }
}

impl Body {
    fn frame(&self) -> Frame {
        match self {
            Self::Offer(release) if release.notes.is_some() => NOTES,
            Self::Offer(_) | Self::Failed(_) => QUESTION,
            Self::Progress => PROGRESS,
        }
    }
}

/// Follows how the update goes
pub fn update() -> Signal<Option<Status>> {
    let update = signal(None::<Status>);
    on_host_event(
        host::UPDATE,
        move |data| match Option::<Status>::deserialize(data) {
            Ok(next) => {
                let frame =
                    |status: Option<&Status>| status.map(|status| Body::from(status).frame());
                if update.with_untracked(|now| frame(now.as_ref())) != frame(next.as_ref()) {
                    animate_layout(LayoutAnimation {
                        update: Some(LayoutTransition::new(LayoutCurve::EaseInEaseOut, 200.0)),
                        ..LayoutAnimation::default()
                    });
                }
                update.set(next);
            }
            Err(error) => tracing::error!(%error, "unexpected update for the native window"),
        },
    );

    update
}

/// It gives way to a request, and comes back after it as new, so no click meant for the request answers it: `shows` is
/// false meanwhile.
pub fn dialog(
    update: Signal<Option<Status>>,
    shows: Memo<bool>,
    installed: Signal<String>,
    code_visible: Signal<bool>,
    language: Memo<Language>,
) -> impl IntoElement {
    // The last one stays while the dialog fades
    let body = signal(None::<Body>);
    effect(move || {
        if let Some(next) = update.with(|status| status.as_ref().map(Body::from)) {
            if body.with_untracked(|body| body.as_ref() != Some(&next)) {
                body.set(Some(next));
            }
        }
    });
    let frame = move || body.with(|body| body.as_ref().map_or(QUESTION, Body::frame));
    let failed = computed(move || body.with(|body| matches!(body, Some(Body::Failed(_)))));
    let installing = computed(move || stage(update) == Some(Stage::Installing));
    let heading = move || {
        let language = language.get();
        body.with(|body| match body {
            Some(Body::Failed(_)) => language.update_failed_title(),
            Some(Body::Progress) if installing.get() => language.installing_title(),
            Some(Body::Progress) => language.downloading_title(),
            Some(Body::Offer(_)) | None => language.update_title(),
        })
    };

    when(
        move || shows.get(),
        move || {
            shell(code_visible)
                .label(move || SharedString::from(heading()))
                .child(veil())
                .child(
                    panel(
                        frame,
                        dynamic(move || {
                            if failed.get() {
                                art::glyph(icon::ERROR, 24.0, art::DANGER).into_element()
                            } else {
                                art::glyph(icon::INFO, 24.0, art::FOCUS_RING).into_element()
                            }
                        }),
                        heading,
                    )
                    // Up to the highest heading's rule, where no stage has a control
                    .child(grip(art::WIDTH, NOTES.y + 62.0))
                    .child(dynamic(move || {
                        body.get().map(|body| match body {
                            Body::Offer(release) => offer(release, installed, language),
                            Body::Progress => progress(update, language),
                            Body::Failed(release) => failure(release, update, language),
                        })
                    })),
                )
        },
    )
}

fn stage(update: Signal<Option<Status>>) -> Option<Stage> {
    update.with(|status| status.as_ref().map(|status| status.stage))
}

/// What a stage has under the heading, new for each `key`
fn layer(key: String) -> View {
    fading_in(view())
        .key(key)
        .absolute()
        .inset_0()
        .pointer_events(PointerEvents::BoxNone)
}

fn offer(release: Release, installed: Signal<String>, language: Memo<Language>) -> View {
    let Release {
        version,
        date,
        notes,
    } = release;
    let bottom = notes.as_ref().map_or(QUESTION, |_| NOTES);
    let bottom = bottom.y + bottom.h;
    let date = date.and_then(local);
    // Each line's center: the design's, or closer together to make room for the date and the notes
    let (title, day, now, restart) = match (&notes, date) {
        (Some(_), Some(_)) => (103.0, 126.0, 147.0, 283.0),
        (Some(_), None) => (108.0, 0.0, 140.0, 283.0),
        (None, Some(_)) => (143.0, 169.0, 202.0, 227.0),
        (None, None) => (158.0, 0.0, 202.0, 226.0),
    };
    let label = plain(&version, VERSION_CHARS);

    layer(format!("offer {version}"))
        .child(subject(title, move || {
            language.get().update_version(&label)
        }))
        .children(date.map(|date| {
            centered(304.0, day, (454.0, 20.0)).child(
                design_text(move || language.get().released(date))
                    .font_family(PLAYFAIR)
                    .text_size(px(14.0))
                    .letter_spacing(px(0.84))
                    .text_color(rgb(art::MUTED)),
            )
        }))
        .child(detail(
            now,
            move || {
                language
                    .get()
                    .installed(&plain(&installed.get(), VERSION_CHARS))
            },
            || art::MUTED,
        ))
        .children(notes.map(|notes| {
            scroll()
                .test_id("notes")
                .label(move || SharedString::from(language.get().release_notes()))
                // The arrows scroll what has the keyboard
                .focusable(true)
                .focus_visible(|style| style.outline(px(2.0)).outline_color(rgb(art::FOCUS_RING)))
                .absolute()
                .left(px(LEFT - NOTES_ROOM))
                .top(px(165.0))
                .w(px(WIDTH + 2.0 * NOTES_ROOM))
                .h(px(100.0))
                .child(
                    view()
                        .px(px(NOTES_ROOM))
                        .children(notes.lines().enumerate().filter_map(note)),
                )
        }))
        .child(detail(
            restart,
            move || language.get().restart_needed(),
            || art::MUTED,
        ))
        .children(answers(version, bottom, Language::install_now, language))
}

/// A line of the notes, as `scripts/release-conduit.ts` and the older entries of `CHANGELOG.md` write them: a heading, an
/// item or plain text. The gaps come from here, as a release's notes have no empty lines.
fn note((index, line): (usize, &str)) -> Option<View> {
    if line.is_empty() {
        return None;
    }
    if let Some(heading) = line.strip_prefix("### ") {
        let heading = note_text(vec![(heading.into(), true)])
            .role(AccessibilityRole::Header)
            .accessibility_level(2_u32)
            .text_color(rgb(art::BRAND));
        let gap = if index == 0 { 0.0 } else { 6.0 };
        return Some(view().pt(px(gap)).child(heading));
    }
    let Some(item) = line.strip_prefix("- ") else {
        return Some(view().child(note_text(runs(line))));
    };

    Some(
        view()
            .flex_row()
            .child(
                view()
                    .w(px(14.0))
                    .h(px(20.0))
                    .flex_shrink_0()
                    .justify_center()
                    .child(art::dot(4.0, art::BRAND)),
            )
            .child(note_text(runs(item)).flex_1().min_w_0()),
    )
}

fn note_text(runs: Vec<(String, bool)>) -> Text {
    design_text("")
        .font_family(PLAYFAIR)
        .text_size(px(14.0))
        .line_height(px(20.0))
        .letter_spacing(px(0.42))
        .text_color(rgb(art::TEXT))
        .children(runs.into_iter().map(|(run, strong)| {
            if strong {
                text(run).font_weight(FontWeight::MEDIUM)
            } else {
                text(run)
            }
        }))
}

/// Each piece of `line` and whether it stands out: its `**title**`, only at the start, and its `code`. All the rest is
/// text as it comes, links and HTML too.
fn runs(line: &str) -> Vec<(String, bool)> {
    let (title, mut rest) = line
        .strip_prefix("**")
        .and_then(|line| line.split_once("**"))
        .filter(|(title, _)| !title.is_empty())
        .unwrap_or(("", line));
    let mut runs = vec![(title.replace('`', ""), true)];
    while let Some((before, (code, after))) = rest
        .split_once('`')
        .and_then(|(before, rest)| Some((before, rest.split_once('`')?)))
        .filter(|(_, (code, _))| !code.is_empty())
    {
        runs.extend([(before.into(), false), (code.into(), true)]);
        rest = after;
    }
    runs.push((rest.into(), false));
    runs.retain(|(run, _)| !run.is_empty());

    runs
}

fn failure(release: Release, update: Signal<Option<Status>>, language: Memo<Language>) -> View {
    let label = plain(&release.version, VERSION_CHARS);
    // Kept while the dialog fades
    let failure = signal(None);
    effect(move || {
        if let Some(Stage::Failed { failure: why }) = stage(update) {
            failure.set(Some(why));
        }
    });
    let details = move || language.get().update_failure(failure.get());

    layer("failed".into())
        .child(subject(158.0, move || {
            language.get().update_version(&label)
        }))
        .child(
            view()
                .absolute()
                .inset_0()
                .pointer_events(PointerEvents::None)
                .accessibility_live_region(|| LiveRegion::Assertive)
                .child(detail(202.0, move || details().0, || art::DANGER))
                .child(detail(226.0, move || details().1, || art::MUTED)),
        )
        .children(answers(
            release.version,
            QUESTION.y + QUESTION.h,
            Language::retry,
            language,
        ))
}

/// The rule and the two buttons, from the panel's `bottom`. They take one press meant for what is on the screen.
fn answers(
    version: String,
    bottom: f32,
    accept: fn(Language) -> String,
    language: Memo<Language>,
) -> [AnyElement; 3] {
    let armed = armed();
    let answer = move |request: &'static str| {
        let version = version.clone();
        move || {
            if armed.get_untracked() {
                host_post(request, version.clone().into());
            }
        }
    };

    [
        rule(50.0, bottom - 82.0, 508.0, 0.42).into_element(),
        secondary_button(move || language.get().later(), answer(host::DISMISS_UPDATE))
            .absolute()
            .left(px(84.5))
            .top(px(bottom - 65.5))
            .into_element(),
        primary_button(move || accept(language.get()), answer(host::INSTALL_UPDATE))
            .absolute()
            .left(px(311.5))
            .top(px(bottom - 65.5))
            .into_element(),
    ]
}

fn progress(update: Signal<Option<Status>>, language: Memo<Language>) -> View {
    let percent = computed(move || match stage(update) {
        Some(Stage::Downloading { percent }) => percent,
        _ => None,
    });
    let known = computed(move || percent.with(Option::is_some));
    let label = move || {
        update.with(|status| {
            status.as_ref().map(|s| {
                language
                    .get()
                    .update_version(&plain(&s.release.version, VERSION_CHARS))
            })
        })
    };
    let line = || {
        view()
            .absolute()
            .top(px(184.0))
            .h(px(24.0))
            .justify_center()
    };
    let text = |content: Memo<String>| {
        design_text(move || content.get())
            .font_family(PLAYFAIR)
            .text_size(px(16.0))
            .letter_spacing(px(0.96))
            .text_color(rgb(art::TEXT))
    };

    layer("progress".into())
        .child(
            line()
                .left(px(LEFT))
                .child(text(computed(move || label().unwrap_or_default()))),
        )
        .child(
            line()
                .right(px(art::WIDTH - LEFT - WIDTH))
                // The bar tells it too, but not every reader shows a bar's value
                .accessibility_elements_hidden(move || !known.get())
                .child(text(computed(move || {
                    let percent = percent.get();
                    percent.map_or_else(String::new, |percent| language.get().percent(percent))
                }))),
        )
        .child(
            view()
                .role(AccessibilityRole::Progressbar)
                .label(move || {
                    let language = language.get();
                    SharedString::from(match stage(update) {
                        Some(Stage::Installing) => language.installing_title(),
                        _ => language.downloading_title(),
                    })
                })
                .accessibility_value(move || {
                    Some(AccessibilityValue {
                        min: Some(0.0),
                        max: Some(100.0),
                        now: percent.get().map(f32::from),
                        ..AccessibilityValue::default()
                    })
                })
                .absolute()
                .left(px(LEFT))
                .top(px(229.0))
                .w(px(WIDTH))
                .h(px(6.0))
                .rounded(px(3.0))
                .overflow_hidden()
                .bg(rgb(0x3d444b))
                .child(dynamic(move || {
                    if known.get() {
                        fading_in(filling(percent)).key("known")
                    } else {
                        working().key("unknown")
                    }
                })),
        )
        .child(
            view()
                .absolute()
                .inset_0()
                .pointer_events(PointerEvents::None)
                .accessibility_live_region(|| LiveRegion::Polite)
                .child(detail(
                    271.0,
                    move || language.get().restarts_by_itself(),
                    || art::MUTED,
                )),
        )
}

fn fill(width: f32) -> View {
    view()
        .absolute()
        .left_0()
        .top_0()
        .w(px(width))
        .h(px(6.0))
        .rounded(px(3.0))
        .bg_linear_to_r()
        .gradient_from(rgb(0x5090a2))
        .gradient_to(rgb(0x86b5c2))
}

/// It slides in, so its end stays round
fn filling(percent: Memo<Option<u8>>) -> View {
    // What it had before it stopped being known, while it goes
    let last = signal(0_u8);
    effect(move || {
        if let Some(percent) = percent.get() {
            last.set(percent);
        }
    });

    fill(WIDTH)
        .translate_x(move || px((f32::from(last.get()) / 100.0 - 1.0) * WIDTH))
        .transition_transform()
        .duration(200.0)
}

/// A piece that goes along the bar, as nobody knows how much is left
fn working() -> View {
    const PIECE: f32 = 154.0;
    if reduce_motion() {
        return fill(WIDTH).opacity(0.5_f32);
    }

    fill(PIECE).bind_motion(
        &motion().entering(
            MotionSpec::new(KeyframeTiming::new(1400.0).infinite())
                .values(MotionChannel::TranslateX, [-PIECE, WIDTH]),
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shown(line: &str) -> String {
        runs(line).into_iter().map(|(run, _)| run).collect()
    }

    #[test]
    fn only_a_title_at_the_start_and_code_stand_out() {
        let strong = |line| {
            let runs = runs(line).into_iter();
            runs.filter_map(|(run, strong)| strong.then_some(run))
                .collect::<Vec<_>>()
        };
        let line = "**QR codes** — uses `LOOM_WEB_URL` (and `--loom-web-url`)";
        assert_eq!(
            shown(line),
            "QR codes — uses LOOM_WEB_URL (and --loom-web-url)"
        );
        assert_eq!(strong(line), ["QR codes", "LOOM_WEB_URL", "--loom-web-url"]);

        for literal in [
            "fix: match src/**/*.ts and docs/**/*.md",
            "fix: 2 * 3 and a_b_c, ñ 📱 日本語",
            "fix: one ` alone",
            "fix: `` empty",
            "**never closed",
            "**** nothing",
            "<img src=x onerror=alert(1)> <b>text</b> &amp;",
            "[link](https://example.com) and https://example.com",
        ] {
            assert_eq!(shown(literal), literal);
            assert_eq!(strong(literal), [""; 0]);
        }
    }

    /// Nothing is lost but the marks, and none is left
    #[test]
    fn every_release_so_far_reads_clean() {
        let changelog = concat!(env!("CARGO_MANIFEST_DIR"), "/CHANGELOG.md");
        let changelog = std::fs::read_to_string(changelog).unwrap();
        let (_, releases) = changelog.split_once("\n## [").unwrap();
        let lines = releases.lines().filter(|line| !line.starts_with("## ["));
        let mut items = 0;
        for line in lines.skip(1).filter(|line| !line.is_empty()) {
            if let Some(heading) = line.strip_prefix("### ") {
                assert!(heading.chars().all(char::is_alphabetic), "{line}");
                continue;
            }
            let item = line.strip_prefix("- ").expect(line);
            let unmarked = item.replace("**", "").replace('`', "");
            assert_eq!(shown(item), unmarked);
            items += 1;
        }
        assert!(items > 30, "{items}");
    }
}
