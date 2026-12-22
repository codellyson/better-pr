//! Notifications through Apple's current API. The older one behind tauri-plugin-notification shows nothing
//! on current macOS, reports no error, and leaves the app marked as not allowed to notify.

use std::{ptr::NonNull, sync::Mutex};

use block2::{DynBlock, RcBlock};
use objc2::{define_class, msg_send, rc::Retained, runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject}, AnyThread, DefinedClass};
use objc2_foundation::{NSBundle, NSError, NSString};
use objc2_user_notifications::*;
use tauri::{AppHandle, Emitter};

struct Clicks {
    app: AppHandle,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[ivars = Clicks]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        // The identifier is the page the notification is about.
        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn clicked(&self, _: &UNUserNotificationCenter, response: &UNNotificationResponse, done: &DynBlock<dyn Fn()>) {
            let id = response.notification().request().identifier().to_string();
            let app = &self.ivars().app;
            crate::show(app);
            let _ = app.emit("open", page_of(&id));
            done.call(());
        }

        // Without this, macOS shows nothing while better-pr is the app in front.
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn in_front(&self, _: &UNUserNotificationCenter, _: &UNNotification, done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>) {
            done.call((UNNotificationPresentationOptions::Banner | UNNotificationPresentationOptions::List,));
        }
    }
);

/// `<page> <notice>`: the page comes back on a click, the rest keeps two notices about one page apart.
fn page_of(id: &str) -> &str {
    id.split(' ').next().unwrap_or("/")
}

/// Outside an app bundle, as in `tauri dev`, asking for the center ends the process.
fn center() -> Result<Retained<UNUserNotificationCenter>, String> {
    NSBundle::mainBundle().bundleIdentifier().ok_or("Notifications only work in the built app")?;
    Ok(UNUserNotificationCenter::currentNotificationCenter())
}

pub fn listen(app: AppHandle) {
    let Ok(center) = center() else { return };
    let delegate = Delegate::alloc().set_ivars(Clicks { app });
    let delegate: Retained<Delegate> = unsafe { msg_send![super(delegate), init] };
    center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
    // The center only keeps a weak reference, and this one lasts as long as the app.
    std::mem::forget(delegate);
}

/// Turns the one call macOS makes back into something to await.
fn once<T: Send + 'static>() -> (impl Fn(T) + 'static, tokio::sync::oneshot::Receiver<T>) {
    let (send, receive) = tokio::sync::oneshot::channel();
    let send = Mutex::new(Some(send));
    (move |value| drop(send.lock().unwrap().take().map(|send| send.send(value))), receive)
}

/// Whether macOS lets better-pr notify. Asks the person the first time, and never again after that.
/// The setting has the last word: a question left unanswered comes back as a no, and can be allowed later.
#[tauri::command]
pub async fn may_notify() -> Result<bool, String> {
    let (answer, answered) = once();
    center()?.requestAuthorizationWithOptions_completionHandler(
        UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
        &RcBlock::new(move |_: Bool, _: *mut NSError| answer(())),
    );
    answered.await.map_err(crate::text)?;
    let (answer, answered) = once();
    center()?.getNotificationSettingsWithCompletionHandler(&RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
        answer(unsafe { settings.as_ref() }.authorizationStatus() == UNAuthorizationStatus::Authorized)
    }));
    answered.await.map_err(crate::text)
}

#[tauri::command]
pub async fn notify(id: String, title: String, body: String, path: String) -> Result<(), String> {
    let (answer, answered) = once();
    {
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(&title));
        content.setBody(&NSString::from_str(&body));
        content.setSound(Some(&UNNotificationSound::defaultSound()));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(&NSString::from_str(&format!("{path} {id}")), &content, None);
        center()?.addNotificationRequest_withCompletionHandler(
            &request,
            Some(&RcBlock::new(move |error: *mut NSError| answer(unsafe { error.as_ref() }.map(|error| error.localizedDescription().to_string())))),
        );
    }
    match answered.await.map_err(crate::text)? {
        Some(error) => Err(error),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_click_leads_to_the_page() {
        assert_eq!(super::page_of("/review/gitlab/20/team/app gitlab:team/app:20:ready"), "/review/gitlab/20/team/app");
    }
}
