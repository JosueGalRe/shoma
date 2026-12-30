//! The names the view and `mod.rs` talk with, over NSH's `HostChannel`.

// To the view
pub const CONNECTION: &str = "connection";
pub const CODE: &str = "code";
/// Whether the code and the QR are drawn, or nothing in their place
pub const CODE_VISIBLE: &str = "code-visible";
pub const WEB_URL: &str = "web-url";
pub const LANGUAGE: &str = "language";
/// Asks for `PRESENTABLE` once what was sent before it is drawn, with the same data. To minimize the window on macOS, once
/// it's on the screen.
pub const PRESENT: &str = "present";
pub const APPROVAL_REQUESTED: &str = crate::approvals::REQUESTED;
pub const APPROVAL_EXPIRED: &str = crate::approvals::EXPIRED;
/// The approved devices, or `null` when they can't be read
pub const DEVICES: &str = "devices";
/// How a `REVOKE_DEVICE` ended: its `attempt`, and whether the device is `revoked`
pub const REVOKE_ENDED: &str = "revoke-ended";
/// The installed version of Conduit
pub const VERSION: &str = "version";
/// Whether Conduit starts with the system (`enabled`, `null` when it can't be read). After a `SET_AUTOSTART`, also its
/// `attempt` and whether it `failed`.
pub const AUTOSTART: &str = "autostart";
/// How a `CHECK_UPDATE` ended: its `attempt`, whether it `failed`, and the new `version` if there's one
pub const UPDATE_CHECKED: &str = "update-checked";
/// How the update goes (`updates::Status`), or `null` when there's none to show
pub const UPDATE: &str = "update";
/// The user closed the window
pub const CLOSED: &str = "closed";

// From the view
pub const RETRY: &str = "retry";
pub const CLOSE: &str = "close";
pub const DRAG: &str = "drag";
pub const APPROVAL_ANSWER: &str = "approval-answer";
pub const PRESENTABLE: &str = "presentable";
/// The system's text size, relative to its default
pub const TEXT_SCALE: &str = "text-scale";
/// The tag of the language the view speaks, chosen or the system's: as it starts, and each time it changes
pub const SPEAKS: &str = "speaks";
/// Asks for `DEVICES`
pub const LIST_DEVICES: &str = "list-devices";
/// The `identity` of a device to revoke, and the number of the `attempt`, which comes back in `REVOKE_ENDED`
pub const REVOKE_DEVICE: &str = "revoke-device";
/// The language the user chose; `LANGUAGE` follows
pub const SET_LANGUAGE: &str = "set-language";
/// Asks for `AUTOSTART`
pub const READ_AUTOSTART: &str = "read-autostart";
/// Whether to `enable` it, and the number of the `attempt`, which comes back in `AUTOSTART`
pub const SET_AUTOSTART: &str = "set-autostart";
/// The number of the attempt, which comes back in `UPDATE_CHECKED`
pub const CHECK_UPDATE: &str = "check-update";
/// The version the user accepts, which is the one in `UPDATE`
pub const INSTALL_UPDATE: &str = "install-update";
/// The version the user leaves for later
pub const DISMISS_UPDATE: &str = "dismiss-update";
