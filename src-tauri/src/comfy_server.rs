//! Starting and stopping a ComfyUI that lives on this computer (the app's version of the spike's comfy_server.py).
//! The app ends only ComfyUIs it started itself, in this run or an earlier one, with one exception: another ComfyUI
//! from the chosen folder that blocks the port, when the user agrees.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::comfy::{Address, Failure, Result};
use crate::comfy_process::{self as processes, Process};

/// How to run the ComfyUI in a folder.
#[derive(Debug, PartialEq, Eq)]
pub struct Layout {
    pub python: PathBuf,
    pub main: PathBuf,
    /// Where it is started.
    pub folder: PathBuf,
    /// The Windows portable package.
    pub portable: bool,
}

/// Understands the Windows portable package (or the ComfyUI folder inside it) and an ordinary installation with or
/// without its own virtual environment (the usual way on macOS).
pub fn locate(folder: &Path) -> Result<Layout> {
    let embedded = |base: &Path| base.join("python_embeded").join("python.exe");
    let portable_main = folder.join("ComfyUI").join("main.py");
    if embedded(folder).is_file() && portable_main.is_file() {
        return Ok(Layout {
            python: embedded(folder),
            main: portable_main,
            folder: folder.to_path_buf(),
            portable: true,
        });
    }
    let main = folder.join("main.py");
    if !main.is_file() || !folder.join("comfy").is_dir() {
        return Err(Failure::setup(
            "This does not look like a ComfyUI folder. Choose the folder with main.py, or the portable package.",
        ));
    }
    if let Some(parent) = folder.parent() {
        if embedded(parent).is_file() {
            return Ok(Layout {
                python: embedded(parent),
                main,
                folder: parent.to_path_buf(),
                portable: true,
            });
        }
    }
    let python = ["venv", ".venv"]
        .iter()
        .flat_map(|env| {
            [
                folder.join(env).join("Scripts").join("python.exe"),
                folder.join(env).join("bin").join("python"),
            ]
        })
        .find(|p| p.is_file())
        // The one on the PATH.
        .unwrap_or_else(|| PathBuf::from(if cfg!(windows) { "python" } else { "python3" }));
    Ok(Layout {
        python,
        main,
        folder: folder.to_path_buf(),
        portable: false,
    })
}

/// How the app starts ComfyUI: nothing of it opens a browser or goes online. Also the mark by which it knows its own
/// again.
const OWN_FLAGS: [&str; 2] = ["--disable-auto-launch", "--disable-api-nodes"];

/// The arguments ComfyUI is started with: local only, and nothing of it goes online.
pub fn arguments(
    layout: &Layout,
    address: &Address,
    model_paths: &str,
    options: &str,
) -> Result<Vec<String>> {
    let main = layout.main.to_string_lossy().into_owned();
    let mut args = vec!["-s".to_string(), main];
    if layout.portable {
        args.push("--windows-standalone-build".into());
    }
    args.extend(OWN_FLAGS.map(String::from));
    args.extend(
        [
            "--listen",
            &address.socket.ip().to_string(),
            "--port",
            &address.socket.port().to_string(),
        ]
        .map(String::from),
    );
    if !model_paths.trim().is_empty() {
        if !Path::new(model_paths.trim()).is_file() {
            return Err(Failure::setup("The model paths file was not found."));
        }
        args.push("--extra-model-paths-config".into());
        args.push(model_paths.trim().into());
    }
    for option in options.split_whitespace() {
        // The address is the app's to choose: ComfyUI must not open itself to the network from here.
        if option.starts_with("--listen") || option.starts_with("--port") {
            return Err(Failure::setup(
                "Leave --listen and --port out of the start options; the address setting decides them.",
            ));
        }
        args.push(option.into());
    }
    Ok(args)
}

/// What is remembered about a server, so that a later run of the app knows it again.
#[derive(Debug, Serialize, Deserialize, Default, Clone)]
struct Record {
    pid: u32,
    main: String,
    #[serde(default)]
    folder: String,
}

/// Whose the program is that holds the port.
#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Owner {
    /// Nobody holds it.
    None,
    /// The ComfyUI started by this run of the app.
    Own,
    /// A ComfyUI the app started earlier and that is still there.
    Leftover,
    /// A ComfyUI from the chosen folder that someone else started.
    Folder,
    /// Something else.
    Other,
}

#[derive(Debug, Serialize)]
pub struct Inspection {
    pub listener: Owner,
    /// The listening process.
    pub pid: Option<u32>,
    /// Whether a ComfyUI of the app's is running, listening or not.
    pub alive: bool,
    /// Where ComfyUI writes what it is doing.
    pub log: String,
}

#[derive(Serialize)]
pub struct Status {
    /// "off": nothing this run started. "running": it is running. "exited": it ended on its own.
    pub state: &'static str,
    pub log: String,
}

/// A path as text that can be looked for in a command line.
fn plain(text: &str) -> String {
    if cfg!(windows) {
        text.replace('/', "\\").to_lowercase()
    } else {
        text.to_string()
    }
}

/// Whether a command line runs the script `main`.
fn runs(process: &Process, main: &str) -> bool {
    !main.is_empty() && plain(&process.command).contains(&plain(main))
}

/// Whose a process is, going by what it runs.
fn classify(pid: u32, process: &Process, layout: Option<&Layout>, record: &Record) -> Owner {
    if pid == record.pid && runs(process, &record.main) {
        return Owner::Leftover;
    }
    let Some(layout) = layout else {
        return Owner::Other;
    };
    let main = layout.main.to_string_lossy();
    let command = plain(&process.command);
    let started_like_ours = OWN_FLAGS.iter().all(|flag| command.contains(&plain(flag)));
    if runs(process, &main) && started_like_ours {
        return Owner::Leftover;
    }
    // Started by hand from the same folder, perhaps with a relative path to main.py.
    let same_python = layout.python.is_absolute()
        && plain(&process.program) == plain(&layout.python.to_string_lossy());
    if (same_python && command.contains("main.py")) || runs(process, &main) {
        return Owner::Folder;
    }
    Owner::Other
}

pub struct Server {
    child: Mutex<Option<Child>>,
    /// The app's data folder.
    data: PathBuf,
}

impl Server {
    pub fn new(data: PathBuf) -> Self {
        Server {
            child: Mutex::new(None),
            data,
        }
    }

    fn record_file(&self) -> PathBuf {
        self.data.join("comfyui.json")
    }

    fn log_file(&self) -> PathBuf {
        self.data.join("comfyui.log")
    }

    fn record(&self) -> Record {
        dawn_core::read_json(&self.record_file())
    }

    fn child(&self) -> std::sync::MutexGuard<'_, Option<Child>> {
        self.child.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// The process this run started, while it runs.
    fn own_pid(&self) -> Option<u32> {
        let mut child = self.child();
        let child = child.as_mut()?;
        matches!(child.try_wait(), Ok(None)).then(|| child.id())
    }

    /// The remembered process, if it is still that ComfyUI (process numbers get used again).
    fn remembered(&self) -> Option<u32> {
        let record = self.record();
        if record.pid == 0 || !processes::running(record.pid) {
            return None;
        }
        let process = processes::process(record.pid)?;
        runs(&process, &record.main).then_some(record.pid)
    }

    /// What this run started, without looking any further: cheap enough to ask often.
    pub fn status(&self) -> Status {
        let log = self.log_file().display().to_string();
        let state = match self.child().as_mut() {
            Some(child) => match child.try_wait() {
                Ok(None) => "running",
                _ => "exited",
            },
            None => "off",
        };
        Status { state, log }
    }

    /// A full look: who holds the port, and whether a ComfyUI of the app's is running.
    pub fn inspect(&self, folder: Option<&Path>, address: &Address) -> Inspection {
        let own = self.own_pid();
        let layout = folder.and_then(|f| locate(f).ok());
        let pid = processes::listener(&address.socket.ip().to_string(), address.socket.port());
        let listener = match pid {
            None => Owner::None,
            Some(pid) if Some(pid) == own => Owner::Own,
            Some(pid) => match processes::process(pid) {
                None => Owner::Other,
                Some(process) => match classify(pid, &process, layout.as_ref(), &self.record()) {
                    // The Python of a virtual environment on Windows starts another one, which does the listening.
                    Owner::Leftover if own.is_some() => Owner::Own,
                    owner => owner,
                },
            },
        };
        Inspection {
            listener,
            pid,
            alive: own.is_some() || self.remembered().is_some(),
            log: self.log_file().display().to_string(),
        }
    }

    pub fn start(
        &self,
        folder: &Path,
        address: &Address,
        model_paths: &str,
        options: &str,
    ) -> Result<()> {
        if self.own_pid().is_some() {
            return Ok(()); // already starting or running
        }
        if address.answers() {
            return Err(Failure::setup(
                "Something is already running at this address.",
            ));
        }
        let layout = locate(folder)?;
        let args = arguments(&layout, address, model_paths, options)?;
        let mut guard = self.child();
        fs::create_dir_all(&self.data).map_err(|e| Failure::setup(e.to_string()))?;
        let log = fs::File::create(self.log_file()).map_err(|e| Failure::setup(e.to_string()))?;
        let errors = log.try_clone().map_err(|e| Failure::setup(e.to_string()))?;
        let mut command = Command::new(&layout.python);
        command
            .args(&args)
            .current_dir(&layout.folder)
            .stdin(Stdio::null())
            .stdout(log)
            .stderr(errors)
            .env("PYTHONUTF8", "1")
            // The models are on disk; nothing has to be fetched or reported.
            .env("HF_HUB_OFFLINE", "1")
            .env("HF_HUB_DISABLE_TELEMETRY", "1");
        detach(&mut command);
        let child = command.spawn().map_err(|e| Failure {
            kind: "setup",
            message:
                "The engine could not be started: ComfyUI's Python was not found or would not run."
                    .into(),
            detail: e.to_string().into(),
        })?;
        let record = Record {
            pid: child.id(),
            main: layout.main.display().to_string(),
            folder: layout.folder.display().to_string(),
        };
        let _ = dawn_core::write_json(&self.record_file(), &record);
        *guard = Some(child);
        Ok(())
    }

    /// Ends the given processes, among them perhaps this run's own child, and waits until they are gone.
    fn end(&self, pids: &[u32]) -> Result<()> {
        let mut guard = self.child();
        let own = guard.as_ref().map(Child::id);
        let gone = processes::end_all(pids, |pid| match guard.as_mut() {
            // Our own child has to be collected to count as gone.
            Some(child) if Some(pid) == own => !matches!(child.try_wait(), Ok(None)),
            _ => !processes::running(pid),
        });
        if !gone {
            return Err(Failure::setup(
                "The engine would not close. Restart your computer if it stays like this.",
            ));
        }
        if own.is_some_and(|own| pids.contains(&own)) {
            *guard = None;
        }
        Ok(())
    }

    /// Ends every ComfyUI the app started: this run's, a remembered one, and one found holding the port that was
    /// started the way the app starts it. Returns whether there was one.
    pub fn stop(&self, folder: Option<&Path>, address: &Address) -> Result<bool> {
        let found = self.inspect(folder, address);
        let mut pids: Vec<u32> = self
            .own_pid()
            .into_iter()
            .chain(self.remembered())
            .chain(
                found
                    .pid
                    .filter(|_| matches!(found.listener, Owner::Own | Owner::Leftover)),
            )
            .collect();
        pids.sort_unstable();
        pids.dedup();
        if !pids.is_empty() {
            self.end(&pids)?;
        }
        *self.child() = None;
        let _ = fs::remove_file(self.record_file());
        Ok(!pids.is_empty())
    }

    /// Ends a ComfyUI from the chosen folder that someone else started and that holds the port. Only on the user's say.
    pub fn stop_other(&self, folder: &Path, address: &Address, pid: u32) -> Result<()> {
        let found = self.inspect(Some(folder), address);
        if found.pid != Some(pid) || found.listener != Owner::Folder {
            // It is gone, or the port belongs to something else now: nothing is ended.
            return Ok(());
        }
        self.end(&[pid])
    }

    /// When the app quits: its ComfyUI goes with it, and frees its memory.
    pub fn stop_own(&self) {
        let mut pids: Vec<u32> = self
            .own_pid()
            .into_iter()
            .chain(self.remembered())
            .collect();
        pids.dedup();
        if pids.is_empty() || self.end(&pids).is_ok() {
            let _ = fs::remove_file(self.record_file());
        }
    }
}

/// The server gets no console window, and its own process group so that all of it can be ended.
fn detach(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        command.creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn local() -> Address {
        Address::parse("127.0.0.1:8188").unwrap()
    }

    fn touch(path: PathBuf) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }

    #[test]
    fn the_portable_package_is_found_from_either_folder() {
        let dir = crate::testdir::new("comfy-portable");
        touch(dir.join("python_embeded/python.exe"));
        touch(dir.join("ComfyUI/main.py"));
        fs::create_dir_all(dir.join("ComfyUI/comfy")).unwrap();
        for chosen in [dir.clone(), dir.join("ComfyUI")] {
            let layout = locate(&chosen).unwrap();
            assert!(layout.portable);
            assert_eq!(layout.folder, dir);
            assert_eq!(layout.python, dir.join("python_embeded").join("python.exe"));
        }
    }

    #[test]
    fn an_ordinary_installation_uses_its_own_python() {
        let dir = crate::testdir::new("comfy-plain");
        assert_eq!(locate(&dir).unwrap_err().kind, "setup");
        touch(dir.join("main.py"));
        fs::create_dir_all(dir.join("comfy")).unwrap();
        assert!(!locate(&dir).unwrap().portable);
        touch(dir.join(".venv/bin/python"));
        assert_eq!(
            locate(&dir).unwrap().python,
            dir.join(".venv").join("bin").join("python")
        );
    }

    fn layout(dir: &Path) -> Layout {
        Layout {
            python: dir.join("python_embeded").join("python.exe"),
            main: dir.join("ComfyUI").join("main.py"),
            folder: dir.to_path_buf(),
            portable: true,
        }
    }

    #[test]
    fn comfyui_is_started_for_this_computer_only() {
        let dir = crate::testdir::new("comfy-args");
        let paths = dir.join("paths.yaml");
        touch(paths.clone());
        let layout = layout(&dir);
        let args = arguments(
            &layout,
            &local(),
            paths.to_str().unwrap(),
            "--cache-lru 300",
        )
        .unwrap();
        let line = args.join(" ");
        assert!(line.contains("--listen 127.0.0.1 --port 8188"), "{line}");
        assert!(line.contains("--disable-api-nodes") && line.ends_with("--cache-lru 300"));
        assert!(line.contains("--extra-model-paths-config"));
        assert!(arguments(&layout, &local(), "", "--listen 0.0.0.0").is_err());
        assert!(arguments(&layout, &local(), "missing.yaml", "").is_err());
    }

    #[test]
    fn the_app_knows_its_own_comfyui_again() {
        let dir = crate::testdir::new("comfy-whose");
        let layout = layout(&dir);
        let python = layout.python.to_str().unwrap().to_string();
        let started = format!(
            "\"{python}\" {}",
            arguments(&layout, &local(), "", "").unwrap().join(" ")
        );
        let process = |program: &str, command: &str| Process {
            program: program.into(),
            command: command.into(),
        };
        let none = Record::default();
        let whose = |p: &Process, record: &Record| classify(7, p, Some(&layout), record);

        let mine = process(&python, &started);
        assert_eq!(whose(&mine, &none), Owner::Leftover);
        // Started by hand from the same folder, as the portable package's batch file does.
        let theirs = process(
            &python,
            "python.exe -s ComfyUI\\main.py --windows-standalone-build",
        );
        assert_eq!(whose(&theirs, &none), Owner::Folder);
        // Remembered by number, even with a folder that has changed since.
        let record = Record {
            pid: 7,
            main: layout.main.display().to_string(),
            folder: String::new(),
        };
        assert_eq!(classify(7, &mine, None, &record), Owner::Leftover);
        // A number that was given to something else.
        let browser = process("C:\\browser.exe", "browser.exe --port 8188");
        assert_eq!(whose(&browser, &record), Owner::Other);
        assert_eq!(classify(7, &mine, None, &none), Owner::Other);
        let elsewhere = process(
            "D:\\other\\python.exe",
            "python.exe D:\\other\\main.py --disable-auto-launch --disable-api-nodes",
        );
        assert_eq!(whose(&elsewhere, &none), Owner::Other);
    }

    #[test]
    fn nothing_that_is_not_the_apps_is_stopped() {
        // The test itself holds this port; it must survive.
        let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = Address {
            socket: socket.local_addr().unwrap(),
        };
        let dir = crate::testdir::new("comfy-none");
        let server = Server::new(dir.clone());
        assert_eq!(server.status().state, "off");
        let found = server.inspect(None, &address);
        assert_eq!(
            (found.listener, found.pid, found.alive),
            (Owner::Other, Some(std::process::id()), false)
        );
        // A record that points at another program by now.
        let record = Record {
            pid: std::process::id(),
            main: "nowhere/main.py".into(),
            folder: String::new(),
        };
        dawn_core::write_json(&server.record_file(), &record).unwrap();
        assert!(!server.stop(None, &address).unwrap());
        assert!(!server.record_file().exists());
        server
            .stop_other(&dir, &address, std::process::id())
            .unwrap();
        server.stop_own();
        assert!(address.answers());
    }
}
