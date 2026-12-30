//! Replaces Conduit's `.app` with the one in a package, and leaves the previous one in place if it can't.
//!
//! Adapted from tauri-plugin-updater 2.14.1 (`src/updater.rs`), under the MIT license in `LICENSE_MIT`:
// Copyright 2019-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use std::{
    ffi::{c_uint, CString},
    fs, io,
    os::unix::{
        ffi::OsStrExt,
        fs::{MetadataExt, PermissionsExt},
    },
    path::{Path, PathBuf},
    time::SystemTime,
};

use flate2::read::GzDecoder;
use libc::{RENAME_EXCL, RENAME_SWAP};
use tempfile::TempDir;

use super::Result;
use crate::installation;

/// Where the apps may go meanwhile
pub struct Places {
    /// To unpack the new one, unless it's in another volume
    pub temp: PathBuf,
    /// For the previous one, if it can't go back or next to its place
    pub home: Option<PathBuf>,
}

pub fn install(
    package: &[u8],
    identifier: &str,
    places: &Places,
    installed: impl Fn() -> Result<PathBuf>,
    elevate: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    let app = installed()?;
    // The apps change places by renaming them, which only works within a volume
    let volume = fs::symlink_metadata(&app)?.dev();
    let root = [Some(&*places.temp), app.parent()]
        .into_iter()
        .flatten()
        .find(|dir| dir.metadata().is_ok_and(|dir| dir.dev() == volume))
        .ok_or("nowhere to unpack the update in the volume of the app")?;
    let work = tempfile::Builder::new()
        .prefix("conduit-update-")
        .tempdir_in(root)?;
    let new = unpack(package, &work.path().join("new"), identifier)?;
    let home = places.home.as_deref();

    replace(&installed()?, &new, work, home, rename, elevate)
}

/// Gives the app in `package`, which must be Conduit's and able to open
fn unpack(package: &[u8], dir: &Path, identifier: &str) -> Result<PathBuf> {
    fs::create_dir(dir)?;
    let mut archive = tar::Archive::new(GzDecoder::new(package));
    for entry in archive.entries()? {
        let mut entry = entry?;
        if !entry.unpack_in(dir)? {
            return Err(format!("{} is out of the package", entry.path()?.display()).into());
        }
    }
    let mut unpacked = fs::read_dir(dir)?;
    let (Some(app), None) = (unpacked.next(), unpacked.next()) else {
        return Err("the package isn't one app".into());
    };
    let app = app?.path();
    check_unpacked(&app, identifier)?;

    Ok(app)
}

/// Nothing on the way to the executable may be a link: the app could open something that isn't in it
fn check_unpacked(app: &Path, identifier: &str) -> Result<()> {
    let contents = app.join("Contents");
    let is_app = app.extension().is_some_and(|kind| kind == "app")
        && [app, &contents, &contents.join("MacOS")]
            .iter()
            .all(|dir| fs::symlink_metadata(dir).is_ok_and(|dir| dir.is_dir()));
    let is_file = |path: &Path| fs::symlink_metadata(path).is_ok_and(|file| file.is_file());
    if !is_app || !is_file(&contents.join("Info.plist")) {
        return Err("the package isn't an app".into());
    }
    let executable = installation::executable_of(app, identifier)?;
    // Every user of the computer may open it
    fs::set_permissions(app, fs::Permissions::from_mode(0o755))?;
    let path = CString::new(executable.as_os_str().as_bytes())?;
    // SAFETY: the string ends in a NUL and outlives the call, which only reads it
    let runs = || unsafe { libc::access(path.as_ptr(), libc::X_OK) } == 0;
    if !is_file(&executable) || !runs() {
        return Err("the app in the package has nothing to execute".into());
    }

    Ok(())
}

/// Which file or directory is there, whatever its name. Not knowing isn't the same as nothing.
fn identity(path: &Path) -> io::Result<Option<(u64, u64)>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => Ok(Some((metadata.dev(), metadata.ino()))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Puts `new`, which is in `work`, in the place of `app`. What counts is which app is there in the end, not what each
/// step said. `rename` is `renamex_np`, and `elevate` runs a shell command as an administrator.
fn replace(
    app: &Path,
    new: &Path,
    work: TempDir,
    home: Option<&Path>,
    rename: impl Fn(&Path, &Path, c_uint) -> io::Result<()>,
    elevate: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    let old_app = identity(app)?.ok_or("the app is gone")?;
    let new_app = identity(new)?.ok_or("the new app is gone")?;
    // From here on it may have the only copy of the old app, so nothing deletes it as a whole
    let work = work.keep();
    let previous = work.join("previous.app");
    let is = |path: &Path, app| identity(path).is_ok_and(|found| found == Some(app));

    // In one step there's always an app in place, but not every file system can
    let mut moved = rename(new, app, RENAME_SWAP);
    if moved.as_ref().is_err_and(is_unsupported) {
        tracing::info!("can't swap the apps, moving them");
        moved = rename(app, &previous, RENAME_EXCL);
        if moved.as_ref().is_err_and(is_unsupported) && is(app, old_app) {
            // Nothing has moved: this is only the new app
            let _ = fs::remove_dir_all(&work);
            return Err("the file system can't replace the app safely".into());
        }
        moved = moved.and_then(|()| {
            rename(new, app, RENAME_EXCL).inspect_err(|_| {
                // If this fails too, it's kept below
                let _ = rename(&previous, app, RENAME_EXCL);
            })
        });
    }
    let ended = match moved {
        Err(error) if error.kind() == io::ErrorKind::PermissionDenied && is(app, old_app) => {
            tracing::info!("only an administrator can replace the app");
            elevate(&elevated_command([app, new, &previous], [old_app, new_app]))
        }
        moved => moved.map_err(Into::into),
    };

    let is_replaced = is(app, new_app);
    let mut left = Vec::new();
    for path in [&*previous, new] {
        match identity(path) {
            Ok(Some(found)) if found == new_app || (found == old_app && is_replaced) => {
                if let Err(error) = discard(path, found, &rename) {
                    tracing::warn!(%error, "can't delete an app that isn't needed");
                }
            }
            // The old app, or what someone else put in its place
            Ok(Some(_)) => left.extend(keep(path, app, home, &rename)),
            Ok(None) | Err(_) => {}
        }
    }
    // These only delete empty directories: whatever is still there stays
    let _ = new.parent().map(fs::remove_dir);
    if fs::remove_dir(&work).is_err() {
        left.push(work);
    }

    if is_replaced {
        // The system sees that it's another one
        let _ = fs::File::open(app).and_then(|app| app.set_modified(SystemTime::now()));
        if ended.is_err() || !left.is_empty() {
            tracing::warn!(
                ?ended,
                ?left,
                "the new app is in place, but something is left"
            );
        }
        return Ok(());
    }
    let error = ended
        .err()
        .unwrap_or_else(|| "the new app isn't in place".into());
    if left.is_empty() {
        return Err(error);
    }
    let left: Vec<_> = left.iter().map(|path| path.to_string_lossy()).collect();

    Err(format!(
        "{error}, and the previous app may be in {}",
        left.join(" or ")
    )
    .into())
}

fn is_unsupported(error: &io::Error) -> bool {
    matches!(error.raw_os_error(), Some(libc::ENOTSUP | libc::EOPNOTSUPP))
}

/// Deletes `path` only if it's still that `app` once nobody else can move it: an administrator's command that never
/// answered could still be running
fn discard(
    path: &Path,
    app: (u64, u64),
    rename: impl Fn(&Path, &Path, c_uint) -> io::Result<()>,
) -> io::Result<()> {
    let discarded = path.with_file_name("discarded");
    rename(path, &discarded, RENAME_EXCL)?;
    if identity(&discarded)? != Some(app) {
        return Err(io::Error::other("it's another one now"));
    }

    fs::remove_dir_all(discarded)
}

/// Moves what was in the place of `app`, now `lost`, next to it, or to `home`, since the system empties the temporary
/// directories. Never over what's already there.
fn keep(
    lost: &Path,
    app: &Path,
    home: Option<&Path>,
    rename: impl Fn(&Path, &Path, c_uint) -> io::Result<()>,
) -> Option<PathBuf> {
    let name = app.file_stem().unwrap_or_default().to_string_lossy();
    for dir in [app.parent(), home].into_iter().flatten() {
        for copy in 1..100 {
            let number = if copy == 1 {
                String::new()
            } else {
                format!(" {copy}")
            };
            let kept = dir.join(format!("{name} (previous version{number}).app"));
            match rename(lost, &kept, RENAME_EXCL) {
                Ok(()) => return Some(kept),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(_) => break,
            }
        }
    }

    None
}

/// `renamex_np`. With `RENAME_EXCL` nothing is replaced, not even an empty directory. There's no other way to move an app
/// here: a plain rename or `mv` could replace what's there, or put the app inside it.
fn rename(from: &Path, to: &Path, flags: c_uint) -> io::Result<()> {
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: both strings end in a NUL and outlive the call, which only reads them
    match unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), flags) } {
        0 => Ok(()),
        _ => Err(io::Error::last_os_error()),
    }
}

/// The same steps as `replace`, if both apps are still the ones they were before asking for the password. It deletes
/// nothing: `replace` sees what's where afterwards.
const ELEVATED: &str = r#"function run([app, next, previous, oldId, newId]) {
  ObjC.import("stdio");
  const SWAP = 2, EXCL = 4;
  const rename = (from, to, flags) => $.renamex_np(from, to, flags) === 0;
  const identity = (path) => {
    const found = $.NSFileManager.defaultManager.attributesOfItemAtPathError(path, null);
    const text = (key) => found.objectForKey(key).stringValue.js;
    return text("NSFileSystemNumber") + ":" + text("NSFileSystemFileNumber");
  };
  if (identity(app) !== oldId || identity(next) !== newId) throw new Error("the app has changed");
  if (rename(next, app, SWAP)) return;
  if (identity(app) !== oldId || !rename(app, previous, EXCL)) throw new Error("the app can't be moved");
  if (rename(next, app, EXCL)) return;
  rename(previous, app, EXCL);
  throw new Error("the new app can't be moved");
}"#;

fn elevated_command(paths: [&Path; 3], apps: [(u64, u64); 2]) -> String {
    let paths = paths.map(|path| path.to_string_lossy().into_owned());
    let apps = apps.map(|(volume, file)| format!("{volume}:{file}"));
    let arguments = [ELEVATED.to_owned()].into_iter().chain(paths).chain(apps);
    let quoted = arguments.map(|text| format!(" '{}'", text.replace('\'', r"'\''")));

    format!(
        "/usr/bin/osascript -l JavaScript -e{}",
        quoted.collect::<String>()
    )
}

/// The AppleScript that runs `command` once the system has asked for an administrator's password
pub fn elevated_script(command: &str) -> String {
    let command = command.replace('\\', r"\\").replace('"', "\\\"");

    format!("do shell script \"{command}\" with administrator privileges")
}

#[cfg(test)]
mod tests {
    use std::{
        cell::{Cell, RefCell},
        os::unix::fs::symlink,
        process::Command,
    };

    use super::*;
    use crate::updater::{
        testing::{
            app, info, latest, package, serve,
            Entry::{File, Link},
            VERSION,
        },
        Updater,
    };

    const ID: &str = "com.shoma.conduit";
    const EXECUTABLE: &str = "Contents/MacOS/conduit";
    const NAME: &str = "Bryan's \"Conduit\" $HOME ñ";

    /// Conduit's app, alone in a directory of its own
    struct Installed {
        app: PathBuf,
        dir: TempDir,
    }

    impl Installed {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let app = dir.path().join(format!("{NAME}.app"));
            write_app(&app, "old");

            Self { app, dir }
        }

        fn places(&self) -> Places {
            Places {
                temp: self.dir.path().into(),
                home: None,
            }
        }

        fn install(&self, package: &[u8]) -> Result<()> {
            let installed = || Ok(self.app.clone());
            install(package, ID, &self.places(), installed, nobody)
        }

        /// Another app to take its place, and the directory it's in
        fn staged(&self) -> (PathBuf, TempDir) {
            let work = tempfile::tempdir_in(self.dir.path()).unwrap();
            let new = work.path().join("new/C.app");
            write_app(&new, "new");

            (new, work)
        }

        /// What's next to it, with what each app has for an executable
        fn others(&self) -> Vec<(String, String)> {
            let entries = fs::read_dir(self.dir.path()).unwrap();
            let mut others: Vec<_> = entries
                .map(|entry| entry.unwrap().path())
                .filter(|path| *path != self.app)
                .map(|path| {
                    let name = path.file_name().unwrap().to_string_lossy();
                    (name.into(), executable(&path))
                })
                .collect();
            others.sort();

            others
        }
    }

    fn write_app(app: &Path, executable: &str) {
        fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
        fs::write(app.join("Contents/Info.plist"), info(ID, "conduit")).unwrap();
        fs::write(app.join(EXECUTABLE), executable).unwrap();
        fs::set_permissions(app.join(EXECUTABLE), fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// Or that there's none
    fn executable(app: &Path) -> String {
        fs::read_to_string(app.join(EXECUTABLE)).unwrap_or_else(|_| "none".into())
    }

    fn previous(number: &str, executable: &str) -> (String, String) {
        let name = format!("{NAME} (previous version{number}).app");
        (name, executable.into())
    }

    fn nobody(_: &str) -> Result<()> {
        panic!("it asked for an administrator")
    }

    /// What the system does with one rename
    #[derive(Clone, Copy, Debug)]
    enum Step {
        Works,
        Fails(i32),
        /// Something else is in the way by then
        Occupied,
    }
    use Step::{Fails, Occupied, Works};

    /// The next step for each rename, and then all work
    fn renames(steps: &[Step]) -> impl Fn(&Path, &Path, c_uint) -> io::Result<()> + '_ {
        let steps = RefCell::new(steps.iter());
        move |from, to, flags| {
            match steps.borrow_mut().next().unwrap_or(&Works) {
                Works => {}
                Fails(error) => return Err(io::Error::from_raw_os_error(*error)),
                Occupied => fs::create_dir(to)?,
            }
            rename(from, to, flags)
        }
    }

    #[tokio::test]
    async fn the_published_app_takes_the_place_of_the_old_one() {
        let installed = Installed::new();
        let published = app();
        let manifest = |url: &str| latest(url, VERSION, published.signature);
        let whole = published.bytes.len();
        let server = serve(manifest, published.bytes, whole, false).await;
        let mut updater = Updater::on(&server.url);
        updater.places = installed.places();
        let update = updater.check().await.unwrap().unwrap();
        let package = updater.download(&update, |_, _| {}).await.unwrap();
        let app = || Ok(installed.app.clone());
        updater.install(&update, &package, app, nobody).unwrap();

        assert_eq!(
            executable(&installed.app),
            "inert 9.9.9, not an executable\n"
        );
        let mode = |path: &str| {
            let metadata = fs::metadata(installed.app.join(path)).unwrap();
            metadata.permissions().mode() & 0o7777
        };
        assert_eq!((mode(""), mode(EXECUTABLE)), (0o755, 0o755));
        assert_eq!(mode("Contents/Info.plist"), 0o644);
        let link = fs::read_link(installed.app.join("Contents/Resources/current"));
        assert_eq!(link.unwrap(), Path::new("icon.txt"));
        assert_eq!(installed.others(), []);
        // This is a build, not the app
        assert!(updater.installed().is_err());
    }

    #[test]
    fn a_wrong_package_leaves_the_app_as_it_was() {
        let installed = Installed::new();
        let infos = [
            info(ID, "conduit"),
            info("com.shoma.other", "conduit"),
            info(ID, "tools/conduit"),
            info(ID, "../MacOS/conduit"),
            info(ID, "/bin/sh"),
            info(ID, ""),
        ];
        let [right, other, deeper, around, absolute, empty] = &infos;
        let info = |text| ("C.app/Contents/Info.plist", File(0o644, text));
        let (right, new) = (info(right), File(0o755, "new"));
        let conduit = ("C.app/Contents/MacOS/conduit", new);
        // The installed app, from `new` in the directory the package is unpacked in
        let other_app = format!("../../{NAME}.app");
        let elsewhere = format!("../../{other_app}/Contents/MacOS");
        let out = format!("../{elsewhere}/conduit");
        let wrong = [
            ("nothing", vec![]),
            ("not an app", vec![("conduit", new)]),
            (
                "no .app",
                vec![
                    ("C.old/Contents/Info.plist", right.1),
                    ("C.old/Contents/MacOS/conduit", new),
                ],
            ),
            ("no executable", vec![right]),
            ("no Info.plist", vec![conduit]),
            ("another app", vec![info(other), conduit]),
            ("two apps", vec![right, conduit, ("D.app/file", new)]),
            (
                "nobody can execute it",
                vec![right, ("C.app/Contents/MacOS/conduit", File(0o644, "new"))],
            ),
            (
                "a directory to execute",
                vec![right, ("C.app/Contents/MacOS/conduit/file", new)],
            ),
            (
                "a deeper executable",
                vec![info(deeper), ("C.app/Contents/MacOS/tools/conduit", new)],
            ),
            ("a name with a way", vec![info(around), conduit]),
            ("an absolute name", vec![info(absolute), conduit]),
            ("no name", vec![info(empty), conduit]),
            (
                "the executable is a link in the app",
                vec![
                    right,
                    ("C.app/Contents/Resources/conduit", new),
                    (conduit.0, Link("../Resources/conduit")),
                ],
            ),
            (
                "the executable is a link out of it",
                vec![right, (conduit.0, Link(&out))],
            ),
            (
                "MacOS is a link",
                vec![right, ("C.app/Contents/MacOS", Link(&elsewhere))],
            ),
            (
                "Contents is a link",
                vec![
                    ("C.app/Other/Info.plist", right.1),
                    ("C.app/Other/MacOS/conduit", new),
                    ("C.app/Contents", Link("Other")),
                ],
            ),
            ("the app is a link", vec![("C.app", Link(&other_app))]),
            (
                "Info.plist is a link",
                vec![
                    ("C.app/Contents/Other.plist", right.1),
                    ("C.app/Contents/Info.plist", Link("Other.plist")),
                    conduit,
                ],
            ),
            (
                "a file out of it",
                vec![right, conduit, ("C.app/../../out", new)],
            ),
            (
                "a file through a link",
                vec![
                    right,
                    conduit,
                    ("C.app/link", Link("../../..")),
                    ("C.app/link/out", new),
                ],
            ),
        ];
        let mut wrong: Vec<_> = wrong
            .iter()
            .map(|(what, entries)| (*what, package(entries)))
            .collect();
        let whole = package(&[right, conduit]);
        wrong.push(("cut", whole[..whole.len() / 2].into()));
        wrong.push(("not a package", b"inert".into()));
        for (what, wrong) in wrong {
            assert!(installed.install(&wrong).is_err(), "{what}");
            assert_eq!(executable(&installed.app), "old", "{what}");
            assert_eq!(installed.others(), [], "{what}");
        }
        installed.install(&whole).unwrap();
        assert_eq!(executable(&installed.app), "new");
    }

    #[test]
    fn the_app_is_checked_again_right_before() {
        let installed = Installed::new();
        let times = Cell::new(0);
        let is_it = || {
            times.set(times.get() + 1);
            match times.get() {
                1 => Ok(installed.app.clone()),
                _ => Err("synthetic: it's another app now".into()),
            }
        };
        assert!(install(app().bytes, ID, &installed.places(), is_it, nobody).is_err());
        assert_eq!((times.get(), &*executable(&installed.app)), (2, "old"));
    }

    /// What each rename does, which app is in place in the end, and what's next to it
    #[test]
    fn the_old_app_goes_only_once_the_new_one_is_in_place() {
        const UNSUPPORTED: Step = Fails(libc::ENOTSUP);
        const DENIED: Step = Fails(libc::EACCES);
        const BROKEN: Step = Fails(libc::EIO);
        for (steps, expected, others) in [
            (&[Works][..], "new", vec![]),
            (&[UNSUPPORTED], "new", vec![]),
            (&[BROKEN], "old", vec![]),
            (&[UNSUPPORTED, BROKEN], "old", vec![]),
            // There's no other way to move them
            (&[UNSUPPORTED, UNSUPPORTED], "old", vec![]),
            (&[UNSUPPORTED, Works, BROKEN], "old", vec![]),
            // The old one can't go back
            (
                &[UNSUPPORTED, Works, BROKEN, BROKEN],
                "none",
                vec![previous("", "old")],
            ),
            // Nor with an administrator, who would find another app or none
            (
                &[UNSUPPORTED, Works, DENIED, DENIED],
                "none",
                vec![previous("", "old")],
            ),
            // What's in the way stays
            (
                &[UNSUPPORTED, Works, Occupied],
                "none",
                vec![previous("", "old")],
            ),
            // The same for what has the name of the copy
            (
                &[UNSUPPORTED, Works, Occupied, Works, Occupied],
                "none",
                vec![previous(" 2", "old"), previous("", "none")],
            ),
        ] {
            let installed = Installed::new();
            let (new, work) = installed.staged();
            let ended = replace(&installed.app, &new, work, None, renames(steps), nobody);
            assert_eq!(ended.is_ok(), expected == "new", "{steps:?}");
            assert_eq!(executable(&installed.app), expected, "{steps:?}");
            assert_eq!(installed.others(), others, "{steps:?}");
            let kept = others.iter().find(|(_, executable)| executable == "old");
            if let (Err(error), Some((kept, _))) = (ended, kept) {
                let kept = installed.dir.path().join(kept);
                let expected = format!(", and the previous app may be in {}", kept.display());
                assert!(error.to_string().ends_with(&expected), "{error}");
            }
            if steps.iter().any(|step| matches!(step, Occupied)) {
                assert_eq!(fs::read_dir(&installed.app).unwrap().count(), 0);
            }
        }
    }

    /// In the user's directory, or else where it was
    #[test]
    fn the_old_app_is_kept_somewhere_else_if_it_must() {
        let steps = [
            Fails(libc::ENOTSUP),
            Works,
            Fails(libc::EIO),
            Fails(libc::EIO),
            Fails(libc::EACCES),
        ];
        let home = tempfile::tempdir().unwrap();
        for has_home in [true, false] {
            let installed = Installed::new();
            let (new, work) = installed.staged();
            let left = work.path().to_owned();
            let place = has_home.then(|| home.path());
            let ended = replace(&installed.app, &new, work, place, renames(&steps), nobody);
            let kept = if has_home {
                home.path().join(previous("", "").0)
            } else {
                left
            };
            let error = ended.unwrap_err().to_string();
            assert!(error.ends_with(&kept.display().to_string()), "{error}");
            let kept = if has_home {
                kept
            } else {
                kept.join("previous.app")
            };
            assert_eq!(executable(&kept), "old");
        }
    }

    /// Not even over an empty directory or a link to nothing, which the system's own rename would replace
    #[test]
    fn a_move_never_replaces_anything() {
        let dir = tempfile::tempdir().unwrap();
        let [app, free, empty, link] =
            ["app", "free", "empty", "link"].map(|name| dir.path().join(name));
        write_app(&app, "old");
        fs::create_dir(&empty).unwrap();
        symlink("nothing", &link).unwrap();
        for occupied in [&empty, &link] {
            let error = rename(&app, occupied, RENAME_EXCL).unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        }
        rename(&app, &free, RENAME_EXCL).unwrap();
        assert_eq!(executable(&free), "old");
        assert_eq!(fs::read_dir(empty).unwrap().count(), 0);
        assert!(link.is_symlink() && !app.exists());
    }

    fn set_mode(path: &Path, mode: u32) {
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
    }

    /// Nobody can tell where each app is: after a swap that worked, or after a second move and a way back that didn't
    #[test]
    fn the_old_app_stays_when_nothing_can_be_told() {
        for is_swapped in [true, false] {
            let installed = Installed::new();
            let (new, work) = installed.staged();
            let work_dir = work.path().to_owned();
            let hidden = if is_swapped {
                installed.dir.path()
            } else {
                &work_dir
            };
            let times = Cell::new(0);
            let rename = |from: &Path, to: &Path, flags| {
                times.set(times.get() + 1);
                match (is_swapped, times.get()) {
                    (true, 1) => rename(from, to, flags)?,
                    (false, 1) => return Err(io::Error::from_raw_os_error(libc::ENOTSUP)),
                    (false, 3) => return Err(io::Error::from_raw_os_error(libc::EIO)),
                    (false, 4) => {}
                    _ => return rename(from, to, flags),
                }
                set_mode(hidden, 0);
                match is_swapped {
                    true => Ok(()),
                    false => Err(io::Error::from_raw_os_error(libc::EIO)),
                }
            };
            let ended = replace(&installed.app, &new, work, None, rename, nobody);
            let old = if is_swapped {
                new
            } else {
                work_dir.join("previous.app")
            };
            assert!(identity(&old).is_err());
            set_mode(hidden, 0o755);
            let error = ended.unwrap_err().to_string();
            assert!(error.ends_with(&work_dir.display().to_string()), "{error}");
            assert_eq!(executable(&old), "old");
        }
    }

    /// It took the place of the old one right before: the new one goes in, and it's kept
    #[test]
    fn someone_elses_app_is_kept() {
        for steps in [&[Works][..], &[Fails(libc::ENOTSUP)]] {
            let installed = Installed::new();
            let (new, work) = installed.staged();
            let gone = tempfile::tempdir_in(installed.dir.path()).unwrap();
            let is_first = Cell::new(true);
            let renames = renames(steps);
            let rename = |from: &Path, to: &Path, flags| {
                if is_first.replace(false) {
                    fs::rename(&installed.app, gone.path().join("C.app"))?;
                    write_app(&installed.app, "someone else's");
                }
                renames(from, to, flags)
            };
            replace(&installed.app, &new, work, None, rename, nobody).unwrap();
            assert_eq!(executable(&installed.app), "new");
            assert_eq!(executable(&gone.path().join("C.app")), "old");
            drop(gone);
            assert_eq!(installed.others(), [previous("", "someone else's")]);
        }
    }

    /// Whether they were swapped or moved, the new app is in place: that's no failure
    #[test]
    fn a_previous_app_that_cant_be_deleted_doesnt_matter() {
        for (steps, left) in [
            (&[Works][..], "new/discarded"),
            (&[Fails(libc::ENOTSUP)], "discarded"),
        ] {
            let installed = Installed::new();
            let (new, work) = installed.staged();
            let left = work.path().join(left);
            let lock = |app: &Path, mode| set_mode(&app.join("Contents/MacOS"), mode);
            let published = fs::File::open(&new).unwrap();
            published.set_modified(SystemTime::UNIX_EPOCH).unwrap();
            lock(&installed.app, 0o555);
            replace(&installed.app, &new, work, None, renames(steps), nobody).unwrap();
            assert_eq!(executable(&installed.app), "new");
            assert_eq!(executable(&left), "old");
            lock(&left, 0o755);
            let modified = fs::metadata(&installed.app).unwrap().modified().unwrap();
            assert!(modified.elapsed().unwrap().as_secs() < 60);
        }
    }

    #[test]
    fn only_a_denied_replacement_asks_for_an_administrator() {
        const DENIED: Step = Fails(libc::EPERM);
        const UNSUPPORTED: Step = Fails(libc::ENOTSUP);
        for steps in [
            &[DENIED][..],
            &[UNSUPPORTED, DENIED],
            // The old one is back by then
            &[UNSUPPORTED, Works, DENIED],
        ] {
            let installed = Installed::new();
            let (new, work) = installed.staged();
            let cancel = |_: &str| Err("synthetic: the user cancelled".into());
            let ended = replace(&installed.app, &new, work, None, renames(steps), cancel);
            assert_eq!(
                ended.unwrap_err().to_string(),
                "synthetic: the user cancelled"
            );
            assert_eq!(executable(&installed.app), "old");
            assert_eq!(installed.others(), []);

            // What counts is what it did, not what it says
            let (new, work) = installed.staged();
            let nothing = |_: &str| Ok(());
            let ended = replace(&installed.app, &new, work, None, renames(steps), nothing);
            assert!(ended.is_err());
            assert_eq!(executable(&installed.app), "old");
            let (new, work) = installed.staged();
            let swaps = |_: &str| {
                rename(&new, &installed.app, RENAME_SWAP)?;
                Err("synthetic: it said it failed".into())
            };
            replace(&installed.app, &new, work, None, renames(steps), swaps).unwrap();
            assert_eq!(executable(&installed.app), "new");
            assert_eq!(installed.others(), []);
        }
        let script = elevated_script(r#"echo "a\b""#);
        let expected = r#"do shell script "echo \"a\\b\"" with administrator privileges"#;
        assert_eq!(script, expected);
    }

    /// The whole of it, but without privileges and with some change to what the administrator would run
    #[test]
    fn the_administrators_command_does_the_same() {
        const MOVE: &str = "rename(next, app, EXCL)";
        // Both flags together are an error
        const NO_SWAP: (&str, &str) = ("SWAP = 2", "SWAP = 6");
        const OCCUPY: &str = r#"(ObjC.bindFunction("mkdir", ["int", ["char *", "int"]]),
            $.mkdir(app, 493), rename(next, app, EXCL))"#;
        let old = || vec![previous("", "old")];
        for (what, changes, expected, others) in [
            ("a swap", &[][..], "new", vec![]),
            ("moves", &[NO_SWAP], "new", vec![]),
            (
                "neither",
                &[NO_SWAP, ("EXCL = 4", "EXCL = 6")],
                "old",
                vec![],
            ),
            ("the way back", &[NO_SWAP, (MOVE, "false")], "old", vec![]),
            ("in the way", &[NO_SWAP, (MOVE, OCCUPY)], "none", old()),
            ("it stops", &[NO_SWAP, (MOVE, "stop()")], "none", old()),
        ] {
            let installed = Installed::new();
            let (new, work) = installed.staged();
            let denied = renames(&[Fails(libc::EACCES)]);
            let run = |command: &str| {
                let mut command = command.to_owned();
                for (from, to) in changes {
                    assert!(command.contains(from));
                    command = command.replace(from, to);
                }
                run_unelevated(&command);
                // What it says doesn't count
                Err("synthetic".into())
            };
            let ended = replace(&installed.app, &new, work, None, denied, run);
            assert_eq!(ended.is_ok(), expected == "new", "{what}");
            assert_eq!(executable(&installed.app), expected, "{what}");
            assert_eq!(installed.others(), others, "{what}");
            if what == "in the way" {
                assert_eq!(fs::read_dir(&installed.app).unwrap().count(), 0);
            }
        }
    }

    fn run_unelevated(command: &str) {
        let script = elevated_script(command).replace(" with administrator privileges", "");
        let mut osascript = Command::new("/usr/bin/osascript");
        osascript.args(["-e", &script]).output().unwrap();
    }

    #[test]
    fn an_app_that_changes_while_the_user_is_asked_stays() {
        let installed = Installed::new();
        let (new, work) = installed.staged();
        let gone = tempfile::tempdir().unwrap();
        let run = |command: &str| {
            fs::rename(&installed.app, gone.path().join("C.app"))?;
            write_app(&installed.app, "someone else's");
            run_unelevated(command);
            Ok(())
        };
        let denied = renames(&[Fails(libc::EACCES)]);
        assert!(replace(&installed.app, &new, work, None, denied, run).is_err());
        assert_eq!(executable(&installed.app), "someone else's");
        assert_eq!(executable(&gone.path().join("C.app")), "old");
        assert_eq!(installed.others(), []);
    }

    /// The command was still running after its answer
    #[test]
    fn what_changes_before_deleting_it_stays() {
        let installed = Installed::new();
        let (new, work) = installed.staged();
        let work_dir = work.path().to_owned();
        let times = Cell::new(0);
        let late = |from: &Path, to: &Path, flags| {
            times.set(times.get() + 1);
            match times.get() {
                1 => return Err(io::Error::from_raw_os_error(libc::EIO)),
                2 => rename(&new, &installed.app, RENAME_SWAP)?,
                _ => {}
            }
            rename(from, to, flags)
        };
        let ended = replace(&installed.app, &new, work, None, late, nobody);
        let error = ended.unwrap_err().to_string();
        assert!(error.ends_with(&work_dir.display().to_string()), "{error}");
        assert_eq!(executable(&installed.app), "new");
        assert_eq!(executable(&work_dir.join("new/discarded")), "old");
    }
}
