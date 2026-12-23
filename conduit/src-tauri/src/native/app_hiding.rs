//! What Tauri's window events don't tell on macOS: the whole app hides (⌘H, its menu, "Hide Others"), or a window is
//! minimized. And which app a request interrupts.

use std::ptr::NonNull;

use block2::RcBlock;
use nsh_platform_macos::{
    objc2::{available, msg_send, rc::Retained, runtime::AnyObject, ClassType, MainThreadMarker},
    objc2_app_kit::{
        NSApplication, NSApplicationActivationOptions, NSApplicationDidHideNotification,
        NSApplicationDidResignActiveNotification, NSApplicationDidUnhideNotification,
        NSRunningApplication, NSWindowDidDeminiaturizeNotification,
        NSWindowDidMiniaturizeNotification, NSWorkspace,
    },
    objc2_foundation::{NSNotification, NSNotificationCenter, NSNotificationName},
};
use tauri::{AppHandle, Runtime};

/// Follows the app as it hides, comes back and leaves the front, until it exits. Main thread only, where AppKit posts.
pub fn follow<R: Runtime>(app: &AppHandle<R>) {
    // SAFETY: AppKit's own names
    let (hid, unhid, resigned) = unsafe {
        (
            NSApplicationDidHideNotification,
            NSApplicationDidUnhideNotification,
            NSApplicationDidResignActiveNotification,
        )
    };
    observe(app, None, hid, |app| super::app_hidden(app, true));
    observe(app, None, unhid, |app| super::app_hidden(app, false));
    observe(app, None, resigned, |app| super::app_left(app));
}

/// Follows the native window as it is minimized and restored, like `follow`
pub fn follow_minimizing<R: Runtime>(app: &AppHandle<R>, window: &AnyObject) {
    // SAFETY: AppKit's own names
    let (minimized, restored) = unsafe {
        (
            NSWindowDidMiniaturizeNotification,
            NSWindowDidDeminiaturizeNotification,
        )
    };
    observe(app, Some(window), minimized, |app| {
        super::resized(app, true)
    });
    observe(app, Some(window), restored, |app| {
        super::resized(app, false)
    });
}

fn observe<R: Runtime>(
    app: &AppHandle<R>,
    sender: Option<&AnyObject>,
    name: &NSNotificationName,
    changed: fn(&AppHandle<R>),
) {
    let app = app.clone();
    let block = RcBlock::new(move |_: NonNull<NSNotification>| changed(&app));
    // SAFETY: the block runs where AppKit posts, the main thread, and the center keeps it with its observer
    unsafe {
        NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(name),
            sender,
            None,
            &block,
        );
    }
}

/// A window of a hidden app doesn't come to the front on its own
pub fn unhide<R: Runtime>(app: &AppHandle<R>) {
    let hidden =
        MainThreadMarker::new().is_some_and(|mtm| NSApplication::sharedApplication(mtm).isHidden());
    if hidden {
        let _ = app.show();
    }
}

/// Whether the user is in another app, which a window coming back would take the focus from
pub fn is_user_elsewhere() -> bool {
    MainThreadMarker::new().is_some_and(|mtm| !NSApplication::sharedApplication(mtm).isActive())
}

/// Whether a window or panel of this app has the keyboard, also those Tauri doesn't know, such as About
pub fn has_key_window() -> bool {
    MainThreadMarker::new()
        .is_some_and(|mtm| NSApplication::sharedApplication(mtm).keyWindow().is_some())
}

/// The process of the app in front, which may be this one
pub fn front_app() -> Option<i32> {
    MainThreadMarker::new()?;
    let front = NSWorkspace::sharedWorkspace().frontmostApplication()?;

    Some(process_of(&front))
}

pub fn own_process() -> i32 {
    process_of(&NSRunningApplication::currentApplication())
}

fn process_of(app: &NSRunningApplication) -> i32 {
    // SAFETY: a plain getter of a `pid_t`, which the bindings leave out without their `libc` feature
    unsafe { msg_send![app, processIdentifier] }
}

/// Puts the app `process` in front, as this one, which has the focus, gives it up
pub fn give_back(process: i32) {
    // SAFETY: takes a `pid_t` and returns the app, or nil once it quit; left out of the bindings as in `process_of`
    let app: Option<Retained<NSRunningApplication>> = unsafe {
        msg_send![NSRunningApplication::class(), runningApplicationWithProcessIdentifier: process]
    };
    let (Some(mtm), Some(app)) = (MainThreadMarker::new(), app) else {
        return;
    };
    let options = NSApplicationActivationOptions::empty();
    if available!(macos = 14.0) {
        NSApplication::sharedApplication(mtm).yieldActivationToApplication(&app);
        app.activateFromApplication_options(&NSRunningApplication::currentApplication(), options);
    } else {
        app.activateWithOptions(options);
    }
}
