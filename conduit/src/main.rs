#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![cfg_attr(not(native_window), allow(dead_code))]

use tracing_subscriber::{fmt, layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

/// Only to stderr, so a fixture leaves nothing in the user's own directory
#[cfg(feature = "nsh-fixtures")]
fn init_fixture_logging() {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("conduit=info"));
    fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr)
        .init();
}

fn init_logging() -> tracing_appender::non_blocking::WorkerGuard {
    let log_dir = dirs::data_dir()
        .unwrap_or_else(|| std::env::temp_dir())
        .join("Shoma")
        .join("logs");

    let _ = std::fs::create_dir_all(&log_dir);

    let file_appender = tracing_appender::rolling::daily(&log_dir, "conduit.log");
    let (non_blocking, guard) = tracing_appender::non_blocking(file_appender);

    let fmt_layer = fmt::layer()
        .with_writer(non_blocking)
        .with_ansi(false)
        .with_target(false)
        .with_thread_ids(false)
        .with_level(true)
        .with_timer(fmt::time::LocalTime::rfc_3339());

    let stderr_layer = fmt::layer()
        .with_writer(std::io::stderr)
        .with_ansi(true)
        .with_target(false)
        .with_thread_ids(false)
        .with_level(true)
        .with_timer(fmt::time::LocalTime::rfc_3339());

    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("conduit=info"));

    tracing_subscriber::registry()
        .with(filter)
        .with(fmt_layer)
        .with(stderr_layer)
        .init();

    guard
}

fn resolve_hub_urls() -> (String, String) {
    let args: Vec<String> = std::env::args().collect();

    let http_url = find_arg(&args, "--leyline-http-url")
        .or_else(|| std::env::var("LEYLINE_HUB_HTTP_URL").ok())
        .or_else(|| read_env_file("LEYLINE_HUB_HTTP_URL"))
        .or_else(|| option_env!("LEYLINE_HUB_HTTP_URL").map(|s| s.to_string()))
        .unwrap_or_else(|| "http://localhost:51001".to_string());

    let ws_url = find_arg(&args, "--leyline-ws-url")
        .or_else(|| std::env::var("LEYLINE_HUB_WS_URL").ok())
        .or_else(|| read_env_file("LEYLINE_HUB_WS_URL"))
        .or_else(|| option_env!("LEYLINE_HUB_WS_URL").map(|s| s.to_string()))
        .unwrap_or_else(|| "ws://localhost:51001/conduit".to_string());

    (http_url, ws_url)
}

fn resolve_loom_web_url() -> String {
    let args: Vec<String> = std::env::args().collect();

    find_arg(&args, "--loom-web-url")
        .or_else(|| std::env::var("LOOM_WEB_URL").ok())
        .or_else(|| read_env_file("LOOM_WEB_URL"))
        .or_else(|| option_env!("LOOM_WEB_URL").map(|s| s.to_string()))
        .unwrap_or_else(|| "http://localhost:5176".to_string())
}

fn find_arg(args: &[String], flag: &str) -> Option<String> {
    args.iter()
        .position(|arg| arg == flag)
        .and_then(|i| args.get(i + 1).cloned())
}

/// The state `--fixture` asks for. Without one it's an unknown state, not a normal start on the user's own data.
#[cfg(feature = "nsh-fixtures")]
fn find_fixture(args: &[String]) -> Option<String> {
    args.iter()
        .any(|arg| arg == "--fixture" || arg.starts_with("--fixture="))
        .then(|| find_arg(args, "--fixture").unwrap_or_default())
}

fn read_env_file(key: &str) -> Option<String> {
    let exe_path = std::env::current_exe().ok()?;
    let env_path = exe_path.parent()?.join(".env");
    let contents = std::fs::read_to_string(env_path).ok()?;

    for line in contents.lines() {
        let line = line.trim();
        if line.starts_with('#') || line.is_empty() {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            if k.trim() == key {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

#[cfg(windows)]
fn set_app_user_model_id() {
    use std::os::windows::ffi::OsStrExt;

    const APP_ID: &str = "com.shoma.conduit";

    #[link(name = "shell32")]
    extern "system" {
        fn SetCurrentProcessExplicitAppUserModelID(app_id: *const u16) -> i32;
    }

    let wide: Vec<u16> = std::ffi::OsStr::new(APP_ID)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    unsafe {
        SetCurrentProcessExplicitAppUserModelID(wide.as_ptr());
    }
}

#[cfg(not(windows))]
fn set_app_user_model_id() {}

/// Whether the system started it. `--nsh` is from when there was another app to choose, and changes nothing.
fn is_autostart(args: &[String]) -> bool {
    args.iter().any(|arg| arg == "--autostart")
}

/// Its app is only for macOS and Windows: anywhere else only the library is of use
#[cfg(not(native_window))]
fn main() {
    eprintln!("Conduit only runs on macOS and Windows");
    std::process::exit(1);
}

#[cfg(native_window)]
fn main() {
    set_app_user_model_id();
    let args: Vec<String> = std::env::args().collect();

    #[cfg(feature = "nsh-fixtures")]
    if let Some(fixture) = find_fixture(&args) {
        init_fixture_logging();
        let language = find_arg(&args, "--language");
        let Err(error) = conduit::desktop::fixture::run(&fixture, language);
        eprintln!("{error}");
        std::process::exit(2);
    }

    let log = init_logging();
    let (hub_http_url, hub_ws_url) = resolve_hub_urls();
    let loom_web_url = resolve_loom_web_url();
    tracing::info!("Leyline HTTP URL: {hub_http_url}");
    tracing::info!("Leyline WS URL: {hub_ws_url}");
    tracing::info!("Loom Web URL: {loom_web_url}");

    match conduit::desktop::claim() {
        Ok(instance) => {
            let start = conduit::desktop::Start {
                is_autostart: is_autostart(&args),
                hub_http_url,
                hub_ws_url,
                loom_web_url,
                log: Some(log),
            };
            conduit::desktop::run(start, instance)
        }
        Err(code) => {
            drop(log);
            std::process::exit(code);
        }
    }
}

#[cfg(all(test, native_window))]
mod tests {
    use super::*;

    fn args(line: &str) -> Vec<String> {
        line.split(' ').map(String::from).collect()
    }

    #[test]
    fn it_starts_with_its_window_unless_the_system_starts_it() {
        for (line, hidden) in [
            ("conduit", false),
            ("conduit --nsh", false),
            ("conduit --loom-web-url https://loom.example --nsh", false),
            ("conduit --autostart", true),
            ("conduit --nsh --autostart", true),
        ] {
            assert_eq!(is_autostart(&args(line)), hidden, "{line}");
            #[cfg(feature = "nsh-fixtures")]
            assert_eq!(find_fixture(&args(line)), None, "{line}");
        }
    }

    #[cfg(feature = "nsh-fixtures")]
    #[test]
    fn a_fixture_without_a_known_state_never_starts_conduit() {
        use conduit::native::fixtures;

        let find = |line: &str| find_fixture(&args(line));
        for args in [
            "conduit --fixture",
            "conduit --nsh --fixture",
            "conduit --fixture --language es",
            "conduit --fixture=connected",
            "conduit --fixture other",
            "conduit --fixture Connected",
            "conduit --fixture other --language es",
            "conduit --nsh --fixture other",
            "conduit --autostart --fixture other --nsh",
        ] {
            let state = find(args).expect(args);
            assert!(fixtures::connection(&state).is_none(), "{args}");
        }
        for args in [
            "conduit --fixture connected --language es",
            "conduit --nsh --fixture connected",
            "conduit --autostart --fixture connected --nsh",
        ] {
            assert_eq!(find(args).as_deref(), Some("connected"), "{args}");
        }
        for args in ["conduit", "conduit --nsh --language es"] {
            assert_eq!(find(args), None, "{args}");
        }
    }
}
