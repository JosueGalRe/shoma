//! Opens Conduit's NSIS installer. All but the call to the system also builds for the tests on macOS.
//!
//! Adapted from tauri-plugin-updater 2.14.1 (`src/updater.rs`), under the MIT license in `LICENSE_MIT`:
// Copyright 2019-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use std::{fs, path::Path};

use super::Result;

pub fn install(
    package: &[u8],
    name: &str,
    temp: &Path,
    args: impl IntoIterator<Item = Vec<u16>>,
    open: impl FnOnce(&Path, &[u16]) -> Result<()>,
) -> Result<()> {
    if !package.starts_with(b"MZ") {
        return Err("the package isn't an installer".into());
    }
    let dir = tempfile::Builder::new()
        .prefix(&format!("{name}-updater-"))
        .tempdir_in(temp)?;
    let installer = dir.path().join(format!("{name}-installer.exe"));
    fs::write(&installer, package)?;
    open(&installer, &parameters(args))?;
    // It runs from there
    let _ = dir.keep();

    Ok(())
}

/// What the installer gets: to show only its progress, to update, and to open Conduit again with `args`
fn parameters(args: impl IntoIterator<Item = Vec<u16>>) -> Vec<u16> {
    let mut parameters: Vec<u16> = "/P /UPDATE /R /ARGS".encode_utf16().collect();
    for arg in args {
        parameters.push(b' '.into());
        parameters.extend(escape(&arg));
    }

    parameters
}

/// As the standard library does, but `/` gets quotes too, or NSIS would take it for the start of a parameter of its own
fn escape(arg: &[u16]) -> Vec<u16> {
    const QUOTE: u16 = b'"' as u16;
    const BACKSLASH: u16 = b'\\' as u16;
    let is_quoted = arg.is_empty() || arg.iter().any(|unit| b" \t/".map(u16::from).contains(unit));
    let mut escaped = Vec::new();
    if is_quoted {
        escaped.push(QUOTE);
    }
    let mut backslashes = 0;
    for &unit in arg {
        if unit == BACKSLASH {
            backslashes += 1;
        } else {
            if unit == QUOTE {
                escaped.extend(std::iter::repeat_n(BACKSLASH, backslashes + 1));
            }
            backslashes = 0;
        }
        escaped.push(unit);
    }
    if is_quoted {
        escaped.extend(std::iter::repeat_n(BACKSLASH, backslashes));
        escaped.push(QUOTE);
    }

    escaped
}

/// Conduit's own arguments
#[cfg(windows)]
pub fn args() -> impl Iterator<Item = Vec<u16>> {
    use std::os::windows::ffi::OsStrExt;

    std::env::args_os()
        .skip(1)
        .map(|arg| arg.encode_wide().collect())
}

/// Opens it as the Explorer would
#[cfg(windows)]
pub fn open(installer: &Path, parameters: &[u16]) -> Result<()> {
    use std::{os::windows::ffi::OsStrExt, ptr::null};
    use windows_sys::{
        w,
        Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOW},
    };

    let file: Vec<u16> = installer.as_os_str().encode_wide().chain([0]).collect();
    let parameters = [parameters, &[0]].concat();
    // SAFETY: the strings end in a NUL and outlive the call, and the other pointers may be null
    let opened = unsafe {
        let (file, parameters) = (file.as_ptr(), parameters.as_ptr());
        ShellExecuteW(
            std::ptr::null_mut(),
            w!("open"),
            file,
            parameters,
            null(),
            SW_SHOW,
        )
    };
    // It says so with a number up to 32, not with `GetLastError`
    match opened as isize {
        error @ ..=32 => Err(format!("ShellExecuteW failed with {error}").into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::updater::testing::{SETUP, VERSION};

    const NAME: &str = "Shoma Conduit-9.9.9";

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().collect()
    }

    fn parameters_of(args: &[&str]) -> String {
        String::from_utf16(&parameters(args.iter().map(|arg| wide(arg)))).unwrap()
    }

    #[test]
    fn the_installer_opens_conduit_again_as_it_was() {
        assert_eq!(parameters_of(&[]), "/P /UPDATE /R /ARGS");
        assert_eq!(
            parameters_of(&["--nsh", "--loom-web-url", "http://localhost:5176"]),
            r#"/P /UPDATE /R /ARGS --nsh --loom-web-url "http://localhost:5176""#
        );
        // The plugin's own cases
        for (arg, expected) in [
            ("something", "something"),
            ("--flag", "--flag"),
            ("--empty=", "--empty="),
            ("--arg=value", "--arg=value"),
            ("some space", r#""some space""#),
            ("--arg value", r#""--arg value""#),
            ("--arg=unwrapped space", r#""--arg=unwrapped space""#),
            (r#"--arg="wrapped""#, r#"--arg=\"wrapped\""#),
            (r#"--arg="wrapped space""#, r#""--arg=\"wrapped space\"""#),
            (
                r#"--arg=midword"wrapped space""#,
                r#""--arg=midword\"wrapped space\"""#,
            ),
            ("", r#""""#),
            // And the ones a path has
            (r"C:\dir\", r"C:\dir\"),
            (r"C:\a dir\", r#""C:\a dir\\""#),
            (r#"a\"b"#, r#"a\\\"b"#),
            ("/D=C:\\other", r#""/D=C:\other""#),
        ] {
            assert_eq!(
                parameters_of(&[arg]),
                format!("/P /UPDATE /R /ARGS {expected}")
            );
        }
        // Not even text
        let unpaired = [0xD800];
        assert_eq!(parameters([unpaired.into()]).last(), Some(&0xD800));
    }

    #[test]
    fn the_installer_stays_only_if_it_opened() {
        let temp = tempfile::tempdir().unwrap();
        let opened = |result: Result<()>| {
            let mut seen = None;
            let installed = install(
                SETUP.bytes,
                NAME,
                temp.path(),
                [wide("--nsh")],
                |installer, parameters| {
                    assert_eq!(fs::read(installer).unwrap(), SETUP.bytes);
                    assert_eq!(parameters, wide("/P /UPDATE /R /ARGS --nsh"));
                    seen = Some(installer.to_owned());
                    result
                },
            );
            (installed, seen.unwrap())
        };
        let dir = |installer: &PathBuf| installer.parent().unwrap().to_owned();

        let (installed, installer) = opened(Ok(()));
        installed.unwrap();
        assert!(NAME.ends_with(VERSION));
        let name = installer.file_name().unwrap();
        assert_eq!(name, "Shoma Conduit-9.9.9-installer.exe");
        assert_eq!(fs::read(&installer).unwrap(), SETUP.bytes);
        assert_eq!(dir(&installer).parent(), Some(temp.path()));

        let (failed, installer) = opened(Err("synthetic: it can't".into()));
        assert_eq!(failed.unwrap_err().to_string(), "synthetic: it can't");
        assert!(!dir(&installer).exists());
    }

    #[test]
    fn what_isnt_an_installer_never_opens() {
        let temp = tempfile::tempdir().unwrap();
        for package in [&b""[..], b"M", b"PK\x03\x04", b"\x1f\x8b"] {
            let open = |_: &Path, _: &[u16]| panic!("it opened");
            assert!(install(package, NAME, temp.path(), [], open).is_err());
        }
    }

    /// The system's own answer, without anything to run
    #[cfg(windows)]
    #[test]
    fn the_system_says_when_it_cant_open_it() {
        let dir = tempfile::tempdir().unwrap();
        let failed = open(&dir.path().join("missing.exe"), &wide("/P")).unwrap_err();
        assert_eq!(failed.to_string(), "ShellExecuteW failed with 2");
        assert_eq!(args().count(), std::env::args_os().count() - 1);
    }
}
