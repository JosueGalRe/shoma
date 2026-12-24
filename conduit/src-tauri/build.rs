fn main() {
    // The native window: the `nsh` feature on the platforms it exists for, so `--all-features` builds on Linux too
    println!("cargo:rustc-check-cfg=cfg(native_window)");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let native_window =
        std::env::var_os("CARGO_FEATURE_NSH").is_some() && ["windows", "macos"].contains(&&*os);
    if native_window {
        println!("cargo:rustc-cfg=native_window");
    }

    // What the workflow that packages the native Conduit sets as it compiles, without the key, which comes later
    println!("cargo:rerun-if-env-changed=CONDUIT_NATIVE_PACKAGE");
    let packages =
        std::env::var_os("CONDUIT_NATIVE_PACKAGE").is_some_and(|value| !value.is_empty());
    assert!(
        !packages || native_window,
        "a native package needs the `nsh` feature, on macOS or Windows"
    );

    // Whoever has the key builds what the users get
    println!("cargo:rerun-if-env-changed=TAURI_SIGNING_PRIVATE_KEY");
    let signs = std::env::var("TAURI_SIGNING_PRIVATE_KEY").is_ok_and(|key| !key.is_empty());
    assert!(
        !(signs || packages) || std::env::var_os("CARGO_FEATURE_NSH_FIXTURES").is_none(),
        "`nsh-fixtures` is only for QA, never for a signed build or a native package"
    );

    tauri_build::build()
}
