//! `@shoma/ui`'s Button (Primary and Secondary Large), IconButton (Medium) and link, for the native window.

use nsh_core::{prelude::*, FontSmoothing};

use super::{
    art::{alpha, dot, glyph, BORDER_STRONG, BRAND, FOCUS_RING, ICON, PRESSED, TEXT},
    dialog::yields_focus,
    view::{MARCELLUS, PLAYFAIR},
};

const PRESSED_OPACITY: f32 = 0.16;

// color.primaryGradient and its pressed one, ending darker than #74a9b9 and #5a8b9a: white on those is 2.6:1 and 3.8:1
const PRIMARY: (u32, u32) = (0x2d515c, 0x467e8e);
const PRIMARY_PRESSED: (u32, u32) = (0x244149, 0x3a6977);

/// Text at its design size: the window as a whole follows the system's text size instead (`Native::fit`)
pub fn design_text(content: impl IntoReactive<SharedString>) -> Text {
    text(content)
        .allow_font_scaling(false)
        // macOS otherwise thickens the strokes, and Playfair's Regular looks bold
        .font_smoothing(FontSmoothing::Antialiased)
}

pub fn pressable<M>(
    label: impl IntoReactive<SharedString>,
    on_press: impl IntoListener<PressEvent, M>,
) -> View {
    button(label, on_press)
        .transition_colors()
        .duration(150.0)
        .active(|style| style.bg(alpha(PRESSED, PRESSED_OPACITY)))
        .hover(|style| style.bg(alpha(PRESSED, PRESSED_OPACITY / 2.0)))
}

pub fn button<M>(
    label: impl IntoReactive<SharedString>,
    on_press: impl IntoListener<PressEvent, M>,
) -> View {
    yields_focus(view(), element_ref())
        .role(AccessibilityRole::Button)
        .label(label)
        .focusable(true)
        .on_press(on_press)
        .cursor(Cursor::Pointer)
        .items_center()
        .justify_center()
        .focus_visible(|style| {
            style
                .outline(px(2.0))
                .outline_color(rgb(FOCUS_RING))
                .outline_offset(px(2.0))
        })
}

/// Secondary Large: "• LABEL •"
pub fn secondary_button<M>(
    label: impl Fn() -> &'static str + Copy + 'static,
    on_press: impl IntoListener<PressEvent, M>,
) -> View {
    large(
        pressable(move || SharedString::from(label()), on_press),
        label,
    )
}

/// Primary Large
pub fn primary_button(
    label: impl Fn() -> &'static str + Copy + 'static,
    on_press: impl Fn() + 'static,
) -> View {
    large(button(move || SharedString::from(label()), on_press), label)
        .bg_linear_to_r()
        .gradient_from(rgb(PRIMARY.0))
        .gradient_to(rgb(PRIMARY.1))
        .active(|style| {
            style
                .gradient_from(rgb(PRIMARY_PRESSED.0))
                .gradient_to(rgb(PRIMARY_PRESSED.1))
        })
        .shadow([BoxShadow {
            offset_y: px(4.0),
            blur: px(4.0),
            color: alpha(0x868686, 0.25).into(),
            ..BoxShadow::default()
        }])
}

fn large(button: View, label: impl Fn() -> &'static str + Copy + 'static) -> View {
    button
        .w(px(211.0))
        .h(px(48.0))
        .flex_row()
        .gap(px(10.0))
        .border_1()
        .border_color(rgb(BORDER_STRONG))
        .child(dot(4.0, TEXT))
        .child(
            design_text(move || label().to_uppercase())
                .font_family(MARCELLUS)
                .text_size(px(16.0))
                .letter_spacing(px(1.28))
                .text_color(rgb(TEXT)),
        )
        .child(dot(4.0, TEXT))
}

/// Tertiary Large, `width` wide. `name` tells it from others that say the same.
pub fn tertiary_button<M>(
    width: f32,
    label: impl Fn() -> &'static str + 'static,
    name: impl Fn() -> String + 'static,
    on_press: impl IntoListener<PressEvent, M>,
) -> View {
    pressable(move || SharedString::from(name()), on_press)
        .w(px(width))
        .h(px(48.0))
        .child(
            design_text(move || label().to_uppercase())
                .font_family(MARCELLUS)
                .text_size(px(16.0))
                .letter_spacing(px(1.28))
                .text_color(rgb(FOCUS_RING)),
        )
}

pub fn icon_button(
    icon: &'static str,
    label: impl Fn() -> &'static str + 'static,
    on_press: impl Fn() + 'static,
) -> View {
    pressable(move || SharedString::from(label()), on_press)
        .size(px(40.0))
        .child(glyph(icon, 24.0, ICON))
}

/// A link whose text is `size` high
pub fn link<M>(
    size: f32,
    label: impl Fn() -> &'static str + Copy + 'static,
    on_press: impl IntoListener<PressEvent, M>,
) -> View {
    pressable(move || SharedString::from(label()), on_press)
        .px(px(6.0))
        .h(px(32.0))
        .child(
            design_text(move || label().to_string())
                .font_family(PLAYFAIR)
                .text_size(px(size))
                .letter_spacing(px(size * 0.06))
                .text_color(rgb(BRAND))
                .underline(),
        )
}
