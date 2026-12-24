//! What the app asks of the system: to start with it, a notification, and to open again after an update.

use std::path::Path;
#[cfg(target_os = "macos")]
use std::{
    ffi::OsString,
    process::{Command, Stdio},
};

use auto_launch::{AutoLaunch, AutoLaunchBuilder};

use super::{IDENTIFIER, NAME};
#[cfg(target_os = "macos")]
use crate::installation;

/// The same entry as tauri-plugin-autostart's in Tauri's app: by user, and only with `--autostart`
fn auto_launch(executable: &Path) -> Result<AutoLaunch, String> {
    let mut builder = AutoLaunchBuilder::new();
    builder
        .set_app_name(NAME)
        .set_app_path(&executable.display().to_string())
        .set_args(&["--autostart"]);
    #[cfg(target_os = "macos")]
    builder.set_macos_launch_mode(auto_launch::MacOSLaunchMode::LaunchAgent);

    builder.build().map_err(|error| error.to_string())
}

fn own_auto_launch() -> Result<AutoLaunch, String> {
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    #[cfg(target_os = "macos")]
    let executable = executable
        .canonicalize()
        .map_err(|error| error.to_string())?;

    auto_launch(&executable)
}

pub fn starts_with_system() -> Result<bool, String> {
    own_auto_launch()?
        .is_enabled()
        .map_err(|error| error.to_string())
}

pub fn start_with_system(enable: bool) -> Result<(), String> {
    let entry = own_auto_launch()?;
    let switched = if enable {
        entry.enable()
    } else {
        entry.disable()
    };

    match switched {
        // Windows says so when it was already off
        Err(auto_launch::Error::Io(error))
            if !enable && error.kind() == std::io::ErrorKind::NotFound =>
        {
            Ok(())
        }
        switched => switched.map_err(|error| error.to_string()),
    }
}

/// Shows it, which may take a while
pub fn notify(title: &str, body: &str) {
    let mut notification = notify_rust::Notification::new();
    notification.summary(title).body(body).auto_icon();
    // Only an installed app has its name registered
    #[cfg(windows)]
    if std::env::current_exe().is_ok_and(|executable| !is_build(&executable)) {
        notification.app_id(IDENTIFIER);
    }
    // It fails once it's set
    #[cfg(target_os = "macos")]
    let _ = notify_rust::set_application(IDENTIFIER);
    if let Err(error) = notification.show() {
        tracing::warn!(%error, "failed to show a notification");
    }
}

#[cfg(any(windows, test))]
fn is_build(executable: &Path) -> bool {
    executable.parent().is_some_and(|directory| {
        ["target/debug", "target/release"]
            .iter()
            .any(|build| directory.ends_with(build))
    })
}

/// Opens the version that took this one's place, with the same arguments. This one no longer is the only instance.
#[cfg(target_os = "macos")]
pub fn relaunch() {
    let arguments: Vec<_> = std::env::args_os().skip(1).collect();
    let opened = std::env::current_exe().map_err(Into::into);
    let opened = opened.and_then(|executable| {
        relaunch_from(&executable, &arguments, |mut command, waits| {
            if waits {
                return command.status().map(|status| status.success());
            }
            command.spawn().map(|_| true)
        })
    });
    if let Err(error) = opened {
        tracing::error!(%error, "failed to open the new version");
    }
}

/// Through Launch Services, as Tauri does: the new version is no child of this one. If they won't, its executable, which
/// may have another name than this one's. `run` starts a command, and says whether it went well if it's told to wait.
#[cfg(target_os = "macos")]
fn relaunch_from(
    executable: &Path,
    arguments: &[OsString],
    mut run: impl FnMut(Command, bool) -> std::io::Result<bool>,
) -> installation::Result<()> {
    let bundle = executable
        .parent()
        .filter(|directory| directory.ends_with("Contents/MacOS"))
        .and_then(|directory| directory.ancestors().nth(2));
    let mut successor = executable.to_owned();
    if let Some(bundle) = bundle {
        let mut open = Command::new("/usr/bin/open");
        open.args(["-n", "-g"]).arg(bundle).arg("--args");
        open.args(arguments).stdin(Stdio::null());
        match run(open, true) {
            Ok(true) => return Ok(()),
            Ok(false) => tracing::warn!("Launch Services didn't open the new version"),
            Err(error) => tracing::warn!(%error, "failed to ask Launch Services"),
        }
        successor = installation::successor_of(executable, IDENTIFIER)?;
    }
    let mut direct = Command::new(successor);
    direct.args(arguments).stdin(Stdio::null());
    run(direct, false)?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_starts_with_the_system_as_tauris_app_does() {
        #[cfg(target_os = "macos")]
        let path = "/Applications/Shoma Conduit.app/Contents/MacOS/conduit";
        #[cfg(windows)]
        let path = r"C:\Users\someone\AppData\Local\Shoma Conduit\conduit.exe";
        let entry = auto_launch(Path::new(path)).unwrap();
        assert_eq!(entry.get_app_name(), "Shoma Conduit");
        assert_eq!(entry.get_app_path(), path);
        // Never `--tao`: what the system starts is the app users have
        assert_eq!(entry.get_args(), ["--autostart"]);
    }

    #[test]
    fn a_build_has_no_name_of_its_own_for_notifications() {
        for (path, build) in [
            ("shoma/target/release/conduit.exe", true),
            ("shoma/target/debug/conduit.exe", true),
            ("Shoma Conduit/conduit.exe", false),
            ("Conduit QA/release/conduit.exe", false),
        ] {
            assert_eq!(is_build(Path::new(path)), build, "{path}");
        }
    }

    #[cfg(target_os = "macos")]
    mod relaunching {
        use std::{fs, io, path::PathBuf};

        use super::*;

        const ARGUMENTS: [&str; 3] = ["--tao", "--loom-web-url", "https://loom.example/a b"];

        /// A program, its arguments, and whether it was waited for
        type Ran = (PathBuf, Vec<String>, bool);

        /// Nothing is started: `opens` is how `open` ends. Gives what would have been.
        fn relaunch(
            executable: &Path,
            opens: fn() -> io::Result<bool>,
        ) -> (installation::Result<()>, Vec<Ran>) {
            let mut ran = Vec::new();
            let relaunched =
                relaunch_from(executable, &ARGUMENTS.map(Into::into), |command, waits| {
                    let arguments = command.get_args();
                    let arguments = arguments.map(|one| one.to_str().unwrap().to_string());
                    ran.push((command.get_program().into(), arguments.collect(), waits));
                    if waits {
                        opens()
                    } else {
                        Ok(true)
                    }
                });

            (relaunched, ran)
        }

        /// An installed app that says its executable is `name`, and has `files`
        fn app(identifier: &str, name: &str, files: &[&str]) -> (tempfile::TempDir, PathBuf) {
            let dir = tempfile::tempdir().unwrap();
            let app = dir.path().canonicalize().unwrap().join("Shoma Conduit.app");
            fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
            for file in files {
                fs::write(app.join("Contents/MacOS").join(file), "inert").unwrap();
            }
            let info = [
                ("CFBundleIdentifier", identifier),
                ("CFBundleExecutable", name),
            ];
            let info = info.map(|(key, value)| (key.to_string(), plist::Value::from(value)));
            plist::Value::from(plist::Dictionary::from_iter(info))
                .to_file_xml(app.join("Contents/Info.plist"))
                .unwrap();

            (dir, app)
        }

        #[test]
        fn it_opens_the_app_with_the_same_arguments() {
            let app = "/Applications/Shoma Conduit.app";
            let executable = format!("{app}/Contents/MacOS/conduit");
            let (relaunched, ran) = relaunch(Path::new(&executable), || Ok(true));
            relaunched.unwrap();
            let [(program, arguments, true)] = &ran[..] else {
                panic!("{ran:?}");
            };
            assert_eq!(program, Path::new("/usr/bin/open"));
            assert_eq!(arguments[..4], ["-n", "-g", app, "--args"]);
            assert_eq!(arguments[4..], ARGUMENTS);

            let build = Path::new("/shoma/target/release/conduit");
            let (relaunched, ran) = relaunch(build, || panic!("it isn't an app"));
            relaunched.unwrap();
            assert_eq!(
                ran,
                [(build.into(), ARGUMENTS.map(Into::into).into(), false)]
            );
        }

        #[test]
        fn without_launch_services_it_starts_the_executable_the_new_version_has() {
            for opens in [(|| Ok(false)) as fn() -> _, || {
                Err(io::ErrorKind::NotFound.into())
            }] {
                let (_dir, app) = app(IDENTIFIER, "conduit-next", &["conduit-next"]);
                let macos = app.join("Contents/MacOS");
                let (relaunched, ran) = relaunch(&macos.join("conduit"), opens);
                relaunched.unwrap();
                let direct = (
                    macos.join("conduit-next"),
                    ARGUMENTS.map(Into::into).into(),
                    false,
                );
                assert_eq!(ran.len(), 2);
                assert_eq!(ran[1], direct);
            }
        }

        #[test]
        fn it_starts_nothing_that_isnt_conduits() {
            for (identifier, name, files) in [
                ("com.shoma.other", "conduit", &["conduit"][..]),
                (IDENTIFIER, "../conduit", &["conduit"]),
                (IDENTIFIER, "conduit-next", &["conduit"]),
            ] {
                let (_dir, app) = app(identifier, name, files);
                let executable = app.join("Contents/MacOS/conduit");
                let (relaunched, ran) = relaunch(&executable, || Ok(false));
                assert!(relaunched.is_err(), "{identifier} {name}");
                assert_eq!(ran.len(), 1, "only `open`");
            }
        }
    }
}
