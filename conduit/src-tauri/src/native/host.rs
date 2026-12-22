//! The names the view and `mod.rs` talk with, over NSH's `HostChannel`.

// To the view
pub const CONNECTION: &str = "connection";
pub const CODE: &str = "code";
pub const WEB_URL: &str = "web-url";
pub const LANGUAGE: &str = "language";

// From the view
pub const RETRY: &str = "retry";
pub const SETTINGS: &str = "settings";
pub const CLOSE: &str = "close";
pub const DRAG: &str = "drag";
/// The system's text size, relative to its default
pub const TEXT_SCALE: &str = "text-scale";
