//! Whether an update may be installed over what's running.

use tauri::{AppHandle, Runtime};

pub type Result = std::result::Result<(), Box<dyn std::error::Error + Send + Sync>>;

/// Fails unless what the updater would replace is Conduit's own app. On macOS it replaces the whole folder it takes for
/// the app, which for an executable outside a bundle is the one it's in, with everything there. Windows's installer has
/// its own place.
pub fn check<R: Runtime>(app: &AppHandle<R>) -> Result {
    #[cfg(target_os = "macos")]
    return check_bundle(
        &tauri::utils::platform::current_exe()?,
        &app.config().identifier,
    );
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn check_bundle(executable: &std::path::Path, identifier: &str) -> Result {
    let replaced = tauri_plugin_updater::extract_path_from_executable(executable)?;
    let outside = || format!("{} isn't Conduit's app", replaced.display());
    // The updater looks for "Contents/MacOS" anywhere in the path
    if replaced.extension().is_none_or(|kind| kind != "app")
        || executable.parent() != Some(&replaced.join("Contents/MacOS"))
    {
        return Err(outside().into());
    }

    let info = plist::Value::from_file(replaced.join("Contents/Info.plist"))?;
    let is = |key: &str, value: Option<&str>| {
        let found = info.as_dictionary().and_then(|info| info.get(key));
        value.is_some() && found.and_then(plist::Value::as_string) == value
    };
    let name = executable.file_name().and_then(|name| name.to_str());
    if !is("CFBundleIdentifier", Some(identifier)) || !is("CFBundleExecutable", name) {
        return Err(outside().into());
    }

    Ok(())
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use std::{fs, path::Path};

    use super::*;

    const ID: &str = "com.shoma.conduit";

    /// An executable at `path`, in the bundle `app` with the `Info.plist` of `identifier` and `name`
    fn check_in(path: &str, app: Option<(&str, &str, &str)>) -> Result {
        let root = std::env::temp_dir().join(format!("shoma-bundle-{}", uuid::Uuid::new_v4()));
        let executable = root.join(path);
        fs::create_dir_all(executable.parent().unwrap()).unwrap();
        fs::write(&executable, "inert").unwrap();
        if let Some((app, identifier, name)) = app {
            let info = format!(
                r#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
                <key>CFBundleIdentifier</key><string>{identifier}</string>
                <key>CFBundleExecutable</key><string>{name}</string></dict></plist>"#
            );
            fs::create_dir_all(root.join(app).join("Contents")).unwrap();
            fs::write(root.join(app).join("Contents/Info.plist"), info).unwrap();
        }
        let checked = check_bundle(&executable, ID);
        assert_eq!(fs::read(&executable).unwrap(), b"inert");
        fs::remove_dir_all(root).unwrap();

        checked
    }

    #[test]
    fn only_conduits_own_app_may_be_replaced() {
        for app in ["Shoma Conduit.app", "Renamed by the user.app"] {
            let path = format!("{app}/Contents/MacOS/conduit");
            check_in(&path, Some((app, ID, "conduit"))).unwrap();
        }

        let own = |app| Some((app, ID, "conduit"));
        for (what, path, app) in [
            ("a build", "target/release/conduit", None),
            (
                "a build in an app's name",
                "target.app/conduit",
                own("target.app"),
            ),
            ("no .app", "Conduit/Contents/MacOS/conduit", own("Conduit")),
            (
                ".app as a prefix",
                "C.app.old/Contents/MacOS/conduit",
                own("C.app.old"),
            ),
            ("no Info.plist", "C.app/Contents/MacOS/conduit", None),
            (
                "another app",
                "C.app/Contents/MacOS/conduit",
                Some(("C.app", "com.shoma.conduit.other", "conduit")),
            ),
            (
                "not its executable",
                "C.app/Contents/MacOS/conduit",
                Some(("C.app", ID, "conduit-helper")),
            ),
            ("deeper", "C.app/Contents/MacOS/tools/conduit", own("C.app")),
            (
                "a build in an app",
                "C.app/Contents/MacOS/target/release/conduit",
                own("C.app"),
            ),
            (
                "a longer folder",
                "C.app/Contents/MacOS-old/conduit",
                own("C.app"),
            ),
            (
                "a longer parent",
                "C.app/OldContents/MacOS/conduit",
                own("C.app"),
            ),
        ] {
            assert!(check_in(path, app).is_err(), "{what}");
        }
    }

    /// What the check is for: the updater's own rule gives the folder of the build
    #[test]
    fn the_updater_would_replace_the_folder_of_a_build() {
        let replaced = tauri_plugin_updater::extract_path_from_executable(Path::new(
            "/shoma/target/release/conduit",
        ));
        assert_eq!(replaced.unwrap(), Path::new("/shoma/target/release"));
    }
}
