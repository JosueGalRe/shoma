fn main() {
    // The native window: the `nsh` feature on the platforms it exists for, so `--all-features` builds on Linux too
    println!("cargo:rustc-check-cfg=cfg(native_window)");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if std::env::var_os("CARGO_FEATURE_NSH").is_some() && ["windows", "macos"].contains(&&*os) {
        println!("cargo:rustc-cfg=native_window");
    }

    // Whoever has the key builds what the users get
    println!("cargo:rerun-if-env-changed=TAURI_SIGNING_PRIVATE_KEY");
    let signs = std::env::var("TAURI_SIGNING_PRIVATE_KEY").is_ok_and(|key| !key.is_empty());
    assert!(
        !signs || std::env::var_os("CARGO_FEATURE_NSH_FIXTURES").is_none(),
        "`nsh-fixtures` is only for QA, never for a signed build"
    );

    tauri_build::build()
}
