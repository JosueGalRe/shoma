//! The native window's updates: finds them, and downloads, verifies and installs the one the user accepts.

use std::{
    future::Future,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime};

use crate::{
    approvals::{Approvals, Closed},
    native,
    preferences::{Preference, PreferencesFile},
    updater::{self, Update, Updater},
};

const CHECK_TIMEOUT: Duration = Duration::from_secs(30);

pub use updater::Result;

/// What the user is told of a version
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Release {
    pub version: String,
    /// Unix time
    pub date: Option<i64>,
    pub notes: Option<String>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Failure {
    /// The updater would replace something else than Conduit's app
    NotInstalled,
    /// The version is no longer published
    Gone,
    Download,
    Install,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "stage", rename_all = "camelCase")]
pub enum Stage {
    Offered,
    /// `percent` is `None` while nobody knows it: before the first bytes, or without a size from the server
    Downloading {
        percent: Option<u8>,
    },
    /// Also while a device approval waits, which goes first
    Installing,
    Failed {
        failure: Failure,
    },
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Status {
    #[serde(flatten)]
    pub release: Release,
    #[serde(flatten)]
    pub stage: Stage,
}

/// What the updates need from outside: the updater, the window, the preferences and the process
pub trait System: Send + Sync + 'static {
    type Update: Send + Sync + 'static;

    fn check(&self) -> impl Future<Output = Result<Option<Self::Update>>> + Send;
    fn release(update: &Self::Update) -> Release;
    /// Gives only a package whose signature is right. `on_chunk` gets the size of each piece, and the total if known.
    fn download(
        &self,
        update: &Self::Update,
        on_chunk: impl FnMut(usize, Option<u64>) + Send,
    ) -> impl Future<Output = Result<Vec<u8>>> + Send;
    /// Fails when what an installation would replace isn't Conduit's app
    fn installable(&self) -> Result<()>;
    /// Blocks. On Windows it only opens the installer, which goes on once the process ends.
    fn install(&self, update: &Self::Update, package: &[u8]) -> Result<()>;
    /// Ends the process, and opens the new version unless the installer does. Until then nobody can ask for approval.
    fn restart(&self, closed: Closed);
    /// Waits for the devices that ask for approval, and lets no more ask
    fn close_approvals(&self) -> impl Future<Output = Closed> + Send;
    /// Tells the native window how the update goes, or that there's none
    fn show(&self, status: Option<&Status>);
    /// Whether `version` is the last one the user left for later
    fn is_dismissed(&self, version: &str) -> bool;
    fn dismiss(&self, version: &str);
}

pub struct Updates<S: System> {
    system: S,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    status: Option<Status>,
    /// Whether the version on offer is there without the user asking
    by_itself: bool,
    /// Counts the checks. One that ends after a newer one started offers nothing.
    checks: u64,
    /// The last one the user asked for, which another in the background doesn't make old
    asked: u64,
}

impl State {
    /// A newer check: what an older one finds by itself no longer counts
    fn start_check(&mut self) -> u64 {
        self.checks += 1;
        self.checks
    }

    /// Whether another version may be offered: not over a download or its failure, which wait for their own end
    fn is_free(&self) -> bool {
        matches!(
            self.status,
            None | Some(Status {
                stage: Stage::Offered,
                ..
            })
        )
    }
}

impl<S: System> Updates<S> {
    pub fn new(system: S) -> Self {
        Self {
            system,
            state: Mutex::default(),
        }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Under the lock, so the window hears of the changes in order
    fn set(&self, state: &mut State, status: Option<Status>) {
        if state.status != status {
            state.status = status;
            self.system.show(state.status.as_ref());
        }
    }

    fn set_stage(&self, release: &Release, stage: Stage) {
        let status = Status {
            release: release.clone(),
            stage,
        };
        self.set(&mut self.state(), Some(status));
    }

    fn offer(&self, state: &mut State, release: Release, by_itself: bool) {
        if state.is_free() {
            // Once the user asks for it, finding it again by itself changes nothing
            let is_same = state
                .status
                .as_ref()
                .is_some_and(|status| status.release.version == release.version);
            state.by_itself = by_itself && (state.by_itself || !is_same);
            let stage = Stage::Offered;
            self.set(state, Some(Status { release, stage }));
        }
    }

    async fn find(&self) -> Result<Option<S::Update>> {
        tokio::time::timeout(CHECK_TIMEOUT, self.system.check()).await?
    }

    /// Looks for an update without the user asking
    pub async fn check(&self) {
        let check = self.state().start_check();
        let release = match self.find().await {
            Ok(Some(update)) => S::release(&update),
            Ok(None) => return tracing::info!("no update available"),
            Err(error) => return tracing::error!(%error, "update check failed"),
        };
        tracing::info!(version = %release.version, "update available");
        let mut state = self.state();
        if state.checks == check && !self.system.is_dismissed(&release.version) {
            self.offer(&mut state, release, true);
        }
    }

    /// Another version may be the dismissed one now: if it's the one on offer, and nobody asked for it, it goes
    pub fn dismissal_changed(&self) {
        let mut state = self.state();
        let is_dismissed = match &state.status {
            Some(Status {
                release,
                stage: Stage::Offered,
            }) => state.by_itself && self.system.is_dismissed(&release.version),
            _ => false,
        };
        if is_dismissed {
            self.set(&mut state, None);
        }
    }

    /// Looks for an update because the user asks, and offers it even if it was dismissed. Gives its version.
    pub async fn check_now(&self) -> Result<Option<String>> {
        let check = {
            let mut state = self.state();
            state.asked = state.start_check();
            state.asked
        };
        let update = self
            .find()
            .await
            .inspect_err(|error| tracing::error!(%error, "update check failed"))?;
        let Some(update) = update else {
            return Ok(None);
        };
        let release = S::release(&update);
        let version = release.version.clone();
        let mut state = self.state();
        if state.asked == check {
            self.offer(&mut state, release, false);
        }

        Ok(Some(version))
    }

    /// The user leaves `version` for later
    pub fn dismiss(&self, version: &str) {
        let mut state = self.state();
        let is_over = state.status.as_ref().is_some_and(|status| {
            status.release.version == version
                && matches!(status.stage, Stage::Offered | Stage::Failed { .. })
        });
        if is_over {
            // Before it goes, or a check that ends meanwhile would offer it again
            self.system.dismiss(version);
            self.set(&mut state, None);
        }
    }

    /// The user accepts `version`: only the one on the screen, and once. It's looked for again, so what any check from
    /// before finds no longer counts.
    fn accept(&self, version: &str) -> Option<Release> {
        let mut state = self.state();
        let Status { release, stage } = state.status.clone()?;
        if release.version != version || !matches!(stage, Stage::Offered | Stage::Failed { .. }) {
            return None;
        }
        state.asked = state.start_check();
        // Nor does another version that takes its place come by itself
        state.by_itself = false;
        let stage = Stage::Downloading { percent: None };
        let status = Status {
            release: release.clone(),
            stage,
        };
        self.set(&mut state, Some(status));

        Some(release)
    }

    /// Installs `version`, which the user accepts, and restarts Conduit
    pub async fn install(self: Arc<Self>, version: &str) {
        let Some(release) = self.accept(version) else {
            return;
        };
        if let Err(failure) = self.clone().update_to(&release).await {
            self.set_stage(&release, Stage::Failed { failure });
        }
    }

    async fn update_to(self: Arc<Self>, release: &Release) -> std::result::Result<(), Failure> {
        self.system.installable().map_err(|error| {
            tracing::error!(%error, "nothing to install the update over");
            Failure::NotInstalled
        })?;
        // It may have been withdrawn since it was offered
        let update = match self.find().await {
            Ok(Some(update)) => update,
            Ok(None) => {
                tracing::error!(version = %release.version, "the update is no longer available");
                return Err(Failure::Gone);
            }
            Err(error) => {
                tracing::error!(%error, "failed to find the update again");
                return Err(Failure::Download);
            }
        };
        let found = S::release(&update);
        if found.version != release.version {
            tracing::info!(version = %found.version, "another update took the place of the accepted one");
            self.set_stage(&found, Stage::Offered);
            return Ok(());
        }

        let mut received = 0;
        let on_chunk = |size: usize, total: Option<u64>| {
            received += size as u64;
            let percent = percent(received, total);
            self.set_stage(release, Stage::Downloading { percent });
        };
        let package = self
            .system
            .download(&update, on_chunk)
            .await
            .map_err(|error| {
                tracing::error!(%error, "failed to download the update");
                Failure::Download
            })?;

        self.set_stage(release, Stage::Installing);
        let closed = self.system.close_approvals().await;
        let updates = self.clone();
        // It keeps them closed until it ends, even if nobody waits for it any longer
        let installed = tokio::task::spawn_blocking(move || {
            let installed = updates.system.install(&update, &package);
            installed.map(|()| closed)
        });
        let installed = installed.await.map_err(Into::into).and_then(|ended| ended);
        let closed = installed.map_err(|error| {
            tracing::error!(%error, "failed to install the update");
            Failure::Install
        })?;
        tracing::info!(version = %release.version, "restarting for the update");
        self.system.restart(closed);

        Ok(())
    }
}

/// Rounded down, so 100 is the whole of it. A server that sends more than it said has no total to go by.
fn percent(received: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|total| *total > 0 && received <= *total)?;

    u8::try_from(received.saturating_mul(100) / total).ok()
}

/// The answer to a check the user asked for, with the `attempt` the view gave it
pub async fn checked<S: System>(updates: &Updates<S>, attempt: &Value) -> Value {
    let checked = updates.check_now().await;

    json!({ "attempt": attempt, "failed": checked.is_err(), "version": checked.ok().flatten() })
}

/// The app's own: the updater, and what it needs from the app
pub struct App<R: Runtime> {
    app: AppHandle<R>,
    updater: Updater,
}

impl<R: Runtime> App<R> {
    pub fn new(app: AppHandle<R>) -> Result<Self> {
        let updater = Updater::new()?;

        Ok(Self { app, updater })
    }

    /// Where the system lets it ask for an administrator
    #[cfg(target_os = "macos")]
    fn run_elevated(&self, command: &str) -> Result<()> {
        let source = updater::macos::elevated_script(command);
        let (sender, ended) = std::sync::mpsc::channel();
        self.app.run_on_main_thread(move || {
            use osakit::{Language, Script};

            let mut script = Script::new_from_source(Language::AppleScript, &source);
            let ran = script.compile().map_err(|error| error.to_string());
            let ran = ran.and_then(|()| script.execute().map_err(|error| error.to_string()));
            let _ = sender.send(ran.map(drop));
        })?;

        Ok(ended.recv()??)
    }
}

impl<R: Runtime> System for App<R> {
    type Update = Update;

    async fn check(&self) -> Result<Option<Update>> {
        self.updater.check().await
    }

    fn release(update: &Update) -> Release {
        Release {
            version: update.version.to_string(),
            date: update.date.map(|date| date.unix_timestamp()),
            notes: update.notes.clone(),
        }
    }

    async fn download(
        &self,
        update: &Update,
        on_chunk: impl FnMut(usize, Option<u64>) + Send,
    ) -> Result<Vec<u8>> {
        self.updater.download(update, on_chunk).await
    }

    fn installable(&self) -> Result<()> {
        #[cfg(target_os = "macos")]
        self.updater.installed()?;

        Ok(())
    }

    #[cfg(target_os = "macos")]
    fn install(&self, update: &Update, package: &[u8]) -> Result<()> {
        let installed = || self.updater.installed();
        let elevate = |command: &str| self.run_elevated(command);

        self.updater.install(update, package, installed, elevate)
    }

    #[cfg(windows)]
    fn install(&self, update: &Update, package: &[u8]) -> Result<()> {
        use updater::windows::{args, open};

        self.updater.open_installer(update, package, args(), open)
    }

    /// With the arguments it has now, `--nsh` among them
    fn restart(&self, closed: Closed) {
        std::mem::forget(closed);
        #[cfg(target_os = "macos")]
        self.app.request_restart();
        // The installer opens it again
        #[cfg(windows)]
        std::process::exit(0);
    }

    async fn close_approvals(&self) -> Closed {
        self.app.state::<Approvals>().close().await
    }

    fn show(&self, status: Option<&Status>) {
        native::send_update(&self.app, status);
    }

    fn is_dismissed(&self, version: &str) -> bool {
        let preferences = self.app.state::<PreferencesFile>().read();

        preferences
            .dismissed_version
            .is_some_and(|dismissed| dismissed.value == version)
    }

    fn dismiss(&self, version: &str) {
        let preferences = self.app.state::<PreferencesFile>();
        if let Err(error) = preferences.choose(Preference::DismissedVersion, version) {
            tracing::error!(%error, "failed to store the dismissed version");
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    use tokio::sync::{mpsc, Notify};

    use super::*;

    const INSTALLED: Duration = Duration::from_secs(1);

    type Checked = std::result::Result<Option<&'static str>, ()>;

    #[derive(Debug, PartialEq)]
    enum Seen {
        Shown(Option<(String, Stage)>),
        Dismissed(String),
        Installed,
        Restarted,
    }

    /// Each check and download ends as its test says, in order
    struct Fake {
        checks: tokio::sync::Mutex<mpsc::UnboundedReceiver<(Duration, Checked)>>,
        chunks: Vec<(usize, Option<u64>)>,
        downloads: AtomicBool,
        installs: AtomicBool,
        is_installed: AtomicBool,
        dismissed: Mutex<Option<String>>,
        approvals: Approvals,
        installing: Notify,
        installed: AtomicUsize,
        seen: mpsc::UnboundedSender<Seen>,
    }

    impl System for Fake {
        type Update = Release;

        async fn check(&self) -> Result<Option<Release>> {
            let next = self.checks.lock().await.recv().await;
            let (after, checked) = next.expect("a check nobody expected");
            tokio::time::sleep(after).await;
            Ok(checked.map_err(|()| "synthetic: no network")?.map(release))
        }

        fn release(update: &Release) -> Release {
            update.clone()
        }

        async fn download(
            &self,
            _: &Release,
            mut on_chunk: impl FnMut(usize, Option<u64>) + Send,
        ) -> Result<Vec<u8>> {
            for (size, total) in &self.chunks {
                on_chunk(*size, *total);
            }
            if !self.downloads.load(Ordering::SeqCst) {
                return Err("synthetic: wrong signature".into());
            }

            Ok(Vec::new())
        }

        fn installable(&self) -> Result<()> {
            let is_installed = self.is_installed.load(Ordering::SeqCst);
            is_installed
                .then_some(())
                .ok_or_else(|| "synthetic: a build".into())
        }

        fn install(&self, _: &Release, _: &[u8]) -> Result<()> {
            assert!(self.approvals.pair().is_none(), "installed with them open");
            self.installed.fetch_add(1, Ordering::SeqCst);
            self.installing.notify_one();
            if !self.installs.load(Ordering::SeqCst) {
                return Err("synthetic: no permission".into());
            }
            let _ = self.seen.send(Seen::Installed);

            Ok(())
        }

        fn restart(&self, _: Closed) {
            assert!(self.approvals.pair().is_none(), "restarted with them open");
            let _ = self.seen.send(Seen::Restarted);
        }

        async fn close_approvals(&self) -> Closed {
            self.approvals.close().await
        }

        fn show(&self, status: Option<&Status>) {
            let shown = status.map(|status| (status.release.version.clone(), status.stage));
            let _ = self.seen.send(Seen::Shown(shown));
        }

        fn is_dismissed(&self, version: &str) -> bool {
            self.dismissed.lock().unwrap().as_deref() == Some(version)
        }

        fn dismiss(&self, version: &str) {
            *self.dismissed.lock().unwrap() = Some(version.into());
            let _ = self.seen.send(Seen::Dismissed(version.into()));
        }
    }

    fn release(version: &str) -> Release {
        Release {
            version: version.into(),
            date: None,
            notes: None,
        }
    }

    fn shown(version: &str, stage: Stage) -> Seen {
        Seen::Shown(Some((version.into(), stage)))
    }

    fn failed(version: &str, failure: Failure) -> Seen {
        shown(version, Stage::Failed { failure })
    }

    fn downloading(version: &str, percent: Option<u8>) -> Seen {
        shown(version, Stage::Downloading { percent })
    }

    struct Test {
        updates: Arc<Updates<Fake>>,
        checks: mpsc::UnboundedSender<(Duration, Checked)>,
        seen: mpsc::UnboundedReceiver<Seen>,
    }

    impl Test {
        fn new(chunks: &[(usize, Option<u64>)]) -> Self {
            let (checks, answers) = mpsc::unbounded_channel();
            let (sender, seen) = mpsc::unbounded_channel();
            let updates = Arc::new(Updates::new(Fake {
                checks: tokio::sync::Mutex::new(answers),
                chunks: chunks.into(),
                downloads: true.into(),
                installs: true.into(),
                is_installed: true.into(),
                dismissed: Mutex::default(),
                approvals: Approvals::default(),
                installing: Notify::new(),
                installed: AtomicUsize::default(),
                seen: sender,
            }));

            Self {
                updates,
                checks,
                seen,
            }
        }

        fn answer(&self, checked: Checked) {
            self.checks.send((Duration::ZERO, checked)).unwrap();
        }

        fn seen(&mut self) -> Vec<Seen> {
            std::iter::from_fn(|| self.seen.try_recv().ok()).collect()
        }

        /// The user looked for `version`, and has it on the screen
        async fn offer(&mut self, version: &'static str) {
            self.answer(Ok(Some(version)));
            assert_eq!(
                self.updates.check_now().await.unwrap().as_deref(),
                Some(version)
            );
            assert_eq!(self.seen(), [shown(version, Stage::Offered)]);
        }
    }

    #[tokio::test]
    async fn one_found_by_itself_is_offered_unless_that_version_was_dismissed() {
        let mut test = Test::new(&[]);
        test.answer(Ok(Some("9.9.9")));
        test.updates.check().await;
        assert_eq!(test.seen(), [shown("9.9.9", Stage::Offered)]);

        // Later: that version, once, and it doesn't come back by itself
        test.updates.dismiss("9.9.8");
        test.updates.dismiss("9.9.9");
        test.updates.dismiss("9.9.9");
        let dismissed = [Seen::Dismissed("9.9.9".into()), Seen::Shown(None)];
        assert_eq!(test.seen(), dismissed);
        test.answer(Ok(Some("9.9.9")));
        test.updates.check().await;
        assert_eq!(test.seen(), []);

        // The user who looks for it gets it, and another check by itself changes nothing
        test.offer("9.9.9").await;
        test.answer(Ok(Some("9.9.9")));
        test.updates.check().await;
        test.updates.dismissal_changed();
        assert_eq!(test.seen(), []);
        test.updates.dismiss("9.9.9");
        test.seen();

        // Another version isn't that one, and nothing else ends as an offer
        test.answer(Ok(Some("9.9.10")));
        test.updates.check().await;
        assert_eq!(test.seen(), [shown("9.9.10", Stage::Offered)]);
        test.updates.dismiss("9.9.10");
        test.seen();
        for checked in [Ok(None), Err(())] {
            test.answer(checked);
            test.updates.check().await;
            test.answer(checked);
            assert_eq!(
                test.updates.check_now().await.ok(),
                checked.ok().map(|_| None)
            );
        }
        assert_eq!(test.seen(), []);
    }

    /// The version the webview had as dismissed arrives after the first check
    #[tokio::test]
    async fn a_dismissal_that_arrives_late_takes_back_only_what_nobody_asked_for() {
        let mut test = Test::new(&[]);
        let arrives = |test: &Test, version: &str| {
            *test.updates.system.dismissed.lock().unwrap() = Some(version.into());
            test.updates.dismissal_changed();
        };
        test.answer(Ok(Some("9.9.9")));
        test.updates.check().await;
        test.seen();
        arrives(&test, "9.9.8");
        assert_eq!(test.seen(), []);
        arrives(&test, "9.9.9");
        assert_eq!(test.seen(), [Seen::Shown(None)]);

        // The user looked for it, before or after it was found by itself
        test.offer("9.9.9").await;
        test.updates.dismissal_changed();
        assert_eq!(test.seen(), []);
        arrives(&test, "9.9.8");
        test.answer(Ok(Some("9.9.9")));
        test.updates.check().await;
        arrives(&test, "9.9.9");
        assert_eq!(test.seen(), []);

        // Nor one the user already accepted
        let mut test = Test::new(&[]);
        for version in ["9.9.9", "9.9.9"] {
            test.answer(Ok(Some(version)));
        }
        test.updates.check().await;
        test.updates.system.downloads.store(false, Ordering::SeqCst);
        test.updates.clone().install("9.9.9").await;
        test.seen();
        arrives(&test, "9.9.9");
        assert_eq!(test.seen(), []);
    }

    /// Whatever the last check finds, one from before that ends later offers nothing
    #[tokio::test(start_paused = true)]
    async fn only_the_last_check_offers_what_it_finds() {
        for by_user in [true, false] {
            for newer in [Ok(None), Err(()), Ok(Some("9.9.9")), Ok(Some("9.9.10"))] {
                let mut test = Test::new(&[]);
                for (seconds, checked) in [(3, Ok(Some("9.9.8"))), (1, newer)] {
                    let after = Duration::from_secs(seconds);
                    test.checks.send((after, checked)).unwrap();
                }
                let updates = test.updates.clone();
                let checking = async {
                    if by_user {
                        let _ = updates.check_now().await;
                    } else {
                        updates.check().await;
                    }
                };
                tokio::join!(updates.check(), checking);
                let expected = newer.ok().flatten();
                let expected = expected.map(|version| shown(version, Stage::Offered));
                assert_eq!(test.seen(), Vec::from_iter(expected), "{newer:?}");
            }
        }
    }

    /// The accepted version gave way to a newer one, which nothing that was looked for before may replace
    #[tokio::test(start_paused = true)]
    async fn an_answer_from_before_accepting_offers_nothing() {
        for is_retry in [false, true] {
            // Its answer comes before the user accepts, while the version is looked for again, or after
            for (seconds, by_user) in [(1, false), (3, false), (3, true), (9, false), (9, true)] {
                let what = format!("retry {is_retry}, {seconds} s, by the user {by_user}");
                let mut test = Test::new(&[]);
                test.offer("9.9.9").await;
                let updates = test.updates.clone();
                if is_retry {
                    test.answer(Err(()));
                    updates.clone().install("9.9.9").await;
                    assert_eq!(
                        test.seen().last(),
                        Some(&failed("9.9.9", Failure::Download))
                    );
                }

                for (seconds, version) in [(seconds, "9.9.9"), (4, "10.0.0")] {
                    test.checks
                        .send((Duration::from_secs(seconds), Ok(Some(version))))
                        .unwrap();
                }
                let old = async {
                    if by_user {
                        let version = updates.check_now().await.unwrap();
                        assert_eq!(version.as_deref(), Some("9.9.9"));
                    } else {
                        updates.check().await;
                    }
                };
                let accepting = async {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    updates.clone().install("9.9.9").await;
                };
                tokio::join!(old, accepting);
                assert_eq!(
                    test.seen(),
                    [downloading("9.9.9", None), shown("10.0.0", Stage::Offered)],
                    "{what}"
                );
                assert_eq!(updates.system.installed.load(Ordering::SeqCst), 0, "{what}");

                // Only once the user accepts that one too
                test.answer(Ok(Some("10.0.0")));
                updates.clone().install("10.0.0").await;
                assert_eq!(test.seen().last(), Some(&Seen::Restarted), "{what}");
            }
        }
    }

    /// The accepted one came by itself, but the one in its place was found because the user accepted
    #[tokio::test]
    async fn the_one_in_place_of_the_accepted_one_waits_for_the_user_even_if_dismissed() {
        let mut test = Test::new(&[]);
        test.answer(Ok(Some("9.9.9")));
        test.updates.check().await;
        test.answer(Ok(Some("10.0.0")));
        test.updates.clone().install("9.9.9").await;
        assert_eq!(test.seen().last(), Some(&shown("10.0.0", Stage::Offered)));

        *test.updates.system.dismissed.lock().unwrap() = Some("10.0.0".into());
        test.updates.dismissal_changed();
        test.answer(Ok(Some("10.0.0")));
        test.updates.check().await;
        assert_eq!(test.seen(), []);
        assert_eq!(test.updates.system.installed.load(Ordering::SeqCst), 0);

        test.answer(Ok(Some("10.0.0")));
        test.updates.clone().install("10.0.0").await;
        assert_eq!(test.seen().last(), Some(&Seen::Restarted));
    }

    #[tokio::test(start_paused = true)]
    async fn a_check_nobody_answers_ends_and_an_old_one_offers_nothing() {
        let mut test = Test::new(&[]);
        test.checks
            .send((Duration::from_secs(3600), Ok(Some("9.9.9"))))
            .unwrap();
        let start = tokio::time::Instant::now();
        assert_eq!(
            checked(&test.updates, &json!(7)).await,
            json!({ "attempt": 7, "failed": true, "version": null })
        );
        assert_eq!(start.elapsed(), CHECK_TIMEOUT);

        // Three at once, the first one the last to end
        for (seconds, version) in [(9, "9.9.7"), (6, "9.9.8"), (3, "9.9.9")] {
            test.checks
                .send((Duration::from_secs(seconds), Ok(Some(version))))
                .unwrap();
        }
        let updates = &test.updates;
        let (old, by_itself, new) =
            tokio::join!(updates.check_now(), updates.check(), updates.check_now());
        assert_eq!(old.unwrap().as_deref(), Some("9.9.7"));
        let () = by_itself;
        assert_eq!(new.unwrap().as_deref(), Some("9.9.9"));
        assert_eq!(test.seen(), [shown("9.9.9", Stage::Offered)]);
    }

    #[tokio::test]
    async fn the_accepted_one_downloads_installs_and_restarts_once() {
        let mut test = Test::new(&[(1, Some(3)), (0, Some(3)), (1, Some(3)), (1, Some(3))]);
        test.updates.clone().install("9.9.9").await;
        test.offer("9.9.9").await;
        test.answer(Ok(Some("9.9.9")));
        let updates = &test.updates;
        tokio::join!(
            updates.clone().install("9.9.8"),
            updates.clone().install("9.9.9"),
            updates.clone().install("9.9.9"),
        );
        assert_eq!(
            test.seen(),
            [
                downloading("9.9.9", None),
                downloading("9.9.9", Some(33)),
                downloading("9.9.9", Some(66)),
                downloading("9.9.9", Some(100)),
                shown("9.9.9", Stage::Installing),
                Seen::Installed,
                Seen::Restarted,
            ]
        );

        // Nothing takes its place, nor sends it away
        test.updates.dismiss("9.9.9");
        test.answer(Ok(Some("10.0.0")));
        test.updates.check_now().await.unwrap();
        assert_eq!(test.seen(), []);
    }

    #[tokio::test]
    async fn each_failure_says_which_and_can_be_tried_again() {
        let mut test = Test::new(&[(5, None)]);
        test.offer("9.9.9").await;
        let install = |test: &Test| test.updates.clone().install("9.9.9");

        // Out of its app it doesn't even look for it
        test.updates
            .system
            .is_installed
            .store(false, Ordering::SeqCst);
        install(&test).await;
        assert_eq!(
            test.seen(),
            [
                downloading("9.9.9", None),
                failed("9.9.9", Failure::NotInstalled)
            ]
        );
        test.updates
            .system
            .is_installed
            .store(true, Ordering::SeqCst);
        test.answer(Ok(None));
        install(&test).await;
        assert_eq!(
            test.seen(),
            [downloading("9.9.9", None), failed("9.9.9", Failure::Gone)]
        );
        test.answer(Err(()));
        install(&test).await;
        assert_eq!(
            test.seen(),
            [
                downloading("9.9.9", None),
                failed("9.9.9", Failure::Download)
            ]
        );
        test.updates.system.downloads.store(false, Ordering::SeqCst);
        test.answer(Ok(Some("9.9.9")));
        install(&test).await;
        assert_eq!(
            test.seen(),
            [
                downloading("9.9.9", None),
                failed("9.9.9", Failure::Download)
            ]
        );
        assert_eq!(test.updates.system.installed.load(Ordering::SeqCst), 0);
        test.updates.system.downloads.store(true, Ordering::SeqCst);
        test.updates.system.installs.store(false, Ordering::SeqCst);
        test.answer(Ok(Some("9.9.9")));
        install(&test).await;
        assert_eq!(
            test.seen(),
            [
                downloading("9.9.9", None),
                shown("9.9.9", Stage::Installing),
                failed("9.9.9", Failure::Install),
            ]
        );
        let approvals = &test.updates.system.approvals;
        assert!(approvals.pair().is_some(), "nobody can ask any longer");

        // Another one came out meanwhile: the user hasn't accepted that one
        test.answer(Ok(Some("10.0.0")));
        install(&test).await;
        assert_eq!(
            test.seen(),
            [downloading("9.9.9", None), shown("10.0.0", Stage::Offered)]
        );
        test.updates.system.installs.store(true, Ordering::SeqCst);
        test.answer(Ok(Some("10.0.0")));
        test.updates.clone().install("10.0.0").await;
        assert_eq!(test.seen().last(), Some(&Seen::Restarted));
    }

    #[tokio::test(start_paused = true)]
    async fn it_installs_after_the_requests_and_refuses_the_ones_that_come_then() {
        let mut test = Test::new(&[]);
        test.offer("9.9.9").await;
        test.answer(Ok(Some("9.9.9")));
        let updates = test.updates.clone();
        let approvals = &updates.system.approvals;
        let ids = std::cell::RefCell::new(Vec::new());
        let requested = |id: &str| ids.borrow_mut().push(id.to_string());
        let answered = async {
            tokio::time::sleep(INSTALLED).await;
            assert_eq!(updates.system.installed.load(Ordering::SeqCst), 0);
            assert!(approvals.resolve(&ids.borrow()[0], true));
            // The second one still waits, until it expires
            tokio::time::sleep(INSTALLED).await;
            assert_eq!(updates.system.installed.load(Ordering::SeqCst), 0);
        };
        // As the installation starts: nobody asks the user
        let late = async {
            updates.system.installing.notified().await;
            let refused = |_: &str| panic!("asked while it installs");
            approvals.ask(INSTALLED, refused, |_| {}).await
        };
        let (approved, expired, _, late, ()) = tokio::join!(
            approvals.ask(Duration::from_secs(60), requested, |_| {}),
            approvals.ask(Duration::from_secs(60), requested, |_| {}),
            answered,
            late,
            updates.clone().install("9.9.9"),
        );
        assert_eq!((approved, expired, late), (true, false, false));
        assert_eq!(
            test.seen(),
            [
                downloading("9.9.9", None),
                shown("9.9.9", Stage::Installing),
                Seen::Installed,
                Seen::Restarted,
            ]
        );
    }

    #[test]
    fn the_progress_is_only_what_is_known() {
        assert_eq!(percent(0, Some(200)), Some(0));
        assert_eq!(percent(199, Some(200)), Some(99));
        assert_eq!(percent(200, Some(200)), Some(100));
        assert_eq!(percent(201, Some(200)), None);
        assert_eq!(percent(10, Some(0)), None);
        assert_eq!(percent(10, None), None);
        assert_eq!(percent(u64::MAX / 2, Some(u64::MAX)), Some(1));
    }

    /// The app's own system and Tauri's updater, which the webview still has, on the same releases of a server in this
    /// process
    #[cfg(target_os = "macos")]
    mod with_an_updater {
        use std::path::PathBuf;

        use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
        use tauri_plugin_updater::UpdaterExt;

        use super::*;
        use crate::updater::testing::{
            encoded, latest, serve, serve_with, target, Server, KEY, SETUP, UNVERSIONED, VERSION,
        };

        type Native = App<MockRuntime>;

        /// The same system, but with Tauri's updater
        struct Plugin(Native);

        impl System for Plugin {
            type Update = tauri_plugin_updater::Update;

            async fn check(&self) -> Result<Option<Self::Update>> {
                let updater = self.0.app.updater_builder().no_proxy().build()?;

                Ok(updater.check().await?)
            }
            fn release(update: &Self::Update) -> Release {
                Release {
                    version: update.version.clone(),
                    date: update.date.map(|date| date.unix_timestamp()),
                    notes: update.body.clone(),
                }
            }
            async fn download(
                &self,
                update: &Self::Update,
                on_chunk: impl FnMut(usize, Option<u64>) + Send,
            ) -> Result<Vec<u8>> {
                Ok(update.download(on_chunk, || {}).await?)
            }
            fn installable(&self) -> Result<()> {
                self.0.installable()
            }
            fn install(&self, _: &Self::Update, _: &[u8]) -> Result<()> {
                unreachable!("`Counted` installs");
            }
            fn restart(&self, _: Closed) {
                unreachable!("`Counted` restarts");
            }
            async fn close_approvals(&self) -> Closed {
                Approvals::default().close().await
            }
            fn show(&self, _: Option<&Status>) {}
            fn is_dismissed(&self, version: &str) -> bool {
                self.0.is_dismissed(version)
            }
            fn dismiss(&self, version: &str) {
                self.0.dismiss(version);
            }
        }

        /// The installation and the restart only count
        struct Counted<S> {
            system: S,
            installed: Mutex<Vec<Vec<u8>>>,
            restarts: AtomicUsize,
            last: Mutex<Option<Status>>,
        }

        impl<S: System> System for Counted<S> {
            type Update = S::Update;

            async fn check(&self) -> Result<Option<S::Update>> {
                self.system.check().await
            }
            fn release(update: &S::Update) -> Release {
                S::release(update)
            }
            async fn download(
                &self,
                update: &S::Update,
                on_chunk: impl FnMut(usize, Option<u64>) + Send,
            ) -> Result<Vec<u8>> {
                self.system.download(update, on_chunk).await
            }
            fn installable(&self) -> Result<()> {
                Ok(())
            }
            fn install(&self, _: &S::Update, package: &[u8]) -> Result<()> {
                self.installed.lock().unwrap().push(package.into());
                Ok(())
            }
            fn restart(&self, _: Closed) {
                self.restarts.fetch_add(1, Ordering::SeqCst);
            }
            async fn close_approvals(&self) -> Closed {
                Approvals::default().close().await
            }
            fn show(&self, status: Option<&Status>) {
                *self.last.lock().unwrap() = status.cloned();
            }
            fn is_dismissed(&self, version: &str) -> bool {
                self.system.is_dismissed(version)
            }
            fn dismiss(&self, version: &str) {
                self.system.dismiss(version);
            }
        }

        /// Conduit 1.0.0 with its preferences in `preferences`
        fn native(url: &str, preferences: Option<PathBuf>) -> Native {
            let mut context = mock_context(noop_assets());
            context.package_info_mut().version = "1.0.0".parse().unwrap();
            context.config_mut().plugins.0.insert(
                "updater".into(),
                json!({
                    "dangerousInsecureTransportProtocol": true,
                    "endpoints": [url],
                    "pubkey": encoded(KEY),
                }),
            );
            let app = mock_builder()
                .plugin(tauri_plugin_updater::Builder::new().build())
                .manage(PreferencesFile::new(preferences))
                .build(context)
                .unwrap();

            App {
                app: app.handle().clone(),
                updater: Updater::on(url),
            }
        }

        fn start<S: System>(system: S) -> Arc<Updates<Counted<S>>> {
            Arc::new(Updates::new(Counted {
                system,
                installed: Mutex::default(),
                restarts: AtomicUsize::default(),
                last: Mutex::default(),
            }))
        }

        #[tokio::test]
        async fn a_dismissed_version_stays_so_when_conduit_starts_again() {
            let dir = std::env::temp_dir().join(format!("conduit-test-{}", uuid::Uuid::new_v4()));
            let path = Some(dir.join("preferences.json"));
            let url = |version| async move {
                serve(|url| latest(url, version, ""), b"", 0, false)
                    .await
                    .url
            };
            let is_offered =
                |updates: &Updates<Counted<Native>>| updates.system.last.lock().unwrap().is_some();

            let first = url("9.9.9").await;
            let updates = start(native(&first, path.clone()));
            updates.check().await;
            assert!(is_offered(&updates));
            updates.dismiss("9.9.9");
            assert!(!is_offered(&updates));

            let updates = start(native(&first, path.clone()));
            updates.check().await;
            assert!(!is_offered(&updates));
            updates.check_now().await.unwrap();
            assert!(is_offered(&updates), "the user looked for it");

            let updates = start(native(&url("9.9.10").await, path));
            updates.check().await;
            assert!(is_offered(&updates), "it isn't the dismissed one");
            std::fs::remove_dir_all(dir).unwrap();
        }

        /// These tests run outside of an app, as a build does: the real installation must stop there
        #[tokio::test]
        async fn the_real_installation_refuses_a_build() {
            let manifest = |url: &str| latest(url, VERSION, SETUP.signature);
            let server = serve(manifest, SETUP.bytes, SETUP.bytes.len(), false).await;
            let app = native(&server.url, None);
            let update = app.check().await.unwrap().unwrap();
            for failed in [app.installable(), app.install(&update, SETUP.bytes)] {
                let error = failed.unwrap_err().to_string();
                assert!(error.ends_with("isn't in Conduit's app"), "{error}");
            }
        }

        /// What the user gets of a release
        #[derive(Debug, PartialEq)]
        struct Outcome {
            /// The version found, if the check didn't fail
            checked: std::result::Result<Option<String>, ()>,
            installed: Vec<Vec<u8>>,
            /// The last thing on the screen
            status: Option<Status>,
        }

        async fn update<S: System>(system: S) -> Outcome {
            let updates = start(system);
            let checked = updates.check_now().await.map_err(drop);
            if let Ok(Some(version)) = &checked {
                updates.clone().install(version).await;
            }
            let installed = updates.system.installed.lock().unwrap().clone();
            assert_eq!(
                updates.system.restarts.load(Ordering::SeqCst),
                installed.len()
            );
            let status = updates.system.last.lock().unwrap().clone();

            Outcome {
                checked,
                installed,
                status,
            }
        }

        const FAILED: Stage = Stage::Failed {
            failure: Failure::Download,
        };

        #[derive(Clone, Copy, Debug)]
        enum Expected {
            /// The check fails, and there's nothing to say about it
            Error,
            NoUpdate,
            /// It's offered, but its download fails
            Offer,
            Installed,
        }

        /// Both end as `expected` with what the server has
        async fn both_end_as(expected: Expected, what: &str, server: Server) {
            let ours = update(native(&server.url, None)).await;
            let theirs = update(Plugin(native(&server.url, None))).await;
            assert_eq!(ours, theirs, "{what}");
            let (offers, installs, stage) = match expected {
                Expected::Error => (Err(()), 0, None),
                Expected::NoUpdate => (Ok(false), 0, None),
                Expected::Offer => (Ok(true), 0, Some(FAILED)),
                Expected::Installed => (Ok(true), 1, Some(Stage::Installing)),
            };
            assert_eq!(ours.checked.map(|found| found.is_some()), offers, "{what}");
            assert_eq!(ours.installed, vec![SETUP.bytes; installs], "{what}");
            assert_eq!(ours.status.map(|status| status.stage), stage, "{what}");
        }

        #[tokio::test]
        async fn both_do_the_same_with_a_release() {
            const OTHER: &[u8] = b"MZ\0inert bytes, not the signed ones";
            let (right, whole) = (SETUP.bytes, SETUP.bytes.len());
            for (what, version, package, sent, expected) in [
                ("right", VERSION, right, whole, Expected::Installed),
                ("with a v", "v9.9.9", right, whole, Expected::Installed),
                ("other bytes", VERSION, OTHER, OTHER.len(), Expected::Offer),
                ("cut", VERSION, right, 5, Expected::Offer),
                ("another version", "9.9.10", right, whole, Expected::Offer),
                ("this version", "1.0.0", right, whole, Expected::NoUpdate),
                ("older", "0.3.0", right, whole, Expected::NoUpdate),
                ("not a version", "latest", right, whole, Expected::Error),
            ] {
                let manifest = |url: &str| latest(url, version, SETUP.signature);
                let server = serve(manifest, package, sent, false).await;
                both_end_as(expected, what, server).await;
            }
        }

        /// Each comes with what would be right for a `200 OK`
        #[tokio::test]
        async fn both_take_the_same_of_an_answer() {
            const OK: &str = "200 OK";
            for (manifest, package, expected) in [
                ("204 No Content", OK, Expected::NoUpdate),
                ("300 Multiple Choices", OK, Expected::Error),
                ("302 Found", OK, Expected::Error),
                ("302 Found\r\nLocation: /moved", OK, Expected::Installed),
                ("404 Not Found", OK, Expected::Error),
                (OK, "201 Created", Expected::Installed),
                (OK, "204 No Content", Expected::Offer),
                (OK, "300 Multiple Choices", Expected::Offer),
                (OK, "302 Found", Expected::Offer),
                (
                    OK,
                    "302 Found\r\nLocation: /moved/package",
                    Expected::Installed,
                ),
                (OK, "404 Not Found", Expected::Offer),
            ] {
                let statuses = [manifest, package];
                let manifest = |url: &str| latest(url, VERSION, SETUP.signature);
                let whole = SETUP.bytes.len();
                let server = serve_with(statuses, manifest, SETUP.bytes, whole, false).await;
                both_end_as(expected, &format!("{statuses:?}"), server).await;
            }
        }

        #[tokio::test]
        async fn both_read_the_same_of_a_manifest() {
            let (short, long) = (target(), format!("{}-app", target()));
            let platform = |url: &str| {
                let url = format!("{url}/package");
                json!({ "signature": encoded(SETUP.signature), "url": url })
            };
            let (installed, error) = (Expected::Installed, Expected::Error);
            for (what, key, value, expected) in [
                ("only the short name", "platforms", Some(&*short), installed),
                ("only the long name", "platforms", Some(&long), installed),
                (
                    "for another system",
                    "platforms",
                    Some("linux-x86_64"),
                    error,
                ),
                ("without notes", "notes", None, installed),
                ("without a date", "pub_date", None, installed),
                ("without packages", "platforms", None, error),
                ("with a name for a version", "version", None, installed),
            ] {
                let manifest = |url: &str| {
                    let mut manifest = latest(url, VERSION, SETUP.signature);
                    let old = manifest[key].take();
                    match value {
                        Some(name) => manifest[key] = json!({ name: platform(url) }),
                        None if key == "version" => {
                            manifest.as_object_mut().unwrap().remove(key);
                            manifest["name"] = old;
                        }
                        None => {}
                    }
                    manifest
                };
                let server = serve(manifest, SETUP.bytes, SETUP.bytes.len(), false).await;
                both_end_as(expected, what, server).await;
            }
        }

        /// A difference on purpose: `requireSignedVersion` is off for Tauri's
        #[tokio::test]
        async fn only_ours_refuses_a_signature_without_a_version() {
            let manifest = |url: &str| latest(url, VERSION, UNVERSIONED.signature);
            let server = serve(manifest, SETUP.bytes, SETUP.bytes.len(), false).await;
            let theirs = update(Plugin(native(&server.url, None))).await;
            assert_eq!(theirs.installed, [SETUP.bytes]);
            let ours = update(native(&server.url, None)).await;
            assert!(ours.installed.is_empty());
            assert_eq!(ours.status.unwrap().stage, FAILED);
        }
    }
}
