//! The double click on a title bar when the user has it minimize the window (System Settings). NSH minimizes it by itself
//! there, with the code still in sight, so this takes that click before the window does. NSH keeps the rest: the drag,
//! the single click and the other actions.
//!
//! Both clicks have to be on the same title bar. The first one may be a button's, which opens a dialog with a title bar of
//! its own right there: the second does nothing then, since NSH would minimize the window with it.

use std::{
    cell::Cell,
    ptr::{null_mut, NonNull},
    rc::Rc,
    sync::atomic::{AtomicBool, Ordering},
};

use block2::RcBlock;
use nsh_platform_macos::{
    objc2::{
        define_class, msg_send,
        rc::{Retained, Weak},
        runtime::AnyObject,
        DefinedClass, MainThreadMarker, MainThreadOnly,
    },
    objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags, NSView},
    objc2_foundation::{ns_string, NSUserDefaults},
    Components, NativeComponent,
};

/// The component's name
pub const NAME: &str = "minimizing-double-click";

/// `minimize` runs on the main thread, before AppKit goes on to anything after the click
pub fn components(minimize: impl Fn() + 'static) -> Components {
    let minimize: Rc<dyn Fn()> = Rc::new(minimize);
    let components = Components::default();
    components.register(
        NAME,
        Rc::new(move |_| match MainThreadMarker::new() {
            Some(mtm) => Box::new(DoubleClick::new(mtm, minimize.clone())),
            None => unreachable!("NSH mounts on the main thread"),
        }),
    );

    components
}

struct DoubleClick {
    area: Retained<Area>,
    monitor: Option<Retained<AnyObject>>,
}

impl DoubleClick {
    /// A monitor, because `mouseDown:` never gets here: AppKit sends a second click to the view that had the first, which
    /// is NSH's
    fn new(mtm: MainThreadMarker, minimize: Rc<dyn Fn()>) -> Self {
        let area = Area::new(mtm);
        let weak = Weak::from_retained(&area);
        let clicks = Clicks::default();
        let block = RcBlock::new(move |event: NonNull<NSEvent>| {
            // SAFETY: AppKit's event, alive during the call
            let press = unsafe { event.as_ref() };
            let action = || {
                NSUserDefaults::standardUserDefaults()
                    .stringForKey(ns_string!("AppleActionOnDoubleClick"))
                    .map(|action| action.to_string())
            };
            let is_here = || weak.load().is_some_and(|area| area.is_under(press));
            match clicks.press(press.clickCount(), press.modifierFlags(), action, is_here) {
                Press::Passes => return event.as_ptr(),
                Press::Minimizes => minimize(),
                Press::IsDropped => {}
            }

            null_mut()
        });
        // SAFETY: the block returns the event it's given, or null
        let monitor = unsafe {
            NSEvent::addLocalMonitorForEventsMatchingMask_handler(
                NSEventMask::LeftMouseDown,
                &block,
            )
        };

        Self { area, monitor }
    }
}

impl Drop for DoubleClick {
    fn drop(&mut self) {
        if let Some(monitor) = &self.monitor {
            // SAFETY: the monitor AppKit gave, removed once
            unsafe { NSEvent::removeMonitor(monitor) };
        }
    }
}

impl NativeComponent for DoubleClick {
    fn view(&self) -> Retained<NSView> {
        Retained::into_super(self.area.clone())
    }

    fn set_prop(&mut self, _: &str, _: Option<&serde_json::Value>) {}
}

define_class!(
    // SAFETY: `NSView` may be subclassed, and `Area` has no `Drop`
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "ConduitMinimizingDoubleClick"]
    #[ivars = AtomicBool]
    /// Draws nothing. Its ivar says whether it can be found now.
    struct Area;

    impl Area {
        /// NSH's picking goes past it to the grip, but for the one of `is_under`. Any thread may ask.
        #[unsafe(method(isHidden))]
        fn is_hidden(&self) -> bool {
            !self.ivars().load(Ordering::SeqCst)
        }
    }
);

impl Area {
    fn new(mtm: MainThreadMarker) -> Retained<Self> {
        let area = Self::alloc(mtm).set_ivars(AtomicBool::new(false));
        // SAFETY: `NSView`'s own initializer
        unsafe { msg_send![super(area), init] }
    }

    /// Whether `event` lands here, with nothing of the window over it
    fn is_under(&self, event: &NSEvent) -> bool {
        let Some(window) = self.window() else {
            return false;
        };
        if event.window(self.mtm()).as_ref() != Some(&window) {
            return false;
        }
        let Some(content) = window.contentView() else {
            return false;
        };
        // SAFETY: a view of a window that is alive, on the main thread
        let holder = unsafe { content.superview() };
        let at = event.locationInWindow();
        let at = holder.map_or(at, |holder| holder.convertPoint_fromView(at, None));
        self.ivars().store(true, Ordering::SeqCst);
        let hit = content.hitTest(at);
        self.ivars().store(false, Ordering::SeqCst);

        hit.is_some_and(|hit| std::ptr::eq(&raw const *hit, &raw const **self))
    }
}

/// What becomes of a press of the left button
#[derive(Clone, Copy, Debug, PartialEq)]
enum Press {
    Passes,
    Minimizes,
    /// NSH would minimize with it
    IsDropped,
}

/// The clicks on one title bar
#[derive(Default)]
struct Clicks {
    /// The last press was a first click here
    began: Cell<bool>,
}

impl Clicks {
    /// NSH minimizes with the second click, but not a secondary one, with this action. Wherever the press is, it ends what
    /// the one before began.
    fn press(
        &self,
        clicks: isize,
        modifiers: NSEventModifierFlags,
        action: impl FnOnce() -> Option<String>,
        is_here: impl FnOnce() -> bool,
    ) -> Press {
        let began = self.began.take();
        if !matches!(clicks, 1 | 2)
            || modifiers.contains(NSEventModifierFlags::Control)
            || action().as_deref() != Some("Minimize")
            || !is_here()
        {
            return Press::Passes;
        }
        match (clicks, began) {
            (1, _) => {
                self.began.set(true);
                Press::Passes
            }
            (_, true) => Press::Minimizes,
            (_, false) => Press::IsDropped,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Press::*, *};

    const PLAIN: NSEventModifierFlags = NSEventModifierFlags::empty();
    const CONTROL: NSEventModifierFlags = NSEventModifierFlags::Control;
    const SHIFT: NSEventModifierFlags = NSEventModifierFlags::Shift;

    fn press(
        on: &Clicks,
        clicks: isize,
        modifiers: NSEventModifierFlags,
        action: Option<&str>,
        is_here: bool,
    ) -> Press {
        on.press(clicks, modifiers, || action.map(str::to_string), || is_here)
    }

    #[test]
    fn only_the_double_click_that_minimizes_is_taken_from_nsh() {
        for (clicks, modifiers, action, does) in [
            (2, PLAIN, Some("Minimize"), Minimizes),
            (2, SHIFT, Some("Minimize"), Minimizes),
            (2, CONTROL, Some("Minimize"), Passes),
            // These may start a drag
            (1, PLAIN, Some("Minimize"), Passes),
            (3, PLAIN, Some("Minimize"), Passes),
            (2, PLAIN, Some("Maximize"), Passes),
            (2, PLAIN, Some("Fill"), Passes),
            (2, PLAIN, Some("None"), Passes),
            (2, PLAIN, None, Passes),
        ] {
            let bar = Clicks::default();
            assert_eq!(press(&bar, 1, PLAIN, action, true), Passes);
            assert_eq!(press(&bar, clicks, modifiers, action, true), does);
        }
    }

    #[test]
    fn it_minimizes_only_if_both_clicks_are_on_the_same_title_bar() {
        let minimize = Some("Minimize");
        // A button's click mounted this one, or was a secondary one
        let bar = Clicks::default();
        assert_eq!(press(&bar, 2, PLAIN, minimize, true), IsDropped);
        assert_eq!(press(&bar, 1, PLAIN, minimize, false), Passes);
        assert_eq!(press(&bar, 2, PLAIN, minimize, true), IsDropped);
        assert_eq!(press(&bar, 1, CONTROL, minimize, true), Passes);
        assert_eq!(press(&bar, 2, PLAIN, minimize, true), IsDropped);

        // The first here, and the second on what came over it, which isn't this one's
        assert_eq!(press(&bar, 1, PLAIN, minimize, true), Passes);
        assert_eq!(press(&bar, 2, PLAIN, minimize, false), Passes);

        // Nothing is left of a gesture for the next one
        for last in [1, 2, 3] {
            assert_eq!(press(&bar, 1, PLAIN, minimize, true), Passes);
            press(&bar, last, PLAIN, minimize, false);
            assert_eq!(press(&bar, 2, PLAIN, minimize, true), IsDropped);
        }
        assert_eq!(press(&bar, 1, PLAIN, minimize, true), Passes);
        assert_eq!(press(&bar, 2, PLAIN, minimize, true), Minimizes);
        assert_eq!(press(&bar, 3, PLAIN, minimize, true), Passes);
    }
}
