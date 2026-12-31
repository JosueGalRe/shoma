# Sho’ma landing

## 1. Atmosphere and identity

The Atmospheric Editorial layout frames the two live previews against Loom’s Summoner’s Rift horizon. Keep the gold wordmark, fine diamond ornaments and bracketed download panel.

## 2. Color

Use `@shoma/ui` semantic colors. The page starts at `#090f15`; editorial text uses `#c0d3dc`, lead text `#d4e4e9` and ornaments `#dcc99a`. Conduit follows the native colors in `conduit/src/native/art.rs` and `view.rs`.

## 3. Typography

Use `@shoma/ui/fonts.css`: Marcellus for display (40–72px hero), controls and labels; Playfair for reading (15–20px, 1.6–1.65 line height). Keep Conduit’s 34px wordmark, 23px titles and 47px digits in design coordinates.

## 4. Spacing and layout

The document scrolls. Limit sections to 1180px and narrow content to 900px, with 16–48px gutters. Allow 88px above anchor targets for navigation. Use a [ratio frame](https://github.com/changeroa/StyleGallery/blob/main/patterns/media-fit/frame.md) for Conduit: scale all 608 × 400 coordinates together. The window itself never reflows.

Keep the 70px header fixed. The hero phone is 288px wide beside Conduit, with a 28px gap. At 860px and below, place it 28px below Conduit. Both the stacked hero and walkthrough phones cap at 320px. Scale the entire 412 × 877 Loom viewport inside the bezel, omitting the 40px OS status bar. Only the champion grid scrolls inside the phone. At 760px and below, center download metadata, keep at least 20px inside the brackets and fill the column with 48px-high actions. Use 13–15px action labels with tighter tracking on phones.

## 5. Components

`BracketFrame` has mana and subtle borders. `BrandIcon` carries Sho’ma, platform and source marks. `GoldOrnament` runs horizontally around a label or vertically between columns. `QrCodeSvg` preserves a clear margin. Loom uses `@shoma/ui` buttons, icons, avatars, switch, search field and champion tiles. The shared `PreviewTopBar` opens party chat. Ready Check dims and disables only its own lobby.

`LanguageSwitcher` groups two fixed-width Marcellus buttons in the header. Use the navigation’s gold text and tint for the pressed language, a mana wash on hover and a visible keyboard focus ring. Keep the targets 36px square, 44px at 760px and below. Reserve the same space for Download in both languages so the switch stays under the pointer.

## 6. Motion and interaction

Keep controls stationary through hover, focus and press. Use 150–200ms feedback with reduced motion respected. Copy feedback replaces the label in place for two seconds. Selecting a champion updates its pressed state and enables locking.

Vertical chapter tabs share one phone panel. Move the gold diamond and mana wash with the selection, including when the phone changes scenes. FAQ rows disclose one answer at a time with a rotating chevron. Disable transitions for reduced motion.

Crossfade section jumps over 200ms ease-out with the header fixed. Keep manual scrolling native. Mark the current link with `aria-current="location"`, gold text and a centered 6px gold square rotated 45° with a soft glow. Download uses gold text, rim and tint instead. Glide the navigation and chapter diamonds over 240ms with `cubic-bezier(0.22, 1, 0.36, 1)`. Scope preview fades to the changing phone viewport, hero hint or Conduit panels. Skip View Transitions for reduced motion.

## 7. Depth and surface

Layer navy scrims over map art. Reproduce Conduit’s three radial lights, 16px corners, 1px translucent rim and shadowed 160px QR card. The phone has a 28px dark bezel and 20px screen corners.

Fade the static horizon into the page at 88% and light the top with a 24% mana glow. Keep the header translucent with a 12px backdrop blur.

## 8. Accessibility and constraints

Keyboard focus stays visible. Expose the copy result and selected champion and hide decorative marks. Settings and Devices open details inside Conduit. Close is disabled until a panel opens; Close and Escape restore focus to its opener. Both QR codes open Loom; the sample code grants no access. Check at 360, 375, 390, 768, 1280 and 1440px for overflow and action containment.
