fn main() {
    // The app and its window: only on the platforms they exist for
    println!("cargo:rustc-check-cfg=cfg(native_window)");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let native_window = ["windows", "macos"].contains(&&*os);
    if native_window {
        println!("cargo:rustc-cfg=native_window");
    }

    // What the workflow that packages Conduit sets as it compiles, without the key, which comes later
    println!("cargo:rerun-if-env-changed=CONDUIT_NATIVE_PACKAGE");
    let packages =
        std::env::var_os("CONDUIT_NATIVE_PACKAGE").is_some_and(|value| !value.is_empty());
    assert!(
        !packages || native_window,
        "a package is only for macOS or Windows"
    );

    // Whoever has the key builds what the users get
    println!("cargo:rerun-if-env-changed=TAURI_SIGNING_PRIVATE_KEY");
    let signs = std::env::var("TAURI_SIGNING_PRIVATE_KEY").is_ok_and(|key| !key.is_empty());
    assert!(
        !(signs || packages) || std::env::var_os("CARGO_FEATURE_NSH_FIXTURES").is_none(),
        "`nsh-fixtures` is only for QA, never for a signed build or a package"
    );

    println!("cargo:rerun-if-changed=build.rs");
    if os == "windows" {
        describe_to_windows();
        // No Windows has to have the Visual C++ runtime
        static_vcruntime::metabuild();
    }
}

/// The icon, the versions and the manifest of the executable, which takes the version from `Cargo.toml`. The tests have
/// them too: what they link needs the manifest's Common Controls to start.
fn describe_to_windows() {
    const ICON: &str = "icons/icon.ico";
    const MANIFEST: &str = "windows-app-manifest.xml";
    const NAME: &str = "Shoma Conduit";

    println!("cargo:rerun-if-changed={ICON}");
    println!("cargo:rerun-if-changed={MANIFEST}");
    let manifest = std::fs::read_to_string(MANIFEST).expect("the manifest is there");
    let mut resource = tauri_winres::WindowsResource::new();
    resource
        // `desktop::ICON`, for the window and the tray
        .set_icon_with_id(ICON, "32512")
        .set_manifest(&manifest)
        .set("ProductName", NAME)
        .set("FileDescription", NAME)
        .set("CompanyName", "shoma");
    resource
        .compile_for_everything()
        .expect("the resources of the executable compile");
}
