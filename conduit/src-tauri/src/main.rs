#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use conduit::{
    approvals,
    host::TauriHost,
    installation, manager, persistence,
    preferences::{Preferences, PreferencesFile},
    webview_window,
};
use tauri::Manager;
use tracing_subscriber::{fmt, layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

#[cfg(desktop)]
use conduit::tray;

#[tauri::command]
fn get_hub_code() -> Option<String> {
    persistence::get_hub_code().unwrap_or(None)
}

#[tauri::command]
async fn get_connection_state(
    manager: tauri::State<'_, manager::ConnectionManager>,
) -> Result<manager::ConnectionSnapshot, String> {
    let manager = manager.inner().clone();
    Ok(manager.connection_snapshot().await)
}

#[tauri::command]
async fn open_about_window(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::{Manager, WebviewWindowBuilder};

    if let Some(window) = app.get_webview_window("about") {
        let _ = window.set_focus();
        return Ok(());
    }

    let _window =
        WebviewWindowBuilder::new(&app, "about", tauri::WebviewUrl::App("about.html".into()))
            .title("About Sho'ma")
            .inner_size(400.0, 500.0)
            .center()
            .decorations(true)
            .resizable(false)
            .build()
            .map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
fn show_notification(app: tauri::AppHandle, text: String) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app
        .notification()
        .builder()
        .title("Sho'ma Conduit")
        .body(text)
        .show();
}

#[tauri::command]
fn resolve_device_approval(
    approvals: tauri::State<'_, approvals::Approvals>,
    approval_id: String,
    approved: bool,
) {
    approvals.resolve(&approval_id, approved);
}

#[tauri::command]
fn list_approved_devices() -> Result<Vec<persistence::DeviceEntry>, String> {
    persistence::list_approved_devices().map_err(|e| e.to_string())
}

#[tauri::command]
fn check_autostart(startup: tauri::State<'_, webview_window::Startup>) -> bool {
    startup.autostart
}

#[tauri::command]
fn check_native(startup: tauri::State<'_, webview_window::Startup>) -> bool {
    startup.native
}

/// Whether the webview may install an update
#[tauri::command]
fn can_install_update(app: tauri::AppHandle) -> bool {
    installation::check(&app.config().identifier)
        .inspect_err(|error| tracing::error!(%error, "nothing to install an update over"))
        .is_ok()
}

/// The preferences the webview has, as it starts and each time the user changes one there. Gives the ones that count.
#[tauri::command(async)]
fn import_preferences(app: tauri::AppHandle, webview: Preferences) -> Preferences {
    let preferences = app.state::<PreferencesFile>().import(webview);
    #[cfg(native_window)]
    if webview_window::is_native(&app) {
        conduit::native::preferences_imported(&app);
    }

    preferences
}

/// The webview has its listeners for `events`
#[tauri::command]
fn webview_listening(app: tauri::AppHandle, events: Vec<String>) {
    webview_window::listening(&app, events);
}

#[tauri::command]
async fn revoke_device(
    manager: tauri::State<'_, manager::ConnectionManager>,
    identity: String,
) -> Result<(), String> {
    manager
        .revoke_device(&identity)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn reconnect_now(
    manager: tauri::State<'_, manager::ConnectionManager>,
) -> Result<(), String> {
    manager.reconnect_now().await;
    Ok(())
}

/// Only to stderr, so a fixture leaves nothing in the user's own directory
#[cfg(all(native_window, feature = "nsh-fixtures"))]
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
#[cfg(all(native_window, feature = "nsh-fixtures"))]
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

const APP_ID: &str = "com.shoma.conduit";
const APP_NAME: &str = "Sho'ma Conduit";

#[cfg(windows)]
fn set_app_user_model_id() {
    use std::os::windows::ffi::OsStrExt;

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

#[cfg(desktop)]
fn spawn_daily_update_check(app: tauri::AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }

    use serde::Serialize;
    use std::time::Duration;
    use tauri_plugin_updater::UpdaterExt;
    use tokio::time::{interval, MissedTickBehavior};

    #[derive(Clone, Serialize)]
    struct UpdateAvailablePayload {
        version: String,
        date: Option<String>,
        notes: Option<String>,
    }

    tauri::async_runtime::spawn(async move {
        let mut ticker = interval(Duration::from_secs(86400));
        ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);

        loop {
            ticker.tick().await;

            #[cfg(native_window)]
            if webview_window::is_native(&app) {
                conduit::native::check_updates(&app).await;
                continue;
            }

            match app.updater_builder().build() {
                Ok(updater) => match updater.check().await {
                    Ok(Some(update)) => {
                        tracing::info!(version = %update.version, "update available");
                        let payload = UpdateAvailablePayload {
                            version: update.version.to_string(),
                            date: update.date.map(|date| date.to_string()),
                            notes: update.body.clone(),
                        };

                        webview_window::send(
                            &app,
                            "conduit://update-available",
                            serde_json::json!(payload),
                        );
                    }
                    Ok(None) => tracing::info!("no update available"),
                    Err(error) => tracing::error!(%error, "update check failed"),
                },
                Err(error) => tracing::error!(%error, "failed to build updater"),
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
fn main() {
    set_app_user_model_id();
    let context = || tauri::generate_context!();

    #[cfg(all(native_window, feature = "nsh-fixtures"))]
    {
        let args: Vec<String> = std::env::args().collect();
        if let Some(fixture) = find_fixture(&args) {
            init_fixture_logging();
            let language = find_arg(&args, "--language");
            if let Err(error) = conduit::native::fixtures::run(context(), &fixture, language) {
                eprintln!("{error}");
                std::process::exit(2);
            }
            return;
        }
    }

    let _log_guard = init_logging();
    let (hub_http_url, hub_ws_url) = resolve_hub_urls();
    let loom_web_url = resolve_loom_web_url();
    tracing::info!("Rift HTTP URL: {hub_http_url}");
    tracing::info!("Rift WS URL: {hub_ws_url}");
    tracing::info!("Loom Web URL: {loom_web_url}");

    let is_autostart = std::env::args().any(|arg| arg == "--autostart");
    // Before anything of Tauri, which isn't there with `--tao`. Both hosts of this build tell who's the only one the same
    // way, as Tauri's plugin decides it before it can be heard.
    #[cfg(all(native_window, feature = "nsh-fixtures"))]
    let mut instance = match conduit::desktop::claim() {
        Ok(instance) if std::env::args().any(|arg| arg == "--tao") => {
            let start = conduit::desktop::Start {
                is_autostart,
                hub_http_url,
                hub_ws_url,
                loom_web_url,
                log: Some(_log_guard),
            };
            conduit::desktop::run(start, instance)
        }
        Ok(instance) => instance,
        Err(code) => {
            drop(_log_guard);
            std::process::exit(code);
        }
    };
    let is_native = cfg!(native_window) && std::env::args().any(|arg| arg == "--nsh");

    let builder = tauri::Builder::default();
    #[cfg(all(native_window, target_os = "macos"))]
    let builder = if is_native {
        conduit::native::close_menu::install(builder)
    } else {
        builder
    };
    let builder = if cfg!(all(native_window, feature = "nsh-fixtures")) {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::show_main_window(app);
        }))
    };
    let app = builder
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                tracing::info!("main window hidden to system tray");
            }
        })
        .setup(move |app| {
            #[cfg(desktop)]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.remove_menu();

                if is_autostart || is_native {
                    let _ = window.hide();
                    tracing::info!("keeping the webview window hidden");
                } else if let Ok(Some(monitor)) = window.primary_monitor() {
                    let work_area = monitor.work_area();
                    let window_size = window
                        .outer_size()
                        .unwrap_or(tauri::PhysicalSize::new(400, 320));
                    let x = work_area.position.x + (work_area.size.width as i32)
                        - (window_size.width as i32);
                    let y = work_area.position.y + (work_area.size.height as i32)
                        - (window_size.height as i32);
                    let _ = window.set_position(tauri::Position::Physical(
                        tauri::PhysicalPosition::new(x, y),
                    ));
                }
            }

            tray::setup_tray(app.handle())?;
            let connection_manager = manager::ConnectionManager::with_urls(
                TauriHost(app.handle().clone()),
                app.state::<approvals::Approvals>().inner().clone(),
                hub_http_url.clone(),
                hub_ws_url.clone(),
                loom_web_url.clone(),
            );
            app.manage(connection_manager.clone());
            #[cfg(native_window)]
            if is_native {
                conduit::native::tauri_app::setup(app.handle(), &loom_web_url)?;
                if !is_autostart {
                    conduit::native::show(app.handle());
                }
            }
            let registration_manager = connection_manager.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = registration_manager.ensure_registered_access_code().await {
                    tracing::error!("failed to register Rift access code on startup: {error}");
                }
            });
            tauri::async_runtime::spawn(connection_manager.run());
            #[cfg(desktop)]
            spawn_daily_update_check(app.handle().clone());
            Ok(())
        })
        .manage(webview_window::Startup {
            autostart: is_autostart,
            native: is_native,
        })
        .manage(webview_window::Requests::default())
        .manage(approvals::Approvals::default())
        .manage(PreferencesFile::new(persistence::preferences_path().ok()))
        .invoke_handler(tauri::generate_handler![
            get_connection_state,
            get_hub_code,
            import_preferences,
            can_install_update,
            check_autostart,
            check_native,
            list_approved_devices,
            open_about_window,
            reconnect_now,
            resolve_device_approval,
            revoke_device,
            show_notification,
            webview_listening
        ])
        .build(context())
        .expect("failed to build Sho'ma Conduit");

    #[cfg(all(native_window, feature = "nsh-fixtures"))]
    if let Err(code) = conduit::desktop::in_tauri::check(&instance) {
        instance.release();
        drop(_log_guard);
        std::process::exit(code);
    }

    app.run(move |_app, event| {
        #[cfg(all(native_window, feature = "nsh-fixtures"))]
        conduit::desktop::in_tauri::follow(&instance, _app, &event, tray::show_main_window);
        match event {
            tauri::RunEvent::ExitRequested { api, code, .. } if code.is_none() => {
                api.prevent_exit()
            }
            // A click on the Dock's icon
            #[cfg(all(native_window, target_os = "macos"))]
            tauri::RunEvent::Reopen { .. } => {
                conduit::native::show(_app);
            }
            #[cfg(native_window)]
            tauri::RunEvent::Exit => conduit::native::shutdown(),
            _ => {}
        }
    });
}

#[cfg(all(test, native_window, feature = "nsh-fixtures"))]
mod tests {
    use conduit::native::fixtures;

    use super::*;

    #[test]
    fn a_fixture_without_a_known_state_never_starts_conduit() {
        let find = |args: &str| {
            let args: Vec<_> = args.split(' ').map(String::from).collect();
            find_fixture(&args)
        };
        for args in [
            "conduit --fixture",
            "conduit --nsh --fixture",
            "conduit --fixture --language es",
            "conduit --fixture=connected",
            "conduit --fixture other",
        ] {
            let state = find(args).expect(args);
            assert!(fixtures::connection(&state).is_none(), "{args}");
        }
        assert_eq!(
            find("conduit --fixture connected --language es").as_deref(),
            Some("connected")
        );
        for args in ["conduit", "conduit --nsh --language es"] {
            assert_eq!(find(args), None, "{args}");
        }
    }
}
