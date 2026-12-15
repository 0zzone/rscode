//! rscode#337: on a Mac with a Touch Bar, AppKit's Touch Bar finder observes `nextResponder` along the responder
//! chain. When GPUI releases a native surface container (`MacNativeSurface::drop`) that the finder observed,
//! `-[_NSTouchBarFinderObservation invalidate]` later removes an observer the view no longer has, and the
//! NSRangeException ("Cannot remove an observer ... because it is not registered as an observer") aborts the app.
//! Removing an observer that is not there is a no-op for that one observer class; every other observer and every
//! other exception keeps AppKit's behavior.

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{class, msg_send, sel};
use objc2_foundation::NSString;
use std::ffi::c_void;
use std::sync::OnceLock;

type RemoveObserver = unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject, *mut AnyObject, *mut c_void);

static FINDER: OnceLock<&'static AnyClass> = OnceLock::new();
static ORIGINAL: OnceLock<RemoveObserver> = OnceLock::new();

/// Replaces `-[NSObject removeObserver:forKeyPath:context:]` once at startup, before any window opens.
pub(crate) fn ignore_stale_finder_observers() {
    let Some(finder) = AnyClass::get(c"_NSTouchBarFinderObservation") else {
        return;
    };
    let Some(method) = class!(NSObject).instance_method(sel!(removeObserver:forKeyPath:context:)) else {
        return;
    };
    FINDER.set(finder).expect("installed once");
    // SAFETY: the method's type is `v@:@@^v`, which `RemoveObserver` spells; ORIGINAL is set before the
    // replacement is installed, so the replacement always finds it.
    unsafe {
        ORIGINAL.set(std::mem::transmute::<Imp, RemoveObserver>(method.implementation())).expect("installed once");
        let replacement: RemoveObserver = remove_observer;
        method.set_implementation(std::mem::transmute::<RemoveObserver, Imp>(replacement));
    }
}

unsafe extern "C-unwind" fn remove_observer(this: *mut AnyObject, cmd: Sel, observer: *mut AnyObject, key_path: *mut AnyObject, context: *mut c_void) {
    let original = *ORIGINAL.get().expect("set before the method was replaced");
    // SAFETY: the arguments are the ones the caller passed to this method, forwarded unchanged.
    let call = move || unsafe { original(this, cmd, observer, key_path, context) };
    let finder = FINDER.get().expect("set before the method was replaced");
    // SAFETY: `observer` is the caller's object or nil; isKindOfClass: takes any class.
    let from_finder = unsafe { observer.as_ref() }.is_some_and(|observer| unsafe { msg_send![observer, isKindOfClass: *finder] });
    if !from_finder {
        return call();
    }
    let Err(exception) = objc2::exception::catch(std::panic::AssertUnwindSafe(call)) else {
        return;
    };
    let Some(exception) = exception else {
        return;
    };
    // SAFETY: an NSException's name is an NSString.
    let name: Option<Retained<NSString>> = unsafe { msg_send![&*exception, name] };
    if !name.is_some_and(|name| name.to_string() == "NSRangeException") {
        objc2::exception::throw(exception);
    }
    eprintln!("[touch bar] ignored a stale Touch Bar finder observer (rscode#337)");
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2_foundation::NSObject;

    #[test]
    fn non_finder_observer_still_raises_nsrange_exception() {
        ignore_stale_finder_observers();
        let target = NSObject::new();
        let observer = NSObject::new();
        let key_path = NSString::from_str("nextResponder");
        let res = objc2::exception::catch(std::panic::AssertUnwindSafe(|| unsafe {
            let _: () = msg_send![&*target, removeObserver: &*observer, forKeyPath: &*key_path, context: std::ptr::null_mut::<c_void>()];
        }));
        assert!(res.is_err(), "expected NSRangeException for non-finder observer");
    }
}
