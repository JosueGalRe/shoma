//! The pairing link as QR modules.

use qrcodegen::{QrCode, QrCodeEcc};

/// Light modules a reader needs around the code
pub const QUIET_ZONE: u8 = 4;

pub struct Qr {
    pub modules: u8,
    /// Column and row of every dark module
    pub dark: Vec<(u8, u8)>,
}

/// `None` when `link` doesn't fit in a QR
pub fn encode(link: &str) -> Option<Qr> {
    let code = QrCode::encode_text(link, QrCodeEcc::Medium).ok()?;
    let modules = u8::try_from(code.size()).ok()?;
    let dark = (0..modules)
        .flat_map(|y| (0..modules).map(move |x| (x, y)))
        .filter(|(x, y)| code.get_module(i32::from(*x), i32::from(*y)))
        .collect();

    Some(Qr { modules, dark })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reader_gets_the_link_back() {
        const LINK: &str = "https://loom.example/?code=726384";
        const UNIT: usize = 4;
        let code = encode(LINK).expect("the link fits");
        let side = usize::from(code.modules + 2 * QUIET_ZONE) * UNIT;
        let dark: std::collections::HashSet<_> = code.dark.into_iter().collect();

        let mut image = rqrr::PreparedImage::prepare_from_greyscale(side, side, |x, y| {
            let module = |at: usize| u8::try_from(at / UNIT).ok()?.checked_sub(QUIET_ZONE);
            match (module(x), module(y)) {
                (Some(x), Some(y)) if dark.contains(&(x, y)) => 0,
                _ => 255,
            }
        });
        let grids = image.detect_grids();

        assert_eq!(grids.len(), 1);
        assert_eq!(grids[0].decode().expect("the code reads").1, LINK);
    }
}
