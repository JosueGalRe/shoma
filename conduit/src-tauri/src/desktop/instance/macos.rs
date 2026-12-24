//! The socket the plugin listens on, in `/tmp` with the app's identifier, and next to it a lock the plugin doesn't know.
//! Who has the lock is the only one, from before it looks at the socket until it has ended.

use std::{
    fs::{self, File, OpenOptions, TryLockError},
    io::{self, ErrorKind, Read, Write},
    net::Shutdown,
    os::{
        fd::AsRawFd,
        unix::{
            fs::{FileTypeExt, MetadataExt, OpenOptionsExt},
            net::{UnixListener, UnixStream},
        },
    },
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError},
    thread::JoinHandle,
    time::{Duration, Instant},
};

use super::{no_answer, Asked, Claim, PATIENCE, PAUSE};

/// In the plugin's format, a directory and the arguments, without this one's
const MESSAGE: &[u8] = b"\0\0conduit";

pub struct Instance(Option<Held>);

/// In the order they go
struct Held {
    ear: Ear,
    socket: Socket,
    _lock: Lock,
}

#[derive(Clone)]
struct Places {
    socket: PathBuf,
    lock: PathBuf,
}

impl Places {
    /// The plugin's, whatever `TMPDIR` says. The lock is the user's: nobody can delete another one's socket there.
    fn of(id: &str) -> Self {
        let name = id.replace(['.', '-'], "_");

        Self {
            socket: format!("/tmp/{name}_si.sock").into(),
            lock: format!("/tmp/{name}_si.{}.lock", user()).into(),
        }
    }
}

fn user() -> u32 {
    // SAFETY: a plain query that can't fail
    unsafe { libc::geteuid() }
}

pub(super) fn claim_within(id: &str, patience: Duration) -> io::Result<Claim> {
    claim_at(&Places::of(id), patience)
}

fn claim_at(places: &Places, patience: Duration) -> io::Result<Claim> {
    let deadline = Instant::now() + patience;
    loop {
        let lock = Lock::take(&places.lock)?;
        match (ask(&places.socket, lock.is_some(), deadline), lock) {
            (Ok(true), _) => return Ok(Claim::Taken),
            (Err(error), Some(lock)) if is_abandoned(&error) => {
                if let Some(socket) = Socket::take(&places.socket)? {
                    let held = Held::new(socket, lock)?;
                    return Ok(Claim::Owner(Instance(Some(held))));
                }
            }
            // It's starting, or ending
            (Ok(false), _) => {}
            (Err(error), _) if is_abandoned(&error) || is_passing(&error) => {}
            (Err(error), _) => {
                let error = format!("can't ask at {}: {error}", places.socket.display());
                return Err(io::Error::other(error));
            }
        }
        if Instant::now() >= deadline {
            return Err(no_answer());
        }
        std::thread::sleep(PAUSE);
    }
}

fn is_abandoned(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        ErrorKind::NotFound | ErrorKind::ConnectionRefused
    )
}

fn is_passing(error: &io::Error) -> bool {
    use ErrorKind::{BrokenPipe, ConnectionReset, Interrupted, NotConnected, TimedOut, WouldBlock};

    matches!(
        error.kind(),
        BrokenPipe | ConnectionReset | Interrupted | NotConnected | TimedOut | WouldBlock
    )
}

/// Whether the one that listens there shows its window. `is_plugin`: it has no lock, so it's an older version, which
/// takes any message and answers nothing.
fn ask(socket: &Path, is_plugin: bool, deadline: Instant) -> io::Result<bool> {
    ask_over(UnixStream::connect(socket)?, is_plugin, deadline)
}

fn ask_over(mut stream: UnixStream, is_plugin: bool, deadline: Instant) -> io::Result<bool> {
    let left = deadline.saturating_duration_since(Instant::now());
    let left = Some(left.max(PAUSE));
    stream
        .set_write_timeout(left)
        .and_then(|()| stream.set_read_timeout(left))
        .map_err(|error| gone_or(&stream, error))?;
    stream.write_all(MESSAGE)?;
    stream.shutdown(Shutdown::Write)?;

    let mut answer = [0];
    match stream.read(&mut answer) {
        Ok(0) => Ok(is_plugin),
        Ok(_) => Ok(answer == [1]),
        // It has the message, and is busy
        Err(error) if is_plugin && error.kind() == ErrorKind::WouldBlock => Ok(true),
        Err(error) => Err(error),
    }
}

/// Once the other end has closed, macOS gives `EINVAL` for a socket's options. That isn't enough to tell: only if the
/// socket says by itself that it's disconnected does that take the place of `error`.
fn gone_or(stream: &UnixStream, error: io::Error) -> io::Error {
    if error.raw_os_error() != Some(libc::EINVAL) {
        return error;
    }
    match stream.shutdown(Shutdown::Write) {
        Err(gone) if gone.kind() == ErrorKind::NotConnected => gone,
        _ => error,
    }
}

/// Goes with the process, however it ends
struct Lock {
    file: File,
    path: PathBuf,
}

impl Lock {
    /// `None` while another one has it
    fn take(path: &Path) -> io::Result<Option<Self>> {
        let opened = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            // Whatever someone else left there isn't followed nor waited for
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(path);
        let refuse = |why: &str| io::Error::other(format!("can't lock {}: {why}", path.display()));
        let file = opened.map_err(|error| refuse(&error.to_string()))?;
        let metadata = file.metadata()?;
        if !metadata.is_file() || metadata.uid() != user() {
            return Err(refuse("it's someone else's"));
        }
        match file.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => return Ok(None),
            Err(TryLockError::Error(error)) => return Err(refuse(&error.to_string())),
        }
        // The one that had it may have deleted it as it ended
        let is_there = file_of(path).is_ok_and(|there| there == identity(&metadata));

        Ok(is_there.then(|| Self {
            file,
            path: path.into(),
        }))
    }
}

impl Drop for Lock {
    fn drop(&mut self) {
        delete(&self.path, self.file.metadata().map(|file| identity(&file)));
    }
}

struct Socket {
    listener: UnixListener,
    path: PathBuf,
    /// Which file it is: an older version may have put its own there since
    file: (u64, u64),
}

impl Socket {
    /// In the place of the one nobody listens on, if any. `None` if someone was faster.
    fn take(path: &Path) -> io::Result<Option<Self>> {
        match fs::symlink_metadata(path) {
            Ok(found) if found.file_type().is_socket() && found.uid() == user() => {
                delete(path, Ok(identity(&found)));
            }
            Ok(_) => {
                let error = format!("{} isn't Conduit's", path.display());
                return Err(io::Error::new(ErrorKind::AlreadyExists, error));
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
        let listener = match UnixListener::bind(path) {
            Err(error) if error.kind() == ErrorKind::AddrInUse => return Ok(None),
            bound => bound?,
        };

        Ok(Some(Self {
            listener,
            path: path.into(),
            file: file_of(path)?,
        }))
    }
}

impl Drop for Socket {
    fn drop(&mut self) {
        delete(&self.path, Ok(self.file));
    }
}

/// Only if it's still that `file`
fn delete(path: &Path, file: io::Result<(u64, u64)>) {
    if file_of(path).is_ok_and(|there| file.is_ok_and(|file| there == file)) {
        let _ = fs::remove_file(path);
    }
}

fn file_of(path: &Path) -> io::Result<(u64, u64)> {
    fs::symlink_metadata(path).map(|file| identity(&file))
}

fn identity(file: &fs::Metadata) -> (u64, u64) {
    (file.dev(), file.ino())
}

/// The thread that hears the others. It ends with this, whatever it's doing.
struct Ear {
    asked: Arc<Mutex<Asked>>,
    /// Closing it ends the thread
    stop: Option<UnixStream>,
    thread: Option<JoinHandle<()>>,
}

impl Ear {
    fn new(listener: UnixListener) -> io::Result<Self> {
        let asked = Arc::<Mutex<Asked>>::default();
        let (stop, stopped) = UnixStream::pair()?;
        listener.set_nonblocking(true)?;
        let hears = asked.clone();
        let thread = std::thread::Builder::new()
            .name("single-instance".into())
            .spawn(move || hear(&listener, &stopped, &hears))?;

        Ok(Self {
            asked,
            stop: Some(stop),
            thread: Some(thread),
        })
    }
}

impl Drop for Ear {
    fn drop(&mut self) {
        self.stop = None;
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn hear(listener: &UnixListener, stopped: &UnixStream, asked: &Mutex<Asked>) {
    while waits(listener, stopped, None) {
        match listener.accept() {
            Ok((stream, _)) => answer(stream, stopped, asked),
            // It went away
            Err(error) if error.kind() == ErrorKind::WouldBlock => {}
            Err(error) => {
                tracing::warn!(%error, "failed to hear another instance");
                std::thread::sleep(PAUSE);
            }
        }
    }
}

fn answer(mut stream: UnixStream, stopped: &UnixStream, asked: &Mutex<Asked>) {
    let show = asked.lock().unwrap_or_else(PoisonError::into_inner).ask();
    let shows = show.is_none_or(|show| show());
    let _ = stream.set_nonblocking(true);
    let _ = stream.write(&[shows.into()]);
    // Read to its end: an older version that can't write it all would go on as the only one
    let deadline = Instant::now() + PATIENCE;
    while waits(&stream, stopped, Some(deadline)) {
        match stream.read(&mut [0; 4096]) {
            Ok(0) => return,
            Err(error) if !is_passing(&error) => return,
            _ => {}
        }
    }
}

/// Until there's something in `source`; `false` once it's `stopped`, or late
fn waits(source: &impl AsRawFd, stopped: &UnixStream, deadline: Option<Instant>) -> bool {
    loop {
        let left = deadline.map(|deadline| deadline.saturating_duration_since(Instant::now()));
        let timeout = left.map_or(-1, |left| i32::try_from(left.as_millis()).unwrap_or(-1));
        let mut both = [source.as_raw_fd(), stopped.as_raw_fd()].map(|fd| libc::pollfd {
            fd,
            events: libc::POLLIN,
            revents: 0,
        });
        // SAFETY: two entries that outlive the call, of files that are open
        let ready = unsafe { libc::poll(both.as_mut_ptr(), 2, timeout) };
        if ready < 0 && io::Error::last_os_error().kind() == ErrorKind::Interrupted {
            continue;
        }

        return ready > 0 && both[1].revents == 0;
    }
}

impl Held {
    fn new(socket: Socket, lock: Lock) -> io::Result<Self> {
        Ok(Self {
            ear: Ear::new(socket.listener.try_clone()?)?,
            socket,
            _lock: lock,
        })
    }
}

impl Instance {
    /// Calls `show` for each one that asks, those that already did included, on a thread that `release` waits for. It
    /// gives `false` once it's too late to show anything.
    pub fn listen(&self, show: impl Fn() -> bool + Send + Sync + 'static) {
        if let Some(held) = &self.0 {
            let asked = held.ear.asked.lock();
            let early = asked
                .unwrap_or_else(PoisonError::into_inner)
                .listen(Arc::new(show));
            if let Some(show) = early {
                show();
            }
        }
    }

    /// `false` if an older version, which doesn't know the lock, started at the same time and put its socket in the place
    /// of this one's: it was asked to show itself. An error if nobody hears the others now.
    pub fn is_heard(&self) -> io::Result<bool> {
        let Some(Held { socket, .. }) = &self.0 else {
            return Err(io::Error::other("it was released"));
        };
        if file_of(&socket.path).is_ok_and(|file| file == socket.file) {
            return Ok(true);
        }

        match ask(&socket.path, true, Instant::now() + PATIENCE)? {
            true => Ok(false),
            false => Err(no_answer()),
        }
    }

    /// Lets another one be the only one
    pub fn release(&mut self) {
        self.0 = None;
    }
}

#[cfg(test)]
mod tests {
    use std::{os::unix::fs::symlink, process::Command, sync::mpsc};

    use super::{super::tests::id, *};

    const CHILD: &str = "CONDUIT_TEST_INSTANCE";

    fn places() -> (tempfile::TempDir, Places) {
        let dir = tempfile::tempdir_in("/tmp").unwrap();
        let [socket, lock] = ["si.sock", "si.lock"].map(|name| dir.path().join(name));

        (dir, Places { socket, lock })
    }

    fn own(places: &Places) -> Instance {
        match claim_at(places, Duration::ZERO).unwrap() {
            Claim::Owner(instance) => instance,
            Claim::Taken => panic!("someone has it"),
        }
    }

    fn left(dir: &tempfile::TempDir) -> usize {
        fs::read_dir(dir.path()).unwrap().count()
    }

    /// For what this test let go: a process that another one starts meanwhile has a copy of it for an instant
    fn wait_until(done: impl Fn() -> bool) {
        let deadline = Instant::now() + PATIENCE;
        while !done() {
            assert!(Instant::now() < deadline, "someone keeps it");
            std::thread::yield_now();
        }
    }

    fn wait_until_gone(stream: &UnixStream) {
        wait_until(|| stream.peer_addr().is_err());
    }

    /// As Conduit leaves it when it's killed
    #[test]
    fn an_abandoned_socket_is_taken_and_nothing_is_left_at_the_end() {
        let (dir, places) = places();
        drop(UnixListener::bind(&places.socket).unwrap());
        wait_until(|| UnixStream::connect(&places.socket).is_err());
        fs::write(&places.lock, "").unwrap();

        let instance = own(&places);
        assert!(instance.is_heard().unwrap());
        assert!(matches!(claim_at(&places, PATIENCE).unwrap(), Claim::Taken));
        drop(instance);
        assert_eq!(left(&dir), 0);
    }

    #[test]
    fn the_socket_of_an_older_version_that_started_at_once_stays_and_is_asked() {
        let (_dir, places) = places();
        let instance = own(&places);
        fs::remove_file(&places.socket).unwrap();
        assert!(instance.is_heard().is_err(), "nobody hears the others");

        let other = UnixListener::bind(&places.socket).unwrap();
        let hears = std::thread::spawn(move || {
            let mut heard = Vec::new();
            other.accept().unwrap().0.read_to_end(&mut heard).unwrap();
            heard
        });
        assert!(!instance.is_heard().unwrap());
        assert_eq!(hears.join().unwrap(), MESSAGE);
        drop(instance);
        assert!(places.socket.exists() && !places.lock.exists());
    }

    #[test]
    fn without_the_lock_or_the_socket_it_isnt_the_only_one_and_touches_nothing() {
        let (dir, places) = places();
        let is_error = |places: &Places| {
            let claimed = claim_at(places, PATIENCE);
            claimed.map(|_| ()).unwrap_err().to_string()
        };

        // Someone else's things in the place of the lock
        let other = dir.path().join("other");
        fs::write(&other, "kept").unwrap();
        symlink(&other, &places.lock).unwrap();
        is_error(&places);
        assert_eq!(fs::read(&other).unwrap(), b"kept");
        fs::remove_file(&places.lock).unwrap();
        fs::create_dir(&places.lock).unwrap();
        is_error(&places);
        fs::remove_dir(&places.lock).unwrap();
        let missing = Places {
            lock: dir.path().join("missing/si.lock"),
            ..places.clone()
        };
        is_error(&missing);
        assert!(!places.socket.exists());

        // And of the socket
        fs::write(&places.socket, "kept").unwrap();
        is_error(&places);
        assert_eq!(fs::read(&places.socket).unwrap(), b"kept");
        fs::remove_file(&places.socket).unwrap();
        fs::remove_file(other).unwrap();
        assert_eq!(left(&dir), 0, "the lock stayed");
        own(&places);
    }

    /// Between `connect` and the message: it's asked again, which finds out what's there by then
    #[test]
    fn one_that_goes_as_it_is_asked_is_neither_an_answer_nor_an_abandoned_socket() {
        type Goes = fn(UnixListener);
        let goes: [(&str, Goes); 3] = [
            ("before it hears", drop),
            ("without an answer", |listener| {
                drop(listener.accept().unwrap());
            }),
            ("after its answer", |listener| {
                listener.accept().unwrap().0.write_all(&[1]).unwrap();
            }),
        ];
        for (when, go) in goes {
            for is_plugin in [true, false] {
                let (_dir, places) = places();
                let listener = UnixListener::bind(&places.socket).unwrap();
                let stream = UnixStream::connect(&places.socket).unwrap();
                go(listener);
                wait_until_gone(&stream);
                let error = ask_over(stream, is_plugin, Instant::now()).unwrap_err();
                assert!(is_passing(&error), "{when}: {error}");
                assert!(!is_abandoned(&error), "{when}: {error}");
            }
        }
    }

    #[test]
    fn an_error_of_one_that_is_still_there_stays() {
        let (here, there) = UnixStream::pair().unwrap();
        let invalid = || io::Error::from_raw_os_error(libc::EINVAL);
        let error = gone_or(&here, invalid());
        assert_eq!(error.raw_os_error(), Some(libc::EINVAL));
        assert!(!is_passing(&error) && !is_abandoned(&error));

        drop(there);
        wait_until_gone(&here);
        assert_eq!(gone_or(&here, invalid()).kind(), ErrorKind::NotConnected);
        let other = gone_or(&here, io::Error::from_raw_os_error(libc::EDOM));
        assert_eq!(other.raw_os_error(), Some(libc::EDOM));
    }

    /// The lock says there's one, which hasn't its socket yet or no longer
    #[test]
    fn nobody_takes_the_place_of_one_without_its_socket() {
        let (_dir, places) = places();
        let lock = Lock::take(&places.lock).unwrap().unwrap();
        assert!(claim_at(&places, Duration::ZERO).is_err());
        assert!(!places.socket.exists());
        drop(lock);
        own(&places);
    }

    /// What it sends is read to its end, or it would take this one for gone, and nothing in it counts
    #[test]
    fn any_message_only_shows_the_window() {
        let (_dir, places) = places();
        let instance = own(&places);
        let long = vec![b'x'; 1 << 20];
        for shows in [true, false] {
            let (asks, asked) = mpsc::channel();
            instance.listen(move || asks.send(()).is_ok() && shows);
            for message in [
                &b"/home\0\0conduit\0--autostart\0--leyline-http-url\0http://127.0.0.1:1"[..],
                b"",
                b"\xff\xfe",
                &long,
            ] {
                let mut stream = UnixStream::connect(&places.socket).unwrap();
                stream.write_all(message).unwrap();
                stream.shutdown(Shutdown::Write).unwrap();
                asked.recv_timeout(PATIENCE).unwrap();
                let mut answer = Vec::new();
                stream.read_to_end(&mut answer).unwrap();
                assert_eq!(answer, [u8::from(shows)]);
            }
            assert!(asked.try_recv().is_err());
        }
    }

    /// The test would never end otherwise
    #[test]
    fn it_ends_with_someone_still_talking() {
        let (dir, places) = places();
        let mut instance = own(&places);
        let (asks, asked) = mpsc::channel();
        instance.listen(move || asks.send(()).is_ok());
        let mut talks = UnixStream::connect(&places.socket).unwrap();
        talks.write_all(b"/home").unwrap();
        asked.recv_timeout(PATIENCE).unwrap();
        instance.release();
        // The thread had the only other end
        assert!(asked.recv().is_err());
        assert_eq!(left(&dir), 0);
    }

    /// Another process, as this same test, with a temporary directory of its own
    #[test]
    fn processes_with_other_temporary_directories_find_each_other() {
        if let Ok(id) = std::env::var(CHILD) {
            let claimed = super::super::claim(&id).unwrap();
            println!("owns: {}", matches!(claimed, Claim::Owner(_)));
            return;
        }
        let id = id();
        let owns = || {
            let dir = tempfile::tempdir().unwrap();
            let name = std::thread::current().name().unwrap().to_owned();
            let ran = Command::new(std::env::current_exe().unwrap())
                .args([&name, "--exact", "--nocapture"])
                .env(CHILD, &id)
                .env("TMPDIR", dir.path())
                .output()
                .unwrap();
            let said = String::from_utf8(ran.stdout).unwrap();
            assert!(ran.status.success() && said.contains("owns: "), "{said}");
            said.contains("owns: true")
        };
        let instance = super::super::tests::own(&id);
        assert!(!owns());
        drop(instance);
        assert!(owns());
    }

    /// An older version on the other side of `id`: `shown` gets the arguments and the directory it was told, each time it
    /// shows its window. It ends with `end`.
    fn is_heard_by_an_older_version(
        id: &str,
        shown: &mpsc::Receiver<(Vec<String>, String)>,
        end: impl FnOnce(),
    ) {
        let claim = || super::super::claim(id).unwrap();
        assert!(matches!(claim(), Claim::Taken));
        let (args, cwd) = shown.recv_timeout(PATIENCE).unwrap();
        assert_eq!((args, cwd), (vec!["conduit".to_string()], String::new()));
        assert!(shown.try_recv().is_err(), "once");
        end();
        assert!(!Places::of(id).socket.exists());
        assert!(matches!(claim(), Claim::Owner(_)));
    }

    /// Conduit 0.3.0 and before, with what tauri-plugin-single-instance 2.5.5 does there: its socket's name, that it reads a
    /// message to its end and splits it, and that it closes without an answer
    #[test]
    fn a_published_version_hears_it() {
        assert_eq!(
            Places::of("com.shoma.conduit").socket,
            Path::new("/tmp/com_shoma_conduit_si.sock")
        );
        let id = id();
        let socket = Places::of(&id).socket;
        let listener = UnixListener::bind(&socket).unwrap();
        let (shows, shown) = mpsc::channel();
        let hears = std::thread::spawn(move || loop {
            let mut heard = String::new();
            let (mut stream, _) = listener.accept().unwrap();
            stream.read_to_string(&mut heard).unwrap();
            if heard == "end" {
                return;
            }
            let (cwd, args) = heard.split_once("\0\0").unwrap_or_default();
            let args = args.split('\0').map(String::from).collect();
            shows.send((args, cwd.to_string())).unwrap();
        });
        is_heard_by_an_older_version(&id, &shown, || {
            let mut stream = UnixStream::connect(&socket).unwrap();
            stream.write_all(b"end").unwrap();
            drop(stream);
            hears.join().unwrap();
            fs::remove_file(&socket).unwrap();
        });
    }

    /// The real plugin, in an app that never starts, with an identifier of its own. It goes with the plugin.
    #[test]
    fn an_older_version_hears_it() {
        use tauri::test::{mock_builder, mock_context, noop_assets};

        let id = id();
        let mut context = mock_context(noop_assets());
        context.config_mut().identifier = id.clone();
        let (shows, shown) = mpsc::channel();
        let app = mock_builder()
            .plugin(tauri_plugin_single_instance::init(move |_, args, cwd| {
                shows.send((args, cwd)).unwrap();
            }))
            .build(context)
            .unwrap();
        // It binds its socket in a task, and the file is there before anyone listens: it does once it has heard something
        let socket = Places::of(&id).socket;
        let deadline = Instant::now() + PATIENCE;
        let first = loop {
            match UnixStream::connect(&socket) {
                Ok(stream) => break stream,
                Err(error) => assert!(is_abandoned(&error), "{error}"),
            }
            assert!(Instant::now() < deadline, "the plugin uses another name");
            std::thread::yield_now();
        };
        first.shutdown(Shutdown::Write).unwrap();
        let heard = shown.recv_timeout(PATIENCE).unwrap();
        assert_eq!(heard, (vec![String::new()], String::new()));

        is_heard_by_an_older_version(&id, &shown, || {
            tauri_plugin_single_instance::destroy(app.handle());
        });
    }
}
