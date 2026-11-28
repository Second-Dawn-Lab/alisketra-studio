//! Quitting without losing typing. Text is saved a moment after the user types, by the web view. So whatever asks the
//! app to quit first asks the web view to save, and the app leaves when it answers.
//!
//! - Closing the window (the close button, Alt+F4, the taskbar, Cmd+W) is handled by the web view itself: it saves,
//!   then destroys the window.
//! - Quit on macOS (Cmd+Q, the app menu) comes through `request`, from our own menu item (see menu.rs): the system's
//!   standard Quit item would end the process without asking anyone.
//! - Any other exit request while the window is open goes the same way (`holds_exit`).

use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, Runtime};

/// The event the web view listens for (src/platform/tauri.ts).
const EVENT: &str = "quit-requested";
/// A web view that has not even answered "saving" after this long is not going to: quitting must not hang.
const PATIENCE: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct Quit {
    /// The web view has saved (or the user chose to leave without saving).
    allowed: AtomicBool,
    /// The web view has taken on the latest request.
    answered: AtomicBool,
}

impl Quit {
    /// The web view is saving, and may now take as long as it needs (it may have to ask the user).
    pub fn answer(&self) {
        self.answered.store(true, Ordering::SeqCst);
    }

    pub fn allow(&self) {
        self.allowed.store(true, Ordering::SeqCst);
    }
}

/// Whether an exit has to wait for the web view to save.
pub fn holds_exit<R: Runtime>(app: &AppHandle<R>) -> bool {
    !app.state::<Quit>().allowed.load(Ordering::SeqCst) && app.get_webview_window("main").is_some()
}

/// Asks the web view to save and then quit.
pub fn request<R: Runtime>(app: &AppHandle<R>) {
    if !holds_exit(app) {
        app.exit(0);
        return;
    }
    app.state::<Quit>().answered.store(false, Ordering::SeqCst);
    if app.emit(EVENT, ()).is_err() {
        force(app);
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(PATIENCE);
        if !app.state::<Quit>().answered.load(Ordering::SeqCst) {
            force(&app);
        }
    });
}

fn force<R: Runtime>(app: &AppHandle<R>) {
    app.state::<Quit>().allow();
    app.exit(0);
}
