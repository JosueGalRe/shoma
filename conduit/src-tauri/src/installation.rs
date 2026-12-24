//! Whether an update may be installed over what's running.

#[cfg(target_os = "macos")]
use std::path::{Path, PathBuf};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// Fails unless what the updater would replace is Conduit's own app, the one with `identifier`. On macOS it replaces the
/// whole folder it takes for the app, which for an executable outside a bundle is the one it's in, with everything
/// there. Windows's installer has its own place.
pub fn check(identifier: &str) -> Result<()> {
    #[cfg(target_os = "macos")]
    app(identifier)?;
    #[cfg(not(target_os = "macos"))]
    let _ = identifier;

    Ok(())
}

/// Conduit's app, if that's what is running
#[cfg(target_os = "macos")]
pub fn app(identifier: &str) -> Result<PathBuf> {
    app_of(&std::env::current_exe()?, identifier)
}

#[cfg(target_os = "macos")]
fn app_of(executable: &Path, identifier: &str) -> Result<PathBuf> {
    refuse_links(executable)?;
    let executable = executable.canonicalize()?;
    let app = bundle_of(&executable)?;
    if executable != executable_of(app, identifier)? {
        return Err(outside(&executable).into());
    }

    Ok(app.to_owned())
}

/// The executable of the app that an update left in the place of the one with `executable`, which may have had another
/// name
#[cfg(target_os = "macos")]
pub fn successor_of(executable: &Path, identifier: &str) -> Result<PathBuf> {
    refuse_links(executable)?;
    let successor = executable_of(bundle_of(executable)?, identifier)?;
    if !successor.symlink_metadata()?.is_file() {
        return Err(format!("{} isn't a file", successor.display()).into());
    }

    Ok(successor)
}

#[cfg(target_os = "macos")]
fn refuse_links(executable: &Path) -> Result<()> {
    // It could lead to another place by the time the app is replaced
    match executable.ancestors().find(|path| path.is_symlink()) {
        Some(link) => Err(format!("{} is a symbolic link", link.display()).into()),
        None => Ok(()),
    }
}

/// The `.app` with `executable` where its own goes
#[cfg(target_os = "macos")]
fn bundle_of(executable: &Path) -> Result<&Path> {
    let app = executable.ancestors().nth(3).filter(|app| {
        app.extension().is_some_and(|kind| kind == "app")
            && executable.parent() == Some(&app.join("Contents/MacOS"))
    });

    Ok(app.ok_or_else(|| outside(executable))?)
}

#[cfg(target_os = "macos")]
fn outside(executable: &Path) -> String {
    format!("{} isn't in Conduit's app", executable.display())
}

/// The executable that `app` says it has, if it's Conduit's
#[cfg(target_os = "macos")]
pub fn executable_of(app: &Path, identifier: &str) -> Result<PathBuf> {
    let info = plist::Value::from_file(app.join("Contents/Info.plist"))?;
    let text = |key| info.as_dictionary()?.get(key)?.as_string();
    // A name with directories in it could lead out of the app
    let is_name = |name: &str| Path::new(name).file_name() == Some(name.as_ref());
    match text("CFBundleExecutable") {
        Some(name) if is_name(name) && text("CFBundleIdentifier") == Some(identifier) => {
            Ok(app.join("Contents/MacOS").join(name))
        }
        _ => Err(format!("{} isn't Conduit's app", app.display()).into()),
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use std::fs;

    use super::*;

    const ID: &str = "com.shoma.conduit";

    /// An executable at `path`, in the bundle `app` with the `Info.plist` of `identifier` and `name`
    fn check_in(path: &str, app: Option<(&str, &str, &str)>) -> Result<()> {
        let root = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("shoma-bundle-{}", uuid::Uuid::new_v4()));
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
        let checked = app_of(&executable, ID);
        assert_eq!(fs::read(&executable).unwrap(), b"inert");
        if let (Ok(found), Some((app, ..))) = (&checked, app) {
            assert_eq!(*found, root.join(app));
        }
        fs::remove_dir_all(root).unwrap();

        checked.map(drop)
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
                "a name with directories",
                "C.app/Contents/MacOS/conduit",
                Some(("C.app", ID, "../MacOS/conduit")),
            ),
            (
                "a name with a dot",
                "C.app/Contents/MacOS/conduit",
                Some(("C.app", ID, "./conduit")),
            ),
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

    /// Whoever can change the link would choose what's replaced
    #[test]
    fn an_app_reached_through_a_link_is_refused() {
        let root = tempfile::tempdir().unwrap();
        let root = root.path().canonicalize().unwrap();
        let app = root.join("C.app");
        fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
        fs::write(app.join("Contents/MacOS/conduit"), "inert").unwrap();
        let info = [
            ("CFBundleIdentifier", ID),
            ("CFBundleExecutable", "conduit"),
        ];
        let info = info.map(|(key, value)| (key.to_string(), plist::Value::from(value)));
        plist::Value::from(plist::Dictionary::from_iter(info))
            .to_file_xml(app.join("Contents/Info.plist"))
            .unwrap();
        std::os::unix::fs::symlink(&app, root.join("Link.app")).unwrap();
        assert!(successor_of(&root.join("Link.app/Contents/MacOS/conduit"), ID).is_err());

        app_of(&app.join("Contents/MacOS/conduit"), ID).unwrap();
        let linked = app_of(&root.join("Link.app/Contents/MacOS/conduit"), ID);
        let error = linked.unwrap_err().to_string();
        assert!(error.ends_with("Link.app is a symbolic link"), "{error}");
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
