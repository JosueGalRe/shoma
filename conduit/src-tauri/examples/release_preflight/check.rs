use std::{fs, path::Path};

use semver::Version;

use crate::updater::{Manifest, Result, Update, Updater};

/// Fails unless `updater` would take each package in `dir`, by every name the clients look for it, as the version of
/// `tag`, which must also be its own. Their addresses and `.sig` files are for `scripts/release-conduit-utils.ts`.
pub fn check(updater: &Updater, tag: &str, dir: &Path) -> Result<()> {
    let version = tag
        .strip_prefix("conduit-v")
        .ok_or("the tag isn't `conduit-v` and a version")?;
    let version = Version::parse(version)?;
    let own = &updater.config.version;
    if *own != version {
        return Err(format!("this Conduit is {own}").into());
    }

    let read = |name: &str| fs::read(dir.join(name)).map_err(|error| format!("{name}: {error}"));
    let manifest: Manifest = serde_json::from_slice(&read("latest.json")?)
        .map_err(|error| format!("latest.json: {error}"))?;
    let (published, date) = manifest
        .release()
        .map_err(|error| format!("latest.json: {error}"))?;
    if published != version {
        return Err(format!("latest.json is for {published}").into());
    }

    for (file, names) in [
        (
            "Shoma.Conduit_aarch64.app.tar.gz".to_string(),
            ["darwin-aarch64-app", "darwin-aarch64"],
        ),
        (
            format!("Shoma.Conduit_{version}_x64-setup.exe"),
            ["windows-x86_64-nsis", "windows-x86_64"],
        ),
    ] {
        let bytes = read(&file)?;
        for name in names {
            let package = manifest.platforms.get(name);
            let package = package.ok_or_else(|| format!("latest.json has no {name}"))?;
            let update = Update {
                version: version.clone(),
                date,
                notes: None,
                package: package.clone(),
            };
            updater
                .verify(&update, &bytes)
                .map_err(|error| format!("{file} as {name}: {error}"))?;
        }
    }

    Ok(())
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use serde_json::{json, Value};

    use super::*;
    use crate::updater::testing::{app, encoded, SETUP, UNVERSIONED, VERSION};

    const TAG: &str = "conduit-v9.9.9";
    const MAC: &str = "Shoma.Conduit_aarch64.app.tar.gz";
    const WINDOWS: &str = "Shoma.Conduit_9.9.9_x64-setup.exe";
    const NAMES: [&str; 4] = [
        "darwin-aarch64-app",
        "darwin-aarch64",
        "windows-x86_64-nsis",
        "windows-x86_64",
    ];

    fn latest() -> Value {
        let package = |file, signature| {
            let url = format!("https://example.com/{file}");
            json!({ "signature": encoded(signature), "url": url })
        };
        let (mac, windows) = (
            package(MAC, app().signature),
            package(WINDOWS, SETUP.signature),
        );
        json!({
            "version": VERSION,
            "notes": "synthetic",
            "pub_date": "2026-12-22T22:24:00.000Z",
            "platforms": {
                NAMES[0]: mac, NAMES[1]: mac, NAMES[2]: windows, NAMES[3]: windows,
            },
        })
    }

    /// A finished release, with `change` made to its directory
    fn release(change: impl FnOnce(&Path)) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(MAC), app().bytes).unwrap();
        fs::write(dir.path().join(WINDOWS), SETUP.bytes).unwrap();
        fs::write(dir.path().join("latest.json"), latest().to_string()).unwrap();
        change(dir.path());

        dir
    }

    /// Conduit 9.9.9 with the key of the tests
    fn updater() -> Updater {
        let mut updater = Updater::on("https://example.com");
        updater.config.version = VERSION.parse().unwrap();

        updater
    }

    fn error(change: impl FnOnce(&Path)) -> String {
        let dir = release(change);

        check(&updater(), TAG, dir.path()).unwrap_err().to_string()
    }

    fn error_with(manifest: impl std::fmt::Display) -> String {
        error(|dir| fs::write(dir.join("latest.json"), manifest.to_string()).unwrap())
    }

    #[test]
    fn a_release_the_updater_takes_passes() {
        check(&updater(), TAG, release(|_| ()).path()).unwrap();

        let mut named = latest();
        let version = named.as_object_mut().unwrap().remove("version").unwrap();
        named["name"] = version;
        let named = release(|dir| fs::write(dir.join("latest.json"), named.to_string()).unwrap());
        check(&updater(), TAG, named.path()).unwrap();
    }

    #[test]
    fn conduits_own_key_refuses_what_another_one_signed() {
        let mut own = Updater::new().unwrap();
        own.config.version = VERSION.parse().unwrap();
        let failed = check(&own, TAG, release(|_| ()).path()).unwrap_err();
        let expected = format!("{MAC} as {}: ", NAMES[0]);
        assert!(failed.to_string().starts_with(&expected), "{failed}");
        assert!(failed.to_string().contains("different key"), "{failed}");
    }

    #[test]
    fn each_file_has_to_be_there() {
        for file in [MAC, WINDOWS, "latest.json"] {
            let failed = error(|dir| fs::remove_file(dir.join(file)).unwrap());
            assert!(failed.starts_with(&format!("{file}: ")), "{failed}");
        }
    }

    #[test]
    fn one_changed_byte_in_either_package_fails() {
        for file in [MAC, WINDOWS] {
            let failed = error(|dir| {
                let mut bytes = fs::read(dir.join(file)).unwrap();
                *bytes.last_mut().unwrap() ^= 1;
                fs::write(dir.join(file), bytes).unwrap();
            });
            assert!(failed.starts_with(&format!("{file} as ")), "{failed}");
            assert!(failed.contains("verification failed"), "{failed}");
        }
    }

    #[test]
    fn each_of_the_four_names_needs_its_own_right_signature() {
        for (index, name) in NAMES.into_iter().enumerate() {
            let other = [SETUP.signature, app().signature][index / 2];
            let mut manifest = latest();
            manifest["platforms"][name]["signature"] = json!(encoded(other));
            let crossed = error_with(&manifest);
            assert!(crossed.contains(&format!(" as {name}: ")), "{crossed}");

            for signature in ["", "not one"] {
                manifest["platforms"][name]["signature"] = json!(signature);
                let failed = error_with(&manifest);
                assert!(failed.contains(&format!(" as {name}: ")), "{failed}");
            }

            let platforms = manifest["platforms"].as_object_mut().unwrap();
            platforms.remove(name);
            let failed = error_with(&manifest);
            assert_eq!(failed, format!("latest.json has no {name}"));
        }
    }

    #[test]
    fn a_signature_without_a_version_fails() {
        for name in &NAMES[2..] {
            let mut manifest = latest();
            manifest["platforms"][name]["signature"] = json!(encoded(UNVERSIONED.signature));
            let failed = error_with(manifest);
            assert!(failed.contains("for no version"), "{failed}");
        }
    }

    /// The tag, Conduit, `latest.json` and the signatures, each with another version than the rest
    #[test]
    fn every_version_has_to_be_the_same() {
        let dir = release(|_| ());
        let failed = |updater: &Updater, tag| check(updater, tag, dir.path()).unwrap_err();
        for tag in ["conduit-v9.9.10", "conduit-v9.9.9-beta.1"] {
            assert_eq!(failed(&updater(), tag).to_string(), "this Conduit is 9.9.9");
        }
        for tag in ["", "9.9.9", "v9.9.9", "conduit-v", "conduit-vv9.9.9"] {
            check(&updater(), tag, dir.path()).expect_err(tag);
        }

        let mut newer = updater();
        newer.config.version = Version::new(9, 9, 10);
        assert_eq!(failed(&newer, TAG).to_string(), "this Conduit is 9.9.10");

        let mut manifest = latest();
        manifest["version"] = json!("9.9.10");
        assert_eq!(error_with(&manifest), "latest.json is for 9.9.10");

        // Everything is for 9.9.10 but what was signed
        fs::write(dir.path().join("latest.json"), manifest.to_string()).unwrap();
        let signed = failed(&newer, "conduit-v9.9.10").to_string();
        assert!(signed.contains("is for 9.9.9, not 9.9.10"), "{signed}");
    }

    #[test]
    fn a_latest_json_the_updater_cant_read_fails() {
        let raw = latest().to_string();
        let twice = |field: &str| raw.replacen('{', &format!("{{{field},"), 1);
        for (what, raw) in [
            ("version twice", twice(r#""version":"9.9.9""#)),
            ("version and name", twice(r#""name":"9.9.9""#)),
            ("notes twice", twice(r#""notes":"synthetic""#)),
            ("platforms twice", twice(r#""platforms":{}"#)),
            ("cut", raw[..raw.len() - 1].to_string()),
            ("something after it", format!("{raw}{{}}")),
            ("a byte order mark", format!("\u{feff}{raw}")),
            ("nothing", String::new()),
        ] {
            let failed = error_with(raw);
            assert!(failed.starts_with("latest.json: "), "{what}: {failed}");
        }
        for (key, value) in [
            ("version", Value::Null),
            ("version", json!("latest")),
            ("notes", json!([])),
            ("pub_date", json!("yesterday")),
            ("platforms", Value::Null),
            (
                "platforms",
                json!({ "other": { "url": "https://example.com" } }),
            ),
        ] {
            let mut manifest = latest();
            manifest[key] = value.clone();
            let failed = error_with(manifest);
            assert!(
                failed.starts_with("latest.json: "),
                "{key} {value}: {failed}"
            );
        }
    }
}
