//! What the front end can ask for. Used by src/platform/tauri.ts only.
//! Commands are `async` so that disk work never blocks the window.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use anyhow::{bail, Context};
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

use crate::comfy::{self, Address, Cancels, Failure};
use crate::comfy_server::{Inspection, Server, Status};
use crate::db::{Statement, Workspaces};
use crate::open::{OpenRequest, OpenRequests};
use crate::quit::Quit;
use crate::{archive, comfy_files, paths};

pub const APP: &str = "alisketra-studio";

#[derive(Default)]
pub struct AppState {
    pub workspaces: Workspaces,
    /// Project folders this run has created: the only ones it may delete again (a creation or import that failed).
    created: Mutex<HashSet<PathBuf>>,
    settings: Mutex<()>,
}

impl AppState {
    fn remember(&self, path: &Path) {
        self.created
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert(path.to_path_buf());
    }
}

/// Errors reach the front end as one readable sentence.
type CmdResult<T> = Result<T, String>;

fn show(e: impl std::fmt::Display) -> String {
    format!("{e:#}")
}

fn text(path: &Path) -> CmdResult<String> {
    path.to_str()
        .map(String::from)
        .ok_or_else(|| "This folder name cannot be used.".into())
}

// --- Settings ---------------------------------------------------------------

fn settings_file() -> PathBuf {
    dawn_core::app_dir(APP).join("settings.json")
}

#[tauri::command(async)]
pub fn settings_load() -> Value {
    dawn_core::read_json(&settings_file())
}

#[tauri::command(async)]
pub fn settings_save(state: State<'_, AppState>, settings: Value) -> CmdResult<()> {
    // One writer at a time: the atomic write goes through a temporary file.
    let _writing = state.settings.lock().unwrap_or_else(|p| p.into_inner());
    dawn_core::write_json(&settings_file(), &settings).map_err(show)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    data_dir: String,
}

#[tauri::command(async)]
pub fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        data_dir: dawn_core::app_dir(APP).display().to_string(),
    }
}

#[tauri::command(async)]
pub fn default_projects_dir(app: AppHandle) -> CmdResult<String> {
    let documents = app.path().document_dir().map_err(show)?;
    text(&documents.join("Alisketra Studio"))
}

// --- Workspaces and SQL -----------------------------------------------------

#[tauri::command(async)]
pub fn library_open(state: State<'_, AppState>) -> CmdResult<String> {
    let root = dawn_core::app_dir(APP).join("library");
    fs::create_dir_all(&root).map_err(show)?;
    state
        .workspaces
        .open(&root, "library.db", true)
        .map_err(show)
}

#[tauri::command(async)]
pub fn workspace_open(state: State<'_, AppState>, path: String, create: bool) -> CmdResult<String> {
    let root = PathBuf::from(&path);
    if !root.is_absolute() || !paths::is_project_folder(&root) {
        return Err(format!(
            "Choose a project folder: its name ends in {}",
            paths::PROJECT_SUFFIX
        ));
    }
    if !root.is_dir() {
        return Err(format!("The project folder was not found: {path}"));
    }
    state
        .workspaces
        .open(&root, "project.db", create)
        .map_err(show)
}

#[tauri::command(async)]
pub fn workspace_close(state: State<'_, AppState>, root: String) {
    state.workspaces.close(&root);
}

#[tauri::command(async)]
pub fn db_select(
    state: State<'_, AppState>,
    root: String,
    sql: String,
    params: Vec<Value>,
) -> CmdResult<Vec<Map<String, Value>>> {
    state.workspaces.select(&root, &sql, &params).map_err(show)
}

#[tauri::command(async)]
pub fn db_backup(state: State<'_, AppState>, root: String, file_name: String) -> CmdResult<()> {
    state.workspaces.backup(&root, &file_name).map_err(show)
}

#[tauri::command(async)]
pub fn db_batch(
    state: State<'_, AppState>,
    root: String,
    statements: Vec<Statement>,
) -> CmdResult<()> {
    state.workspaces.batch(&root, &statements).map_err(show)
}

// --- Asset files ------------------------------------------------------------

fn target_file(state: &AppState, root: &str, path: &str) -> anyhow::Result<PathBuf> {
    let file = paths::asset_file(&state.workspaces.root(root)?, path)?;
    fs::create_dir_all(file.parent().context("No folder")?)?;
    Ok(file)
}

#[tauri::command(async)]
pub fn asset_import(
    state: State<'_, AppState>,
    root: String,
    source: String,
    target: String,
) -> CmdResult<()> {
    (|| -> anyhow::Result<()> {
        let source = Path::new(&source);
        if !paths::IMAGE_EXTENSIONS.contains(&paths::extension(source).as_str()) {
            bail!("Pick a PNG, JPEG, WebP, GIF or BMP image.");
        }
        let file = target_file(&state, &root, &target)?;
        fs::copy(source, &file).with_context(|| format!("Could not copy {}", source.display()))?;
        Ok(())
    })()
    .map_err(show)
}

#[tauri::command(async)]
pub fn asset_write(
    state: State<'_, AppState>,
    root: String,
    target: String,
    content: String,
) -> CmdResult<()> {
    target_file(&state, &root, &target)
        .and_then(|file| Ok(fs::write(file, content)?))
        .map_err(show)
}

#[tauri::command(async)]
pub fn asset_copy(
    state: State<'_, AppState>,
    from_root: String,
    from: String,
    root: String,
    target: String,
) -> CmdResult<()> {
    (|| -> anyhow::Result<()> {
        let source = paths::asset_file(&state.workspaces.root(&from_root)?, &from)?;
        fs::copy(source, target_file(&state, &root, &target)?)?;
        Ok(())
    })()
    .map_err(show)
}

#[tauri::command(async)]
pub fn asset_remove(state: State<'_, AppState>, root: String, path: String) -> CmdResult<()> {
    (|| -> anyhow::Result<()> {
        let file = paths::asset_file(&state.workspaces.root(&root)?, &path)?;
        match fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    })()
    .map_err(show)
}

// --- Project folders --------------------------------------------------------

#[tauri::command(async)]
pub fn project_create_folder(
    state: State<'_, AppState>,
    parent: String,
    stem: String,
) -> CmdResult<String> {
    if !paths::is_plain_name(&stem) {
        return Err("This name cannot be used for a folder.".into());
    }
    let path = paths::create_unique_project_folder(Path::new(&parent), &stem).map_err(show)?;
    state.remember(&path);
    fs::create_dir_all(path.join("assets")).map_err(show)?;
    text(&path)
}

#[tauri::command(async)]
pub fn project_discard_folder(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    let path = PathBuf::from(path);
    let mut created = state.created.lock().unwrap_or_else(|p| p.into_inner());
    if !created.contains(&path) {
        return Err("Only a folder that was just created can be removed.".into());
    }
    fs::remove_dir_all(&path).map_err(show)?;
    created.remove(&path);
    Ok(())
}

#[tauri::command(async)]
pub fn project_export(state: State<'_, AppState>, root: String, zip_path: String) -> CmdResult<()> {
    (|| -> anyhow::Result<()> {
        let folder = state.workspaces.root(&root)?;
        archive::export(&folder, Path::new(&zip_path), |copy| {
            let copy = copy.to_str().context("This file name cannot be used.")?;
            state.workspaces.with(&root, |db| {
                db.execute("VACUUM INTO ?1", [copy])?;
                Ok(())
            })
        })
    })()
    .map_err(show)
}

#[tauri::command(async)]
pub fn project_import(
    state: State<'_, AppState>,
    zip_path: String,
    parent: String,
) -> CmdResult<String> {
    let path = archive::import(Path::new(&zip_path), Path::new(&parent)).map_err(show)?;
    state.remember(&path);
    text(&path)
}

/// The id of the project inside an export file, without unpacking the whole file.
#[tauri::command(async)]
pub fn project_archive_id(path: String) -> CmdResult<String> {
    archive::project_id(Path::new(&path)).map_err(show)
}

// --- Opening files and quitting ----------------------------------------------

/// The files the system asked to open since the last call.
#[tauri::command]
pub fn take_open_requests(requests: State<'_, OpenRequests>) -> Vec<OpenRequest> {
    requests.take()
}

/// The web view has received a quit request and is saving.
#[tauri::command]
pub fn quit_answer(quit: State<'_, Quit>) {
    quit.answer();
}

/// Everything is saved (or the user chose to leave anyway).
#[tauri::command]
pub fn quit_now(app: AppHandle, quit: State<'_, Quit>) {
    quit.allow();
    app.exit(0);
}

// --- ComfyUI ----------------------------------------------------------------
// Requests wait for ComfyUI, some for minutes, so each runs on a thread that is allowed to wait.

async fn waiting<T: Send + 'static>(
    work: impl FnOnce() -> comfy::Result<T> + Send + 'static,
) -> comfy::Result<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| Failure::failed(e.to_string()))?
}

#[tauri::command]
pub async fn comfy_get(address: String, path: String) -> comfy::Result<Value> {
    waiting(move || comfy::get(&Address::parse(&address)?, &path)).await
}

#[tauri::command]
pub async fn comfy_post(address: String, path: String, body: Value) -> comfy::Result<Value> {
    waiting(move || comfy::post(&Address::parse(&address)?, &path, &body)).await
}

/// Sends a picture of an open workspace to ComfyUI.
#[tauri::command]
pub async fn comfy_upload(
    app: AppHandle,
    address: String,
    root: String,
    path: String,
    name: String,
) -> comfy::Result<String> {
    waiting(move || {
        let state = app.state::<AppState>();
        let file = state
            .workspaces
            .root(&root)
            .and_then(|folder| paths::asset_file(&folder, &path))
            .map_err(|e| Failure::failed(show(e)))?;
        let bytes = fs::read(file)
            .map_err(|_| Failure::failed("A reference picture is missing from the project."))?;
        comfy::upload(&Address::parse(&address)?, &name, &bytes)
    })
    .await
}

#[tauri::command]
pub async fn comfy_run(
    app: AppHandle,
    address: String,
    graph: Value,
    prompt_id: String,
    on_event: Channel<comfy::Event>,
) -> comfy::Result<Vec<comfy::Output>> {
    waiting(move || {
        let cancels = app.state::<Cancels>();
        comfy::run(
            &Address::parse(&address)?,
            &graph,
            &prompt_id,
            &cancels,
            |event| {
                let _ = on_event.send(event);
            },
        )
    })
    .await
}

#[tauri::command]
pub async fn comfy_cancel(app: AppHandle, address: String, prompt_id: String) -> comfy::Result<()> {
    waiting(move || {
        app.state::<Cancels>()
            .cancel(&Address::parse(&address)?, &prompt_id);
        Ok(())
    })
    .await
}

/// Fetches a finished picture into the assets of an open workspace.
#[tauri::command]
pub async fn comfy_download(
    app: AppHandle,
    address: String,
    output: comfy::Output,
    root: String,
    target: String,
) -> comfy::Result<()> {
    waiting(move || {
        let bytes = comfy::view(&Address::parse(&address)?, &output)?;
        let state = app.state::<AppState>();
        target_file(&state, &root, &target)
            .and_then(|file| Ok(fs::write(file, bytes)?))
            .map_err(|e| Failure::failed(show(e)))
    })
    .await
}

/// Removes the copy ComfyUI keeps of a picture that is safely in an open workspace (`root`, `path`). Only files the
/// app made, with exactly that content. Returns whether one was removed.
#[tauri::command]
pub async fn comfy_discard(
    app: AppHandle,
    address: String,
    folder: String,
    file: comfy::Output,
    root: String,
    path: String,
) -> comfy::Result<bool> {
    waiting(move || {
        let state = app.state::<AppState>();
        let kept = state
            .workspaces
            .root(&root)
            .and_then(|workspace| paths::asset_file(&workspace, &path))
            .map_err(|e| Failure::failed(show(e)))?;
        let kept = fs::read(kept).map_err(|e| Failure::failed(e.to_string()))?;
        // ComfyUI says how it was started, which tells where its folders are.
        let stats = comfy::get(&Address::parse(&address)?, "/system_stats")?;
        let argv: Vec<String> = stats["system"]["argv"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|a| a.as_str().map(String::from))
            .collect();
        let folder = folder.trim();
        let chosen = (!folder.is_empty()).then(|| Path::new(folder));
        Ok(comfy_files::discard(&argv, chosen, &file, &kept))
    })
    .await
}

/// The extra_model_paths.yaml inside or next to a ComfyUI folder, if there is one.
#[tauri::command(async)]
pub fn comfy_find_model_paths(folder: String) -> Option<String> {
    comfy_files::find_model_paths(Path::new(folder.trim()))
        .and_then(|file| file.to_str().map(String::from))
}

#[tauri::command]
pub async fn comfy_server_start(
    app: AppHandle,
    folder: String,
    address: String,
    model_paths: String,
    options: String,
) -> comfy::Result<()> {
    waiting(move || {
        app.state::<Server>().start(
            Path::new(&folder),
            &Address::parse(&address)?,
            &model_paths,
            &options,
        )
    })
    .await
}

/// An empty ComfyUI folder means none is chosen.
fn chosen(folder: &str) -> Option<&Path> {
    let folder = folder.trim();
    (!folder.is_empty()).then(|| Path::new(folder))
}

/// Ends the ComfyUI the app started, now or earlier. Returns whether there was one.
#[tauri::command]
pub async fn comfy_server_stop(
    app: AppHandle,
    folder: String,
    address: String,
) -> comfy::Result<bool> {
    waiting(move || {
        app.state::<Server>()
            .stop(chosen(&folder), &Address::parse(&address)?)
    })
    .await
}

/// Ends another ComfyUI from the chosen folder that holds the port, after the user agreed.
#[tauri::command]
pub async fn comfy_server_stop_other(
    app: AppHandle,
    folder: String,
    address: String,
    pid: u32,
) -> comfy::Result<()> {
    waiting(move || {
        app.state::<Server>()
            .stop_other(Path::new(folder.trim()), &Address::parse(&address)?, pid)
    })
    .await
}

#[tauri::command]
pub async fn comfy_server_inspect(
    app: AppHandle,
    folder: String,
    address: String,
) -> comfy::Result<Inspection> {
    waiting(move || {
        Ok(app
            .state::<Server>()
            .inspect(chosen(&folder), &Address::parse(&address)?))
    })
    .await
}

#[tauri::command]
pub async fn comfy_server_status(app: AppHandle) -> comfy::Result<Status> {
    waiting(move || Ok(app.state::<Server>().status())).await
}
