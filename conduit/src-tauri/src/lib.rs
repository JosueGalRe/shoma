pub mod approvals;
pub mod crypto;
pub mod host;
pub mod installation;
pub mod lcu;
pub mod live_client;
pub mod manager;
pub mod mobile;
pub mod persistence;
pub mod preferences;
pub mod protocol;
mod registration;
pub mod rift;
pub mod webview_window;

#[cfg(desktop)]
pub mod tray;

#[cfg(native_window)]
pub mod native;

#[cfg(all(native_window, feature = "nsh-fixtures"))]
pub mod desktop;

#[cfg(native_window)]
pub mod updater;

#[cfg(native_window)]
pub mod updates;
