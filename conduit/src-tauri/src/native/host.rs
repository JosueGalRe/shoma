//! The names the view and `mod.rs` talk with, over NSH's `HostChannel`.

// To the view
pub const CONNECTION: &str = "connection";
pub const CODE: &str = "code";
/// Whether the code and the QR are drawn, or nothing in their place
pub const CODE_VISIBLE: &str = "code-visible";
pub const WEB_URL: &str = "web-url";
pub const LANGUAGE: &str = "language";
/// Asks for `PRESENTABLE` once what was sent before it is drawn, with the same data
pub const PRESENT: &str = "present";
pub const APPROVAL_REQUESTED: &str = crate::approvals::REQUESTED;
pub const APPROVAL_EXPIRED: &str = crate::approvals::EXPIRED;

// From the view
pub const RETRY: &str = "retry";
pub const SETTINGS: &str = "settings";
pub const CLOSE: &str = "close";
pub const DRAG: &str = "drag";
pub const APPROVAL_ANSWER: &str = "approval-answer";
pub const PRESENTABLE: &str = "presentable";
/// The system's text size, relative to its default
pub const TEXT_SCALE: &str = "text-scale";
