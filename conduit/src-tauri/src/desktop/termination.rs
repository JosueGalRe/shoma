//! What Tao leaves out of AppKit's: that the app may refuse to terminate, and a turn of the main thread out of its own
//! handler. It keeps a lock while it hears an event, which AppKit's `terminate:` or a click on the Dock's icon would wait
//! for on that same thread.

use std::{cell::RefCell, ffi::c_void};

use block2::RcBlock;
use nsh_platform_macos::{
    objc2::{
        ffi::class_addMethod,
        runtime::{AnyObject, Imp, Sel},
        sel, MainThreadMarker,
    },
    objc2_app_kit::{NSApplication, NSApplicationTerminateReply},
    objc2_foundation::NSRunLoop,
};

use super::Desktop;

thread_local! {
    static APP: RefCell<Option<Desktop>> = const { RefCell::new(None) };
}

/// Has AppKit ask `app` before it terminates. Main thread only, once the event loop exists.
pub fn ask(app: &Desktop) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    APP.set(Some(app.clone()));
    let ns_app = NSApplication::sharedApplication(mtm);
    let Some(delegate) = ns_app.delegate() else {
        return tracing::error!("Tao has no delegate");
    };
    let object: &AnyObject = (*delegate).as_ref();
    let class = std::ptr::from_ref(object.class()).cast_mut();
    let answer: unsafe extern "C-unwind" fn(&AnyObject, Sel, &AnyObject) -> _ = should_terminate;
    // SAFETY: Tao's own class, which hasn't the method, and a function with the types it says: an `NSUInteger` for the
    // object, the selector and another object
    let added = unsafe {
        let answer = std::mem::transmute::<
            unsafe extern "C-unwind" fn(&AnyObject, Sel, &AnyObject) -> NSApplicationTerminateReply,
            Imp,
        >(answer);
        class_addMethod(
            class,
            sel!(applicationShouldTerminate:),
            answer,
            c"Q@:@".as_ptr(),
        )
    };
    if !added.as_bool() {
        tracing::error!("Tao has its own answer to AppKit's end");
    }
    // AppKit may only look at what a delegate answers as it gets it
    ns_app.setDelegate(None);
    ns_app.setDelegate(Some(&delegate));
}

unsafe extern "C-unwind" fn should_terminate(
    _: &AnyObject,
    _: Sel,
    _: &AnyObject,
) -> NSApplicationTerminateReply {
    let app = APP.with_borrow(Clone::clone);
    if app.is_none_or(|app| app.may_terminate()) {
        NSApplicationTerminateReply::TerminateNow
    } else {
        NSApplicationTerminateReply::TerminateCancel
    }
}

/// Has `run_alone` called once, as soon as Tao is done with this event. It wakes AppKit's loop and not Tao's: Tao takes
/// its own events until there are none, so another one from here would come right back, and AppKit would never go on.
pub fn ask_for_a_turn(app: &Desktop) {
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRunLoopGetMain() -> *mut c_void;
        fn CFRunLoopWakeUp(run_loop: *mut c_void);
    }

    let app = app.clone();
    let block = RcBlock::new(move || app.run_alone());
    // SAFETY: only the main thread handles what's left for it, and it's where the block runs. The main run loop is never
    // released, and any thread may wake it.
    unsafe {
        NSRunLoop::mainRunLoop().performBlock(&block);
        CFRunLoopWakeUp(CFRunLoopGetMain());
    }
}
