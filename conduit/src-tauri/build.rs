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
    let var = |name: &str| std::env::var(name).expect("Cargo sets it");
    let version = var("CARGO_PKG_VERSION");
    let numbers = ["MAJOR", "MINOR", "PATCH"].map(|part| var(&format!("CARGO_PKG_VERSION_{part}")));
    let numbers = numbers.join(", ");
    let icon = std::path::absolute(ICON).expect("the icon has a path");
    let icon = icon.display().to_string().replace('\\', r"\\");
    // Of what a resource script escapes, it only has quotes
    let manifest: String = std::fs::read_to_string(MANIFEST)
        .expect("the manifest is there")
        .lines()
        .map(|line| format!("\" {} \"\n", line.trim().replace('"', "\"\"")))
        .collect();

    // What tauri-winres 0.3.7 wrote (MIT, Copyright (c) 2016 Max Resch, 2023 Tauri Apps Contributors), in no language and
    // in Unicode. The icon is `desktop::ICON`, for the window and the tray.
    let script = format!(
        r#"#pragma code_page(65001)
1 VERSIONINFO
FILEVERSION {numbers}, 0
PRODUCTVERSION {numbers}, 0
FILEOS 0x40004
FILETYPE 0x1
FILESUBTYPE 0x0
FILEFLAGSMASK 0x3f
FILEFLAGS 0x0
{{
BLOCK "StringFileInfo"
{{
BLOCK "000004b0"
{{
VALUE "CompanyName", "shoma"
VALUE "FileDescription", "{NAME}"
VALUE "FileVersion", "{version}"
VALUE "ProductName", "{NAME}"
VALUE "ProductVersion", "{version}"
}}
}}
BLOCK "VarFileInfo" {{
VALUE "Translation", 0x0, 0x04b0
}}
}}
32512 ICON "{icon}"
1 24
{{
{manifest}}}

"#
    );
    let path = std::path::Path::new(&var("OUT_DIR")).join("resource.rc");
    std::fs::write(&path, script).expect("the resources of the executable are written");
    embed_resource::compile_for_everything(path, embed_resource::NONE)
        .manifest_required()
        .expect("the resources of the executable compile");
}
