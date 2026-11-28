//! Files the system asks the app to open: a double-clicked .alisketra file.
//!
//! - Windows starts the app with the file as an argument. If it is already running, the single-instance plugin passes
//!   the second start's arguments to the running app.
//! - macOS sends the running (or just started) app an "opened" event with file URLs.
//!
//! Both end up in one queue. The web view empties it when it is ready and whenever it is told there is something new,
//! so nothing is lost while it is still loading.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::paths;

/// The event the web view listens for (src/platform/tauri.ts).
const EVENT: &str = "open-requested";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpenRequest {
    pub path: String,
    /// A project folder, to open as it is; otherwise an exported project file, to import.
    pub folder: bool,
}

#[derive(Default)]
pub struct OpenRequests(Mutex<Vec<OpenRequest>>);

impl OpenRequests {
    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<OpenRequest>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn push(&self, requests: Vec<OpenRequest>) {
        self.lock().extend(requests);
    }

    /// Everything that is waiting; each request is handed out once.
    pub fn take(&self) -> Vec<OpenRequest> {
        std::mem::take(&mut *self.lock())
    }
}

/// What opening `path` means, or `None` if it is not one of ours.
pub fn request_for(path: &Path) -> Option<OpenRequest> {
    if paths::extension(path) != "alisketra" {
        return None;
    }
    let folder = path.is_dir();
    if !folder && !path.is_file() {
        return None;
    }
    Some(OpenRequest {
        path: path.to_str()?.to_string(),
        folder,
    })
}

/// The files among a program start's arguments (the first one is the program itself).
pub fn from_args<I>(args: I, working_dir: &Path) -> Vec<OpenRequest>
where
    I: IntoIterator,
    I::Item: Into<OsString>,
{
    args.into_iter()
        .skip(1)
        .map(|arg| PathBuf::from(arg.into()))
        .filter(|path| !path.to_string_lossy().starts_with('-'))
        // `join` keeps a full path as it is.
        .filter_map(|path| request_for(&working_dir.join(path)))
        .collect()
}

/// Queues requests that arrived while the app is running and tells the web view.
pub fn receive<R: Runtime>(app: &AppHandle<R>, requests: Vec<OpenRequest>) {
    if requests.is_empty() {
        return;
    }
    app.state::<OpenRequests>().push(requests);
    // If the web view is not listening yet, it finds the queue when it starts.
    let _ = app.emit(EVENT, ());
    show_window(app);
}

/// Brings the window forward.
pub fn show_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_existing_alisketra_files_and_folders_are_opened() {
        let dir = crate::testdir::new("open");
        std::fs::write(dir.join("My Show.alisketra"), "zip").unwrap();
        std::fs::write(dir.join("UPPER.ALISKETRA"), "zip").unwrap();
        std::fs::write(dir.join("notes.zip"), "zip").unwrap();
        std::fs::create_dir(dir.join("Folder.alisketra")).unwrap();
        let full = dir.join("My Show.alisketra");
        let found = from_args(
            [
                "app.exe".into(),
                full.clone().into_os_string(),
                "UPPER.ALISKETRA".into(), // relative to the working folder
                "Folder.alisketra".into(),
                "notes.zip".into(),
                "missing.alisketra".into(),
                OsString::from("--flag.alisketra"),
            ],
            &dir,
        );
        assert_eq!(found.len(), 3);
        assert_eq!(found[0].path, full.to_str().unwrap());
        assert!(!found[0].folder && !found[1].folder);
        assert!(found[2].folder);
    }

    #[test]
    fn the_program_name_is_never_a_request() {
        let dir = crate::testdir::new("open-self");
        std::fs::write(dir.join("a.alisketra"), "zip").unwrap();
        assert!(from_args(["a.alisketra"], &dir).is_empty());
    }

    #[test]
    fn a_request_is_handed_out_once() {
        let queue = OpenRequests::default();
        queue.push(vec![OpenRequest {
            path: "x".into(),
            folder: false,
        }]);
        assert_eq!(queue.take().len(), 1);
        assert!(queue.take().is_empty());
    }
}
