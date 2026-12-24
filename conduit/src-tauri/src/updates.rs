//! The native window's updates: finds them, and downloads, verifies and installs the one the user accepts.

use std::{
    future::Future,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::{
    approvals::{Approvals, Closed},
    installation, native,
    preferences::{Preference, PreferencesFile},
};

const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
/// A download has no limit of its own, only this one without receiving anything
const STALLED: Duration = Duration::from_secs(60);

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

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
    /// Blocks. On Windows it ends the process, and the installer opens the new version.
    fn install(&self, update: &Self::Update, package: &[u8]) -> Result<()>;
    /// Nobody can ask for approval until the process ends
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

/// The app's own: Tauri's updater, with its endpoint, key and installer as they are configured
pub struct App<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> System for App<R> {
    type Update = Update;

    async fn check(&self) -> Result<Option<Update>> {
        let updater = self
            .0
            .updater_builder()
            .configure_client(|client| client.connect_timeout(STALLED).read_timeout(STALLED))
            // The plugin's own hides every window and drops the tray's events before it opens the installer on Windows,
            // which may fail. Once it's open the process ends at once, and all of it goes with it.
            .on_before_exit(|| {})
            .build()?;

        Ok(updater.check().await?)
    }

    fn release(update: &Update) -> Release {
        Release {
            version: update.version.clone(),
            date: update.date.map(|date| date.unix_timestamp()),
            notes: update.body.clone(),
        }
    }

    async fn download(
        &self,
        update: &Update,
        on_chunk: impl FnMut(usize, Option<u64>) + Send,
    ) -> Result<Vec<u8>> {
        Ok(update.download(on_chunk, || {}).await?)
    }

    fn installable(&self) -> Result<()> {
        installation::check(&self.0)
    }

    fn install(&self, update: &Update, package: &[u8]) -> Result<()> {
        // Once more: the app may have been moved while it downloaded
        self.installable()?;

        Ok(update.install(package)?)
    }

    /// With the arguments it has now, `--nsh` among them. On Windows the installer passes them on.
    fn restart(&self, closed: Closed) {
        std::mem::forget(closed);
        self.0.request_restart();
    }

    async fn close_approvals(&self) -> Closed {
        self.0.state::<Approvals>().close().await
    }

    fn show(&self, status: Option<&Status>) {
        native::send_update(&self.0, status);
    }

    fn is_dismissed(&self, version: &str) -> bool {
        let preferences = self.0.state::<PreferencesFile>().read();

        preferences
            .dismissed_version
            .is_some_and(|dismissed| dismissed.value == version)
    }

    fn dismiss(&self, version: &str) {
        let preferences = self.0.state::<PreferencesFile>();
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

    /// Tauri's own updater, on a server in this process and with a key that signed only `PACKAGE` for the version 9.9.9
    /// and was thrown away
    #[cfg(target_os = "macos")]
    mod with_the_plugin {
        use std::path::PathBuf;

        use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
        use tokio::{
            io::{AsyncReadExt, AsyncWriteExt},
            net::TcpListener,
        };

        use super::*;

        const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDJFQzFFMUM0QTgxNzU2QzUKUldURlZoZW94T0hCTHBUMWtwTjVOUzRWdDZGSGZ5R0pROU01QlIyOFNSclNlZU5VYm9SaHdUbHEK";
        const SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVURlZoZW94T0hCTHRCMnpUNS80M3BpWlAyKzVETWV0cEp1b1ltU2JjbE5lbDJvbmxvNDlpOFBPbEV6UHphM004ZzFselFXRUZYYzRWeFlvNlR2Nm1QU0FyaW91Z3NKbndRPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MDg1NDIzCWZpbGU6cGFja2FnZS5iaW4JdmVyc2lvbjo5LjkuOQpUY25PS1dScXRVWG5ZdE5KUytxNjRNRlJJS01KYU5SR3FVYVp3QThVS2RkbkswajMwbkJJSFFWSHA0TmU4VDY1WmlIZFBVaWpmTm0rOEd1R2JsUzBBZz09Cg==";
        const PACKAGE: &[u8] = b"inert bytes, not an installer";

        /// The app's, but for the installer and the restart, which only count
        struct Counted {
            app: App<MockRuntime>,
            installed: Mutex<Vec<Vec<u8>>>,
            restarts: AtomicUsize,
            last: Mutex<Option<Status>>,
        }

        impl System for Counted {
            type Update = Update;

            async fn check(&self) -> Result<Option<Update>> {
                self.app.check().await
            }
            fn release(update: &Update) -> Release {
                App::<MockRuntime>::release(update)
            }
            async fn download(
                &self,
                update: &Update,
                on_chunk: impl FnMut(usize, Option<u64>) + Send,
            ) -> Result<Vec<u8>> {
                self.app.download(update, on_chunk).await
            }
            fn installable(&self) -> Result<()> {
                Ok(())
            }
            fn install(&self, _: &Update, package: &[u8]) -> Result<()> {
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
                self.app.is_dismissed(version)
            }
            fn dismiss(&self, version: &str) {
                self.app.dismiss(version);
            }
        }

        /// Announces `version`, and gives `package` with the first `sent` bytes of it
        async fn serve(version: &'static str, package: &'static [u8], sent: usize) -> String {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}", listener.local_addr().unwrap());
            let platform = json!({ "signature": SIGNATURE, "url": format!("{url}/package") });
            let manifest = json!({
                "version": version,
                "notes": "synthetic",
                "pub_date": "2026-12-22T22:24:00Z",
                "platforms": { "darwin-aarch64": platform, "darwin-x86_64": platform },
            });
            let manifest = manifest.to_string().into_bytes();
            tokio::spawn(async move {
                while let Ok((mut stream, _)) = listener.accept().await {
                    let mut request = [0; 2048];
                    let read = stream.read(&mut request).await.unwrap();
                    let (body, sent) = if request[..read].starts_with(b"GET /package") {
                        (package, sent)
                    } else {
                        (&manifest[..], manifest.len())
                    };
                    let head = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    stream.write_all(head.as_bytes()).await.unwrap();
                    stream.write_all(&body[..sent]).await.unwrap();
                    let _ = stream.shutdown().await;
                }
            });

            url
        }

        /// Conduit as it starts, with its preferences in `preferences`
        fn start(url: &str, preferences: Option<PathBuf>) -> Arc<Updates<Counted>> {
            let mut context = mock_context(noop_assets());
            context.config_mut().version = Some("1.0.0".into());
            context.config_mut().plugins.0.insert(
                "updater".into(),
                json!({
                    "dangerousInsecureTransportProtocol": true,
                    "endpoints": [url],
                    "pubkey": KEY,
                }),
            );
            let app = mock_builder()
                .plugin(tauri_plugin_updater::Builder::new().build())
                .manage(PreferencesFile::new(preferences))
                .build(context)
                .unwrap();

            Arc::new(Updates::new(Counted {
                app: App(app.handle().clone()),
                installed: Mutex::default(),
                restarts: AtomicUsize::default(),
                last: Mutex::default(),
            }))
        }

        async fn update_from(url: String) -> Arc<Updates<Counted>> {
            let updates = start(&url, None);
            let version = updates.check_now().await.unwrap().unwrap();
            updates.clone().install(&version).await;

            updates
        }

        #[tokio::test]
        async fn a_dismissed_version_stays_so_when_conduit_starts_again() {
            let dir = std::env::temp_dir().join(format!("conduit-test-{}", uuid::Uuid::new_v4()));
            let path = Some(dir.join("preferences.json"));
            let url = serve("9.9.9", PACKAGE, PACKAGE.len()).await;
            let is_offered =
                |updates: &Updates<Counted>| updates.system.last.lock().unwrap().is_some();

            let updates = start(&url, path.clone());
            updates.check().await;
            assert!(is_offered(&updates));
            updates.dismiss("9.9.9");
            assert!(!is_offered(&updates));

            let updates = start(&url, path.clone());
            updates.check().await;
            assert!(!is_offered(&updates));
            updates.check_now().await.unwrap();
            assert!(is_offered(&updates), "the user looked for it");

            let updates = start(&serve("9.9.10", PACKAGE, 0).await, path);
            updates.check().await;
            assert!(is_offered(&updates), "it isn't the dismissed one");
            std::fs::remove_dir_all(dir).unwrap();
        }

        /// These tests run outside of an app, as a build does: the real installation must stop before the updater
        #[tokio::test]
        async fn the_real_installation_refuses_a_build() {
            let updates = update_from(serve("9.9.9", PACKAGE, PACKAGE.len()).await).await;
            let app = &updates.system.app;
            let update = app.check().await.unwrap().unwrap();
            for failed in [app.installable(), app.install(&update, PACKAGE)] {
                let error = failed.unwrap_err().to_string();
                assert!(error.ends_with("isn't Conduit's app"), "{error}");
            }
        }

        #[tokio::test]
        async fn only_the_signed_package_of_that_version_installs() {
            let updates = update_from(serve("9.9.9", PACKAGE, PACKAGE.len()).await).await;
            assert_eq!(*updates.system.installed.lock().unwrap(), [PACKAGE]);
            assert_eq!(updates.system.restarts.load(Ordering::SeqCst), 1);
            let last = updates.system.last.lock().unwrap().clone().unwrap();
            assert_eq!(last.release.date, Some(1_797_978_240));
            assert_eq!(last.release.notes.as_deref(), Some("synthetic"));

            let other: &[u8] = b"inert bytes, not the signed ones";
            for (what, version, package, sent) in [
                ("other bytes", "9.9.9", other, other.len()),
                ("a cut download", "9.9.9", PACKAGE, 5),
                ("another version", "9.9.10", PACKAGE, PACKAGE.len()),
            ] {
                let updates = update_from(serve(version, package, sent).await).await;
                assert!(
                    updates.system.installed.lock().unwrap().is_empty(),
                    "{what}"
                );
                assert_eq!(updates.system.restarts.load(Ordering::SeqCst), 0, "{what}");
                let failure = Failure::Download;
                assert_eq!(
                    updates.system.last.lock().unwrap().as_ref().unwrap().stage,
                    Stage::Failed { failure },
                    "{what}"
                );
            }
        }
    }
}
