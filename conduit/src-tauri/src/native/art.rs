//! The native window's drawings. Colors are the ones of `packages/ui/src/tokens`, plus the art's own.

use std::f32::consts::TAU;

use nsh_core::{
    canvas::{svg_path, CanvasGradient, FillRule},
    prelude::*,
};

use super::qr;

pub const WIDTH: f32 = 608.0;
pub const HEIGHT: f32 = 400.0;
pub const FOOTER_TOP: f32 = 340.0;
pub const QR_BOX: f32 = 160.0;
pub const WINDOW_RADIUS: f32 = 16.0;

pub const TEXT: u32 = 0xffffff; // color.text
pub const MUTED: u32 = 0xc0d3dc;
pub const ICON: u32 = 0xe7e8e9; // color.icon
pub const BRAND: u32 = 0xc9be97; // color.brand
pub const BORDER_STRONG: u32 = 0xc9dee4; // color.borderStrong
pub const FOCUS_RING: u32 = 0x8ab7c4; // color.focusRing
pub const PRESSED: u32 = 0x74a9b9; // color.pressed
pub const DANGER: u32 = 0xc98b8b; // color.danger
pub const GOLD: u32 = 0xdcc99a;
pub const MINT: u32 = 0x8ad7b4;
pub const GREY: u32 = 0xb4b6b9;
const LOADER: u32 = 0x4a8798; // color.loader
const FOOTER_RULE: u32 = 0x9dbdcb;

/// `packages/ui/src/icon-paths.ts`, in its 24-point box
pub mod icon {
    pub const ARROW_DOWN: &str =
        "M22 7.887L12 17.888L2 7.887L3.775 6.113L12 14.337L20.225 6.112L22 7.887Z";
    pub const CLOSE: &str = "M6.4 19L5 17.6L10.6 12L5 6.4L6.4 5L12 10.6L17.6 5L19 6.4L13.4 12L19 17.6L17.6 19L12 13.4L6.4 19Z";
    pub const ERROR: &str = "M12.713 16.713C12.905 16.521 13 16.283 13 16C13 15.717 12.905 15.479 12.713 15.288C12.521 15.096 12.284 15 12 15C11.717 15 11.48 15.096 11.288 15.288C11.096 15.479 11 15.717 11 16C11 16.283 11.096 16.521 11.288 16.713C11.48 16.904 11.717 17 12 17C12.284 17 12.521 16.904 12.713 16.713ZM11 13H13V7H11V13ZM12 22C10.617 22 9.317 21.737 8.1 21.213C6.884 20.688 5.825 19.975 4.925 19.075C4.025 18.175 3.313 17.117 2.788 15.9C2.263 14.683 2 13.383 2 12C2 10.617 2.263 9.317 2.788 8.1C3.313 6.883 4.025 5.825 4.925 4.925C5.825 4.025 6.884 3.313 8.1 2.788C9.317 2.262 10.617 2 12 2C13.384 2 14.684 2.262 15.9 2.788C17.117 3.313 18.175 4.025 19.075 4.925C19.975 5.825 20.688 6.883 21.213 8.1C21.738 9.317 22 10.617 22 12C22 13.383 21.738 14.683 21.213 15.9C20.688 17.117 19.975 18.175 19.075 19.075C18.175 19.975 17.117 20.688 15.9 21.213C14.684 21.737 13.384 22 12 22ZM12 20C14.234 20 16.125 19.225 17.675 17.675C19.225 16.125 20 14.233 20 12C20 9.767 19.225 7.875 17.675 6.325C16.125 4.775 14.234 4 12 4C9.767 4 7.875 4.775 6.325 6.325C4.775 7.875 4 9.767 4 12C4 14.233 4.775 16.125 6.325 17.675C7.875 19.225 9.767 20 12 20Z";
    pub const INFO: &str = "M11 17H13V11H11V17ZM12.713 8.712C12.905 8.521 13 8.283 13 8C13 7.717 12.905 7.479 12.713 7.288C12.521 7.096 12.284 7 12 7C11.717 7 11.48 7.096 11.288 7.288C11.096 7.479 11 7.717 11 8C11 8.283 11.096 8.521 11.288 8.712C11.48 8.904 11.717 9 12 9C12.284 9 12.521 8.904 12.713 8.712ZM12 22C10.617 22 9.317 21.737 8.1 21.213C6.884 20.688 5.825 19.975 4.925 19.075C4.025 18.175 3.313 17.117 2.788 15.9C2.263 14.683 2 13.383 2 12C2 10.617 2.263 9.317 2.788 8.1C3.313 6.883 4.025 5.825 4.925 4.925C5.825 4.025 6.884 3.313 8.1 2.788C9.317 2.262 10.617 2 12 2C13.384 2 14.684 2.262 15.9 2.788C17.117 3.313 18.175 4.025 19.075 4.925C19.975 5.825 20.688 6.883 21.213 8.1C21.738 9.317 22 10.617 22 12C22 13.383 21.738 14.683 21.213 15.9C20.688 17.117 19.975 18.175 19.075 19.075C18.175 19.975 17.117 20.688 15.9 21.213C14.684 21.737 13.384 22 12 22ZM12 20C14.234 20 16.125 19.225 17.675 17.675C19.225 16.125 20 14.233 20 12C20 9.767 19.225 7.875 17.675 6.325C16.125 4.775 14.234 4 12 4C9.767 4 7.875 4.775 6.325 6.325C4.775 7.875 4 9.767 4 12C4 14.233 4.775 16.125 6.325 17.675C7.875 19.225 9.767 20 12 20Z";
    pub const PERSON: &str = "M9.175 10.825C8.392 10.042 8 9.1 8 8C8 6.9 8.392 5.958 9.175 5.175C9.959 4.392 10.9 4 12 4C13.1 4 14.042 4.392 14.825 5.175C15.609 5.958 16 6.9 16 8C16 9.1 15.609 10.042 14.825 10.825C14.042 11.608 13.1 12 12 12C10.9 12 9.959 11.608 9.175 10.825ZM4 20V17.2C4 16.633 4.146 16.112 4.438 15.638C4.73 15.162 5.117 14.8 5.6 14.55C6.634 14.033 7.684 13.646 8.75 13.388C9.817 13.129 10.9 13 12 13C13.1 13 14.184 13.129 15.25 13.388C16.317 13.646 17.367 14.033 18.4 14.55C18.884 14.8 19.271 15.162 19.563 15.638C19.855 16.112 20 16.633 20 17.2V20H4ZM6 18H18V17.2C18 17.017 17.955 16.85 17.863 16.7C17.771 16.55 17.65 16.433 17.5 16.35C16.6 15.9 15.692 15.563 14.775 15.338C13.859 15.112 12.934 15 12 15C11.067 15 10.142 15.112 9.225 15.338C8.309 15.563 7.4 15.9 6.5 16.35C6.35 16.433 6.23 16.55 6.138 16.7C6.046 16.85 6 17.017 6 17.2V18ZM13.413 9.412C13.805 9.021 14 8.55 14 8C14 7.45 13.805 6.979 13.413 6.588C13.021 6.196 12.55 6 12 6C11.45 6 10.98 6.196 10.588 6.588C10.196 6.979 10 7.45 10 8C10 8.55 10.196 9.021 10.588 9.412C10.98 9.804 11.45 10 12 10C12.55 10 13.021 9.804 13.413 9.412Z";
    pub const SETTINGS: &str = "M9.137 22L8.737 18.8C8.521 18.717 8.317 18.617 8.125 18.5C7.933 18.383 7.746 18.258 7.562 18.125L4.587 19.375L1.837 14.625L4.412 12.675C4.396 12.558 4.387 12.446 4.387 12.338L4.387 11.663C4.387 11.554 4.396 11.442 4.412 11.325L1.837 9.375L4.587 4.625L7.562 5.875C7.746 5.742 7.937 5.617 8.137 5.5C8.337 5.383 8.537 5.283 8.737 5.2L9.137 2L14.637 2L15.037 5.2C15.254 5.283 15.458 5.383 15.65 5.5C15.842 5.617 16.029 5.742 16.212 5.875L19.187 4.625L21.937 9.375L19.362 11.325C19.379 11.442 19.387 11.554 19.387 11.663L19.387 12.338C19.387 12.446 19.371 12.558 19.337 12.675L21.912 14.625L19.162 19.375L16.212 18.125C16.029 18.258 15.837 18.383 15.637 18.5C15.437 18.617 15.237 18.717 15.037 18.8L14.637 22L9.137 22ZM10.887 20L12.862 20L13.212 17.35C13.729 17.217 14.208 17.021 14.65 16.762C15.092 16.504 15.496 16.192 15.862 15.825L18.337 16.85L19.312 15.15L17.162 13.525C17.246 13.292 17.304 13.046 17.337 12.788C17.371 12.529 17.387 12.267 17.387 12C17.387 11.733 17.371 11.471 17.337 11.213C17.304 10.954 17.246 10.708 17.162 10.475L19.312 8.85L18.337 7.15L15.862 8.2C15.496 7.817 15.092 7.496 14.65 7.238C14.208 6.979 13.729 6.783 13.212 6.65L12.887 4L10.912 4L10.562 6.65C10.046 6.783 9.567 6.979 9.125 7.238C8.683 7.496 8.279 7.808 7.912 8.175L5.437 7.15L4.462 8.85L6.612 10.45C6.529 10.7 6.471 10.95 6.437 11.2C6.404 11.45 6.387 11.717 6.387 12C6.387 12.267 6.404 12.525 6.437 12.775C6.471 13.025 6.529 13.275 6.612 13.525L4.462 15.15L5.437 16.85L7.912 15.8C8.279 16.183 8.683 16.504 9.125 16.762C9.567 17.021 10.046 17.217 10.562 17.35L10.887 20ZM11.937 15.5C12.904 15.5 13.729 15.158 14.412 14.475C15.096 13.792 15.437 12.967 15.437 12C15.437 11.033 15.096 10.208 14.412 9.525C13.729 8.842 12.904 8.5 11.937 8.5C10.954 8.5 10.125 8.842 9.45 9.525C8.775 10.208 8.437 11.033 8.437 12C8.437 12.967 8.775 13.792 9.45 14.475C10.125 15.158 10.954 15.5 11.937 15.5Z";
    pub const WARNING: &str = "M1 21.5L12 2.5L23 21.5H1ZM4.45 19.5H19.55L12 6.5L4.45 19.5ZM12.713 18.213C12.905 18.021 13 17.783 13 17.5C13 17.217 12.905 16.979 12.713 16.788C12.521 16.596 12.284 16.5 12 16.5C11.717 16.5 11.48 16.596 11.288 16.788C11.096 16.979 11 17.217 11 17.5C11 17.783 11.096 18.021 11.288 18.213C11.48 18.404 11.717 18.5 12 18.5C12.284 18.5 12.521 18.404 12.713 18.213ZM11 15.5H13V10.5H11V15.5Z";
}

pub fn alpha(hex: u32, opacity: f32) -> Hsla {
    Hsla::from(rgb(hex)).opacity(opacity)
}

fn area(x: f32, y: f32, w: f32, h: f32) -> Bounds<Points> {
    bounds(point(px(x), px(y)), size(px(w), px(h)))
}

fn gradient(line: CanvasGradient, stops: &[(f32, Hsla)]) -> CanvasGradient {
    stops.iter().fold(line, |line, (at, color)| {
        line.add_color_stop(percentage(*at), *color)
    })
}

fn light(painter: Painter, center: (f32, f32), radii: (f32, f32), color: (u32, f32)) -> Painter {
    let origin = point(px(0.0), px(0.0));
    let (hex, opacity) = color;
    let glow = gradient(
        CanvasGradient::radial(origin, px(0.0), origin, px(100.0)),
        &[
            (0.0, alpha(hex, opacity)),
            (0.32, alpha(hex, opacity * 0.7)),
            (0.67, alpha(hex, opacity * 0.25)),
            (1.0, alpha(hex, 0.0)),
        ],
    );

    painter
        .save()
        .translate(center.0, center.1)
        .scale(radii.0 / 100.0, radii.1 / 100.0)
        .fill_style(glow)
        .begin_path()
        .arc(0.0, 0.0, 100.0, 0.0, TAU)
        .fill()
        .restore()
}

fn stripe(painter: Painter, rect: (f32, f32, f32, f32), stops: &[(f32, Hsla)]) -> Painter {
    let (x, y, w, h) = rect;
    let end = if w >= h {
        point(px(x + w), px(y))
    } else {
        point(px(x), px(y + h))
    };
    let line = gradient(CanvasGradient::linear(point(px(x), px(y)), end), stops);

    painter.fill_style(line).fill_rect(x, y, w, h)
}

fn diamond(painter: Painter, center: (f32, f32), radii: (f32, f32)) -> Painter {
    let ((x, y), (a, b)) = (center, radii);

    painter
        .begin_path()
        .move_to(x - a, y)
        .line_to(x, y - b)
        .line_to(x + a, y)
        .line_to(x, y + b)
        .close_path()
}

/// The window's background, with the header's and the footer's rules
pub fn backdrop() -> impl IntoElement {
    let base = gradient(
        CanvasGradient::linear(point(px(0.0), px(0.0)), point(px(0.0), px(HEIGHT))),
        &[
            (0.0, rgb(0x132430).into()),
            (1.0 / 3.0, rgb(0x0b1721).into()),
            (2.0 / 3.0, rgb(0x09131d).into()),
            (1.0, rgb(0x060f17).into()),
        ],
    );
    let mut painter = Painter::new()
        .fill_style(base)
        .fill_rect(0.0, 0.0, WIDTH, HEIGHT);
    painter = light(painter, (145.0, 3.0), (410.0, 190.0), (0x528098, 0.09));
    painter = light(painter, (166.0, 231.0), (226.0, 196.0), (0x31607d, 0.105));
    painter = light(painter, (450.0, 225.0), (211.0, 203.0), (0x3c7989, 0.115));

    let edge = alpha(0x92b4c3, 0.25);
    painter = stripe(
        painter,
        (25.0, 72.0, 558.0, 1.0),
        &[(0.0, edge), (0.5, alpha(0x92b4c3, 0.12)), (1.0, edge)],
    );
    painter = painter.fill_color(alpha(0x071018, 0.47)).fill_rect(
        0.0,
        FOOTER_TOP,
        WIDTH,
        HEIGHT - FOOTER_TOP,
    );
    let edge = alpha(FOOTER_RULE, 0.09);
    painter = stripe(
        painter,
        (0.0, FOOTER_TOP, WIDTH, 1.0),
        &[(0.0, edge), (0.5, alpha(FOOTER_RULE, 0.24)), (1.0, edge)],
    );

    full(painter)
}

/// The gold line between the code and the QR
pub fn divider() -> impl IntoElement {
    let (faint, strong) = (alpha(GOLD, 0.02), alpha(GOLD, 0.55));
    let mut painter = Painter::new();
    painter = stripe(
        painter,
        (303.5, 100.0, 1.0, 90.0),
        &[(0.0, faint), (1.0, strong)],
    );
    painter = stripe(
        painter,
        (303.5, 216.0, 1.0, 90.0),
        &[(0.0, strong), (1.0, faint)],
    );
    painter = diamond(
        painter.stroke_color(alpha(GOLD, 0.82)).line_width(0.85),
        (304.0, 203.0),
        (5.5, 8.0),
    )
    .stroke();
    painter = diamond(painter.fill_color(rgb(GOLD)), (304.0, 203.0), (2.25, 3.25)).fill();

    full(painter)
}

/// The gold ornament at both sides of a status icon centered on `y`
pub fn motif(y: f32) -> impl IntoElement {
    let mut painter = Painter::new();
    for side in [-1.0_f32, 1.0] {
        painter = painter.save().translate(304.0, y).scale(side, 1.0);
        painter = stripe(
            painter,
            (50.0, -0.5, 100.0, 1.0),
            &[(0.0, alpha(GOLD, 0.5)), (1.0, alpha(GOLD, 0.0))],
        );
        painter = diamond(
            painter.stroke_color(alpha(GOLD, 0.85)).line_width(0.85),
            (45.0, 0.0),
            (3.5, 5.0),
        )
        .stroke()
        .restore();
    }

    full(painter)
}

fn full(painter: Painter) -> impl IntoElement {
    canvas(painter)
        .absolute()
        .left_0()
        .top_0()
        .w(px(WIDTH))
        .h(px(HEIGHT))
        .pointer_events(PointerEvents::None)
        .accessibility_elements_hidden(true)
}

/// A 48-point spinner whose tail fades out
pub fn loader() -> impl IntoElement {
    const STEPS: u8 = 72;
    let sweep = 332.0_f32.to_radians() / f32::from(STEPS);
    let mut painter = Painter::new().line_width(2.0);
    for step in 0..STEPS {
        let start = f32::from(step) * sweep;
        painter = painter
            .stroke_color(alpha(LOADER, f32::from(step) / f32::from(STEPS)))
            .begin_path()
            .arc(24.0, 24.0, 23.0, start, start + sweep)
            .stroke();
    }

    view()
        .size(px(48.0))
        .child(
            canvas(painter)
                .size(px(48.0))
                .when(!reduce_motion(), |ring| {
                    ring.animation(
                        KeyframeAnimation::new(Keyframes::Spin)
                            .duration(1200.0)
                            .easing([0.0, 0.0, 1.0, 1.0]),
                    )
                }),
        )
        .child(dot(4.0, ICON).absolute().left(px(22.0)).top(px(22.0)))
        .accessibility_elements_hidden(true)
}

pub fn dot(size: f32, color: u32) -> View {
    view()
        .size(px(size))
        .rounded_full()
        .bg(rgb(color))
        .flex_shrink_0()
}

pub fn glyph(path: &str, size: f32, color: u32) -> impl IntoElement {
    canvas(
        Painter::new()
            .scale(size / 24.0, size / 24.0)
            .fill_color(rgb(color))
            .fill_path(&svg_path(path), FillRule::NonZero),
    )
    .size(px(size))
    .pointer_events(PointerEvents::None)
    .accessibility_elements_hidden(true)
}

/// `link` as a QR on its paper. Modules are whole points so their edges stay sharp, which leaves a margin wider than the
/// four modules a reader needs.
pub fn qr_code(link: &str) -> Painter {
    let paper = Painter::new()
        .fill_color(rgb(0xf6f8f4))
        .begin_path()
        .round_rect(area(0.0, 0.0, QR_BOX, QR_BOX), px(12.0))
        .fill();
    let Some(code) = qr::encode(link) else {
        return paper;
    };
    let unit = (QR_BOX / f32::from(code.modules + 2 * qr::QUIET_ZONE))
        .floor()
        .max(1.0);
    let origin = ((QR_BOX - unit * f32::from(code.modules)) / 2.0).floor();

    code.dark
        .iter()
        .fold(
            paper.fill_color(rgb(0x0b1b28)).begin_path(),
            |painter, (x, y)| {
                painter.rect(area(
                    origin + f32::from(*x) * unit,
                    origin + f32::from(*y) * unit,
                    unit,
                    unit,
                ))
            },
        )
        .fill()
}
