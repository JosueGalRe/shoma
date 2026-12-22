fn main() {
    // The native window: the `nsh` feature on the platforms it exists for, so `--all-features` builds on Linux too
    println!("cargo:rustc-check-cfg=cfg(native_window)");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if std::env::var_os("CARGO_FEATURE_NSH").is_some() && ["windows", "macos"].contains(&&*os) {
        println!("cargo:rustc-cfg=native_window");
    }

    tauri_build::build()
}
