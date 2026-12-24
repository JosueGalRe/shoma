//! What the user chose that outlives Conduit: the language, and the version of an update left for later.
//!
//! The webview keeps its own copy in `localStorage`, which was the only one before this file. Each choice has the moment
//! it was made, so the newest one counts wherever it comes from, whenever it arrives.

use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard, PoisonError},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::persistence::replace_file;

const LANGUAGES: [&str; 2] = ["en", "es"];
const CHOSEN_AT: &str = "chosenAt";
/// The webview has no exact integers from here on
const MAX_AT: u64 = 1 << 53;

#[derive(Debug, thiserror::Error)]
pub enum PreferencesError {
    #[error("there's no place for the preferences")]
    NoPlace,
    #[error("failed to read or store the preferences: {0}")]
    Io(#[from] std::io::Error),
    #[error("{0:?} doesn't take that value")]
    Invalid(Preference),
}

pub type Result<T> = std::result::Result<T, PreferencesError>;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Preference {
    Language,
    DismissedVersion,
}

impl Preference {
    const ALL: [Self; 2] = [Self::Language, Self::DismissedVersion];

    fn key(self) -> &'static str {
        match self {
            Self::Language => "language",
            Self::DismissedVersion => "dismissedVersion",
        }
    }

    fn accepts(self, value: &str) -> bool {
        match self {
            Self::Language => LANGUAGES.contains(&value),
            Self::DismissedVersion => {
                value.starts_with(|first: char| first.is_ascii_digit())
                    && value
                        .chars()
                        .all(|char| char.is_ascii_alphanumeric() || ".-+".contains(char))
            }
        }
    }

    /// Its choice in the file, unless it's none it takes
    fn stored(self, file: &Map<String, Value>) -> Option<Choice> {
        let value = file.get(self.key())?.as_str()?;
        let at = file.get(CHOSEN_AT).and_then(|at| at[self.key()].as_u64());

        self.accepts(value).then(|| Choice {
            value: value.into(),
            at: at.filter(|at| *at < MAX_AT).unwrap_or_default(),
        })
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Choice {
    pub value: String,
    /// In milliseconds since 1970, and always after the choice it replaced. 0 if nobody wrote it down.
    pub at: u64,
}

/// Only what the user chose: `None` stands for the system's language, and for no version
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    pub language: Option<Choice>,
    pub dismissed_version: Option<Choice>,
}

impl Preferences {
    fn choice(&mut self, preference: Preference) -> &mut Option<Choice> {
        match preference {
            Preference::Language => &mut self.language,
            Preference::DismissedVersion => &mut self.dismissed_version,
        }
    }
}

/// The file with the preferences
pub struct PreferencesFile {
    path: Option<PathBuf>,
    /// The newest choices, which count until Conduit ends even if they couldn't be stored. Held for each use of the file.
    newest: Mutex<Preferences>,
}

impl PreferencesFile {
    pub fn new(path: Option<PathBuf>) -> Self {
        Self {
            path,
            newest: Mutex::default(),
        }
    }

    pub fn read(&self) -> Preferences {
        let mut newest = self.newest();
        if let Err(error) = self.load(&mut newest) {
            tracing::error!(%error, "failed to read the preferences");
        }

        newest.clone()
    }

    /// Takes what the user chooses now. It counts even if this fails to store it.
    pub fn choose(&self, preference: Preference, value: &str) -> Result<()> {
        if !preference.accepts(value) {
            return Err(PreferencesError::Invalid(preference));
        }
        let mut newest = self.newest();
        let file = self.load(&mut newest);
        let choice = newest.choice(preference);
        let next = choice.as_ref().map_or(0, |last| last.at.saturating_add(1));
        *choice = Some(Choice {
            value: value.into(),
            at: next.max(now()),
        });

        self.store(&mut newest, file?)
    }

    /// Takes what is newer in the webview's copy, and gives what counts after that
    pub fn import(&self, mut webview: Preferences) -> Preferences {
        let mut newest = self.newest();
        let file = self.load(&mut newest);
        for preference in Preference::ALL {
            let choice = newest.choice(preference);
            let known = choice.as_ref().map(|known| known.at);
            let copy = webview.choice(preference).take();
            if let Some(copy) = copy.filter(|copy| preference.accepts(&copy.value)) {
                if known.is_none_or(|known| copy.at > known) {
                    *choice = Some(copy);
                }
            }
        }
        if let Err(error) = file.and_then(|file| self.store(&mut newest, file)) {
            tracing::error!(%error, "failed to store the webview's preferences");
        }

        newest.clone()
    }

    fn newest(&self) -> MutexGuard<'_, Preferences> {
        self.newest.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn path(&self) -> Result<&Path> {
        self.path.as_deref().ok_or(PreferencesError::NoPlace)
    }

    /// Takes the file's choices, unless `newest` has a newer one. Gives all that the file has, what this Conduit doesn't
    /// know included. Any error leaves it as it is.
    fn load(&self, newest: &mut Preferences) -> Result<Map<String, Value>> {
        let path = self.path()?;
        let contents = match fs::read(path) {
            Ok(contents) => contents,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Map::new()),
            Err(error) => return Err(error.into()),
        };
        let Ok(file) = serde_json::from_slice(&contents) else {
            // Out of the way of the next change, which would write over it, and of any other damaged one
            let kept = format!("damaged-{}", uuid::Uuid::new_v4());
            fs::rename(path, path.with_extension(kept))?;
            tracing::error!("the preferences were damaged, and start again");

            return Ok(Map::new());
        };
        for preference in Preference::ALL {
            let choice = newest.choice(preference);
            let known = choice.as_ref().map(|known| known.at);
            if let Some(stored) = preference.stored(&file) {
                if known.is_none_or(|known| stored.at >= known) {
                    *choice = Some(stored);
                }
            }
        }

        Ok(file)
    }

    /// Writes `newest` over what `file` has, if it's something else
    fn store(&self, newest: &mut Preferences, mut file: Map<String, Value>) -> Result<()> {
        let path = self.path()?;
        let mut is_same = true;
        for preference in Preference::ALL {
            let choice = newest.choice(preference);
            if let Some(Choice { value, at }) = choice
                .as_ref()
                .filter(|choice| preference.stored(&file).as_ref() != Some(choice))
            {
                let mut chosen_at = file
                    .get(CHOSEN_AT)
                    .and_then(Value::as_object)
                    .cloned()
                    .unwrap_or_default();
                chosen_at.insert(preference.key().into(), json!(at));
                file.insert(preference.key().into(), json!(value));
                file.insert(CHOSEN_AT.into(), json!(chosen_at));
                is_same = false;
            }
        }
        if is_same {
            return Ok(());
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }

        Ok(replace_file(path, json!(file).to_string().as_bytes())?)
    }
}

fn now() -> u64 {
    let now = SystemTime::now().duration_since(UNIX_EPOCH);

    now.map_or(0, |now| u64::try_from(now.as_millis()).unwrap_or(u64::MAX))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A directory of its own, which has only what each test puts there
    struct Dir(PathBuf);

    impl Dir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("conduit-test-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn with(contents: impl AsRef<[u8]>) -> Self {
            let dir = Self::new();
            fs::write(dir.path(), contents).unwrap();
            dir
        }

        fn path(&self) -> PathBuf {
            self.0.join("preferences.json")
        }

        /// As Conduit starts
        fn start(&self) -> PreferencesFile {
            PreferencesFile::new(Some(self.path()))
        }

        /// Nothing can be stored until `unblock`
        fn block(&self) {
            fs::create_dir_all(self.0.join("preferences.tmp/kept")).unwrap();
        }

        fn unblock(&self) {
            fs::remove_dir_all(self.0.join("preferences.tmp")).unwrap();
        }

        fn names(&self) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(&self.0)
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// The webview's copy, chosen at `at`
    fn copy(language: Option<&str>, dismissed_version: Option<&str>, at: u64) -> Preferences {
        let choice = |value: Option<&str>| {
            value.map(|value| Choice {
                value: value.into(),
                at,
            })
        };

        Preferences {
            language: choice(language),
            dismissed_version: choice(dismissed_version),
        }
    }

    fn values(preferences: &Preferences) -> (Option<&str>, Option<&str>) {
        fn value(choice: &Option<Choice>) -> Option<&str> {
            choice.as_ref().map(|choice| choice.value.as_str())
        }

        (
            value(&preferences.language),
            value(&preferences.dismissed_version),
        )
    }

    fn read_json(path: &Path) -> Value {
        serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
    }

    #[test]
    fn without_a_file_nothing_is_chosen_and_nothing_is_stored() {
        let dir = Dir::new();
        let file = dir.start();

        assert_eq!(file.read(), Preferences::default());
        // The webview has nothing of its own either, as when it speaks the system's language
        assert_eq!(file.import(Preferences::default()), Preferences::default());
        assert!(dir.names().is_empty());
    }

    #[test]
    fn each_preference_is_stored_without_the_other_and_outlives_conduit() {
        let dir = Dir::new();
        dir.start().choose(Preference::Language, "es").unwrap();
        assert_eq!(values(&dir.start().read()), (Some("es"), None));
        dir.start()
            .choose(Preference::DismissedVersion, "0.3.1")
            .unwrap();
        dir.start().choose(Preference::Language, "en").unwrap();

        assert_eq!(values(&dir.start().read()), (Some("en"), Some("0.3.1")));
        assert_eq!(dir.names(), ["preferences.json"]);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(dir.path()).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }

    #[test]
    fn only_values_conduit_knows_come_in() {
        let dir = Dir::new();
        let file = dir.start();
        for language in ["", "fr", "ES", "es-SV", "null"] {
            assert!(file.choose(Preference::Language, language).is_err());
            let imported = file.import(copy(Some(language), None, 1));
            assert_eq!(imported, Preferences::default());
        }
        for version in ["", "later", "v0.3.1", "0.3.1 ", "0.3.1\n"] {
            assert!(file.choose(Preference::DismissedVersion, version).is_err());
            let imported = file.import(copy(None, Some(version), 1));
            assert_eq!(imported, Preferences::default());
        }
        assert!(dir.names().is_empty());

        // The other one still does
        let version = Some("10.20.30-beta.1+build");
        let imported = file.import(copy(Some("fr"), version, 1));
        assert_eq!(values(&imported), (None, version));
    }

    #[test]
    fn a_file_with_only_part_of_it_right_keeps_that_part() {
        for (contents, language, version) in [
            (r#"{"language":"es"}"#, Some("es"), None),
            (r#"{"dismissedVersion":"0.3.1"}"#, None, Some("0.3.1")),
            (
                r#"{"language":7,"dismissedVersion":"0.3.1","chosenAt":[]}"#,
                None,
                Some("0.3.1"),
            ),
            (
                r#"{"language":"es","chosenAt":{"language":"noon"}}"#,
                Some("es"),
                None,
            ),
            (
                r#"{"language":"es","chosenAt":{"language":18446744073709551615}}"#,
                Some("es"),
                None,
            ),
            (r#"{"language":"fr","dismissedVersion":null}"#, None, None),
        ] {
            let dir = Dir::with(contents);
            let read = dir.start().read();
            assert_eq!(values(&read), (language, version), "{contents}");
            assert!(read.language.is_none_or(|language| language.at == 0));
            // Which the next change keeps too
            dir.start().choose(Preference::Language, "en").unwrap();
            let read = dir.start().read();
            assert_eq!(values(&read), (Some("en"), version), "{contents}");
        }

        let dir = Dir::with(r#"{"language":"es","theme":"dark"}"#);
        dir.start().choose(Preference::Language, "en").unwrap();
        assert_eq!(read_json(&dir.path())["theme"], "dark");
    }

    #[test]
    fn a_damaged_file_counts_as_none_and_each_one_is_kept() {
        let dir = Dir::new();
        let damaged = [&b""[..], b"{\"language\":\"es", b"[]", b"null", b"\xff\xfe"];
        for contents in damaged {
            fs::write(dir.path(), contents).unwrap();
            assert_eq!(dir.start().read(), Preferences::default());
            assert!(!dir.path().exists());
        }
        let mut kept: Vec<_> = dir
            .names()
            .iter()
            .map(|name| fs::read(dir.0.join(name)).unwrap())
            .collect();
        kept.sort();
        let mut expected = damaged.map(<[u8]>::to_vec);
        expected.sort();
        assert_eq!(kept, expected);

        // What this run knows is stored again, and the damaged one still stays
        let file = dir.start();
        file.import(copy(Some("es"), Some("0.3.1"), 1));
        fs::write(dir.path(), "damaged again").unwrap();
        file.choose(Preference::Language, "en").unwrap();
        assert_eq!(values(&dir.start().read()), (Some("en"), Some("0.3.1")));
        assert_eq!(dir.names().len(), damaged.len() + 2);
    }

    #[test]
    fn what_cannot_be_read_is_left_as_it_was_and_the_choices_still_count() {
        let dir = Dir::new();
        fs::create_dir_all(dir.path().join("kept")).unwrap();
        for file in [dir.start(), PreferencesFile::new(None)] {
            assert_eq!(file.read(), Preferences::default());
            assert!(file.choose(Preference::Language, "en").is_err());
            let imported = file.import(copy(Some("es"), Some("0.3.2"), 1));
            assert_eq!(values(&imported), (Some("en"), Some("0.3.2")));
            assert_eq!(file.read(), imported);
        }
        assert!(dir.path().join("kept").exists());
        assert_eq!(dir.names(), ["preferences.json"]);

        // Once it can be read, what is newer there counts, and the rest is stored
        let file = dir.start();
        file.import(copy(Some("es"), Some("0.3.2"), 5));
        fs::remove_dir_all(dir.path()).unwrap();
        let stored = r#"{"language":"en","dismissedVersion":"0.3.1","chosenAt":{"language":6,"dismissedVersion":4}}"#;
        fs::write(dir.path(), stored).unwrap();
        assert_eq!(values(&file.read()), (Some("en"), Some("0.3.2")));
        file.import(Preferences::default());
        assert_eq!(values(&dir.start().read()), (Some("en"), Some("0.3.2")));
    }

    #[test]
    fn what_cannot_be_stored_counts_until_conduit_ends_and_goes_with_the_next_that_can() {
        let stored = r#"{"language":"es","chosenAt":{"language":5}}"#;
        let dir = Dir::with(stored);
        fs::write(dir.0.join("token"), "someone's").unwrap();
        dir.block();
        let file = dir.start();
        assert!(file.choose(Preference::Language, "en").is_err());
        assert_eq!(values(&file.read()), (Some("en"), None));

        // The webview's old language changes nothing, and its version comes in
        let imported = file.import(copy(Some("es"), Some("0.3.1"), 5));
        assert_eq!(values(&imported), (Some("en"), Some("0.3.1")));
        assert_eq!(file.read(), imported);
        assert_eq!(fs::read_to_string(dir.path()).unwrap(), stored);
        assert_eq!(values(&dir.start().read()), (Some("es"), None));

        dir.unblock();
        file.choose(Preference::DismissedVersion, "0.3.2").unwrap();
        assert_eq!(values(&dir.start().read()), (Some("en"), Some("0.3.2")));
        assert_eq!(dir.names(), ["preferences.json", "token"]);
        let token = fs::read_to_string(dir.0.join("token")).unwrap();
        assert_eq!(token, "someone's");
    }

    /// The webview takes the file's choices as it starts, and what the user chose there after that never arrived
    #[test]
    fn a_choice_the_webview_could_not_share_comes_in_later_and_an_old_copy_does_not() {
        let webview = |preference, value: Option<&str>, at| match preference {
            Preference::Language => copy(value, None, at),
            Preference::DismissedVersion => copy(None, value, at),
        };
        for (preference, old, new) in [
            (Preference::Language, "es", "en"),
            (Preference::DismissedVersion, "0.3.1", "0.3.2"),
        ] {
            let is = |preferences: Preferences, value| {
                assert_eq!(
                    values(&preferences),
                    values(&webview(preference, Some(value), 0))
                );
            };
            let dir = Dir::new();
            // From before anyone wrote down when it was chosen
            is(dir.start().import(webview(preference, Some(old), 0)), old);
            dir.start().choose(preference, new).unwrap();
            let mut chosen = dir.start().read();
            let at = chosen.choice(preference).clone().unwrap().at;
            is(dir.start().import(webview(preference, Some(old), 0)), new);

            // The copy is up to date, which is no choice, and then the user goes back to the old one
            dir.block();
            let file = dir.start();
            is(file.import(webview(preference, Some(new), at)), new);
            is(file.import(webview(preference, Some(old), at + 1)), old);
            dir.unblock();
            is(dir.start().read(), new);

            // Chosen in the native window before that copy arrives, or even without it
            let native = Dir::new();
            fs::copy(dir.path(), native.path()).unwrap();
            let file = native.start();
            file.choose(preference, old).unwrap();
            file.choose(preference, new).unwrap();
            let late = webview(preference, Some(old), at + 1);
            is(file.import(late.clone()), new);
            is(native.start().import(late.clone()), new);

            is(dir.start().import(late), old);
            is(dir.start().read(), old);
        }
    }

    /// The clock went back, or the last choice was made with a wrong one
    #[test]
    fn a_choice_is_newer_than_the_one_it_replaces_whatever_the_clock_says() {
        let future = now() + 1_000_000_000;
        let dir = Dir::new();
        dir.start().import(copy(Some("es"), None, future));
        dir.start().choose(Preference::Language, "en").unwrap();
        let imported = dir.start().import(copy(Some("es"), None, future));
        assert_eq!(imported, copy(Some("en"), None, future + 1));

        // Nobody knows which is newer
        let dir = Dir::with(r#"{"language":"en"}"#);
        let imported = dir.start().import(copy(Some("es"), None, 0));
        assert_eq!(imported, copy(Some("en"), None, 0));
    }

    #[test]
    fn nothing_new_writes_nothing() {
        let dir = Dir::new();
        let webview = copy(Some("es"), Some("0.3.1"), 5);
        assert_eq!(dir.start().import(webview.clone()), webview);
        let stored = fs::metadata(dir.path()).unwrap().modified().unwrap();
        assert_eq!(dir.start().import(webview.clone()), webview);
        let after = fs::metadata(dir.path()).unwrap().modified().unwrap();
        assert_eq!(after, stored);
    }

    #[test]
    fn changes_at_once_lose_nothing() {
        let dir = Dir::new();
        let file = dir.start();
        for round in 0..30 {
            let version = format!("0.3.{round}");
            let language = LANGUAGES[round % 2];
            std::thread::scope(|scope| {
                scope.spawn(|| file.choose(Preference::Language, language).unwrap());
                scope.spawn(|| file.choose(Preference::DismissedVersion, &version).unwrap());
                scope.spawn(|| file.import(copy(Some("es"), Some("0.2.0"), 1)));
                scope.spawn(|| file.read());
            });
            let chosen = (Some(language), Some(version.as_str()));
            assert_eq!(values(&dir.start().read()), chosen);
        }
    }
}
