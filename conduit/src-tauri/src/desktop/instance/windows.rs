//! The plugin's mutex, and its hidden window for the messages, both with the app's identifier.

use std::{
    cell::RefCell,
    io,
    ptr::{null, null_mut},
    sync::Arc,
    time::{Duration, Instant},
};

use windows_sys::Win32::{
    Foundation::{
        CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE, HWND, LPARAM, LRESULT, WPARAM,
    },
    System::{
        DataExchange::COPYDATASTRUCT, LibraryLoader::GetModuleHandleW, Threading::CreateMutexW,
    },
    UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2},
    UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, CreateWindowExW, DefWindowProcW, DestroyWindow, FindWindowW,
        GetWindowThreadProcessId, RegisterClassExW, SendMessageTimeoutW, SMTO_NORMAL, WM_COPYDATA,
        WNDCLASSEXW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
        WS_POPUP,
    },
};

use super::{no_answer, Asked, Claim, PAUSE};

/// The plugin's oldest message, which all its versions take: a directory and the arguments between `|`, and a NUL
const MESSAGE: usize = 1542;
const MESSAGE_NUL: usize = 1543;

thread_local! {
    /// The window's, on its thread
    static ASKED: RefCell<Asked> = RefCell::default();
}

/// Belongs to the thread that claimed it, whose event loop takes the messages
pub struct Instance(Option<Held>);

/// In the order they go: the window first, so nobody asks one that is gone
struct Held {
    _window: Window,
    _mutex: Mutex,
}

struct Mutex(HANDLE);

impl Drop for Mutex {
    fn drop(&mut self) {
        // SAFETY: this one's own handle
        unsafe { CloseHandle(self.0) };
    }
}

struct Window(HWND);

impl Drop for Window {
    fn drop(&mut self) {
        // SAFETY: this thread's own window
        unsafe { DestroyWindow(self.0) };
        ASKED.take();
    }
}

struct Names {
    class: Vec<u16>,
    title: Vec<u16>,
    mutex: Vec<u16>,
}

impl Names {
    fn of(id: &str) -> Self {
        let [class, title, mutex] = ["sic", "siw", "sim"].map(|name| wide(&format!("{id}-{name}")));

        Self {
            class,
            title,
            mutex,
        }
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

pub(super) fn claim_within(id: &str, patience: Duration) -> io::Result<Claim> {
    claim_as(&Names::of(id), patience)
}

fn claim_as(names: &Names, patience: Duration) -> io::Result<Claim> {
    let deadline = Instant::now() + patience;
    loop {
        // SAFETY: a name that ends in NUL
        let (mutex, error) = unsafe {
            let mutex = CreateMutexW(null(), 1, names.mutex.as_ptr());
            (mutex, GetLastError())
        };
        if mutex.is_null() {
            return Err(io::Error::from_raw_os_error(error.cast_signed()));
        }
        let mutex = Mutex(mutex);
        if error != ERROR_ALREADY_EXISTS {
            return Ok(Claim::Owner(Instance(Some(Held {
                _window: create_window(&names.class, &names.title)?,
                _mutex: mutex,
            }))));
        }
        // Not kept while it waits: the other may be ending, and this one would pass for it
        drop(mutex);
        // SAFETY: names that end in NUL
        let window = unsafe { FindWindowW(names.class.as_ptr(), names.title.as_ptr()) };
        if !window.is_null() && ask(window, deadline) {
            return Ok(Claim::Taken);
        }
        if Instant::now() >= deadline {
            return Err(no_answer());
        }
        std::thread::sleep(PAUSE);
    }
}

/// Whether it shows itself, which the plugin always says. Not if it's ending, or didn't take the message in time.
fn ask(window: HWND, deadline: Instant) -> bool {
    let left = deadline.saturating_duration_since(Instant::now());
    let left = u32::try_from(left.max(PAUSE).as_millis()).unwrap_or(u32::MAX);
    let message = b"|conduit\0";
    let data = COPYDATASTRUCT {
        dwData: MESSAGE,
        cbData: message.len() as u32,
        lpData: message.as_ptr().cast_mut().cast(),
    };
    // SAFETY: the message outlives the call, which waits for its answer
    unsafe {
        let mut answer = 0;
        // Only the app the user has just opened may come to the front, and it passes that on
        let mut process = 0;
        GetWindowThreadProcessId(window, &raw mut process);
        if process != 0 {
            AllowSetForegroundWindow(process);
        }
        let sent = SendMessageTimeoutW(
            window,
            WM_COPYDATA,
            0,
            (&raw const data) as LPARAM,
            SMTO_NORMAL,
            left,
            &raw mut answer,
        );

        sent != 0 && answer == 1
    }
}

fn create_window(class: &[u16], title: &[u16]) -> io::Result<Window> {
    // SAFETY: names that end in NUL and outlive the calls, and a procedure of this module
    let window = unsafe {
        // As Tao does for its own, but it's only for sure before the process has any window
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let module = GetModuleHandleW(null());
        RegisterClassExW(&WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(window_proc),
            hInstance: module,
            lpszClassName: class.as_ptr(),
            ..std::mem::zeroed()
        });

        // Never shown, nor in the taskbar
        CreateWindowExW(
            WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW,
            class.as_ptr(),
            title.as_ptr(),
            WS_POPUP,
            0,
            0,
            0,
            0,
            null_mut(),
            null_mut(),
            module,
            null(),
        )
    };
    if window.is_null() {
        return Err(io::Error::last_os_error());
    }

    Ok(Window(window))
}

unsafe extern "system" fn window_proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if message != WM_COPYDATA {
        // SAFETY: the arguments as they came
        return unsafe { DefWindowProcW(window, message, wparam, lparam) };
    }
    // SAFETY: what comes with this message, alive until it's answered
    let kind = unsafe { (lparam as *const COPYDATASTRUCT).as_ref() }.map(|data| data.dwData);
    match kind {
        Some(MESSAGE | MESSAGE_NUL) => {
            let show = ASKED.with_borrow_mut(Asked::ask);
            show.is_none_or(|show| show()).into()
        }
        _ => 1,
    }
}

impl Instance {
    /// Calls `show` for each one that asks, on the thread that claimed it. If any did before, once. It gives `false` once
    /// it's too late to show anything.
    pub fn listen(&self, show: impl Fn() -> bool + Send + Sync + 'static) {
        if let Some(show) = ASKED.with_borrow_mut(|asked| asked.listen(Arc::new(show))) {
            show();
        }
    }

    /// Always: the mutex has only one owner, whatever its version
    pub fn is_heard(&self) -> io::Result<bool> {
        Ok(true)
    }

    /// Lets another one be the only one
    pub fn release(&mut self) {
        self.0 = None;
    }
}

#[cfg(test)]
pub(super) fn pump() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, PeekMessageW, MSG, PM_REMOVE,
    };

    // SAFETY: a local message, for this thread's windows
    unsafe {
        let mut message: MSG = std::mem::zeroed();
        while PeekMessageW(&raw mut message, null_mut(), 0, 0, PM_REMOVE) != 0 {
            DispatchMessageW(&raw const message);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc,
    };

    use windows_sys::Win32::System::Threading::{CreateEventW, OpenMutexW};

    use super::{
        super::tests::{id, own},
        *,
    };

    fn window_of(names: &Names) -> HWND {
        // SAFETY: names that end in NUL
        unsafe { FindWindowW(names.class.as_ptr(), names.title.as_ptr()) }
    }

    fn has_mutex(names: &Names) -> bool {
        const SYNCHRONIZE: u32 = 0x0010_0000;

        // SAFETY: a name that ends in NUL, and a handle of its own
        unsafe {
            let mutex = OpenMutexW(SYNCHRONIZE, 0, names.mutex.as_ptr());
            !mutex.is_null() && CloseHandle(mutex) != 0
        }
    }

    /// What an older version, with tauri-plugin-single-instance, sends to this thread's window, and its answer
    fn send(names: &Names, kind: usize, message: &[u8]) -> usize {
        let data = COPYDATASTRUCT {
            dwData: kind,
            cbData: message.len() as u32,
            lpData: message.as_ptr().cast_mut().cast(),
        };
        let mut answer = usize::MAX;
        // SAFETY: the message outlives the call, to a window of this thread
        unsafe {
            SendMessageTimeoutW(
                window_of(names),
                WM_COPYDATA,
                0,
                (&raw const data) as LPARAM,
                SMTO_NORMAL,
                1000,
                &raw mut answer,
            )
        };

        answer
    }

    #[test]
    #[ignore = "creates windows: only in a guest, with --include-ignored"]
    fn an_older_version_finds_it_and_any_message_only_shows_the_window() {
        let id = id();
        let names = Names::of(&id);
        let mut instance = own(&id);
        assert!(!window_of(&names).is_null() && has_mutex(&names));

        let arguments = b"C:\\\0conduit.exe\0--leyline-http-url\0http://127.0.0.1:1";
        assert_eq!(send(&names, MESSAGE_NUL, arguments), 1);
        let shown = Arc::new(AtomicUsize::default());
        let counted = shown.clone();
        // One came before anyone listened, and the last one comes too late
        instance.listen(move || counted.fetch_add(1, Ordering::SeqCst) < 6);
        let mut answers = Vec::new();
        for message in [&arguments[..], b"", b"\xff"] {
            answers.push(send(&names, MESSAGE_NUL, message));
            answers.push(send(&names, MESSAGE, message));
        }
        assert_eq!(answers, [1, 1, 1, 1, 1, 0]);
        // Not one of the plugin's
        assert_eq!(send(&names, 1, arguments), 1);
        assert_eq!(shown.load(Ordering::SeqCst), 7);

        instance.release();
        assert!(window_of(&names).is_null() && !has_mutex(&names));
    }

    #[test]
    #[ignore = "creates windows: only in a guest, with --include-ignored"]
    fn without_the_mutex_or_the_window_it_isnt_the_only_one() {
        let id = id();
        let names = Names::of(&id);
        // SAFETY: a name that ends in NUL
        let other = unsafe { CreateEventW(null(), 1, 0, names.mutex.as_ptr()) };
        assert!(!other.is_null());
        assert!(claim_as(&names, Duration::ZERO).is_err(), "it has no mutex");
        assert!(window_of(&names).is_null());
        // SAFETY: from above
        unsafe { CloseHandle(other) };

        // No class has such a name
        let nameless = Names {
            class: wide(""),
            ..Names::of(&id)
        };
        assert!(claim_as(&nameless, Duration::ZERO).is_err(), "no window");
        assert!(!has_mutex(&names), "it kept the mutex");
        own(&id);
    }

    /// It has its window, but takes no messages
    #[test]
    #[ignore = "creates windows: only in a guest, with --include-ignored"]
    fn nobody_takes_the_place_of_one_that_is_busy() {
        let id = id();
        let (ready, started) = mpsc::channel();
        let (end, ends) = mpsc::channel::<()>();
        let busy = {
            let id = id.clone();
            std::thread::spawn(move || {
                let _instance = own(&id);
                ready.send(()).unwrap();
                let _ = ends.recv();
            })
        };
        started.recv().unwrap();
        let claimed = claim_within(&id, Duration::ZERO).map(|_| ());
        assert_eq!(claimed.unwrap_err().kind(), io::ErrorKind::TimedOut);
        drop(end);
        busy.join().unwrap();
        own(&id);
    }
}
