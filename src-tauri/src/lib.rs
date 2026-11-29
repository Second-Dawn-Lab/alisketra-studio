//! Alisketra Studio backend: settings, the SQLite bridge, asset files and project zips; opening project files from
//! the system, and quitting only after the web view has saved.

mod archive;
mod assets;
mod comfy;
mod comfy_files;
mod comfy_process;
mod comfy_server;
mod commands;
mod db;
mod menu;
mod open;
mod paths;
mod quit;
#[cfg(test)]
mod testdir;

use std::path::Path;

use tauri::{Manager, RunEvent};

use commands::AppState;

pub fn run() {
    let requests = open::OpenRequests::default();
    // Windows: a double-clicked file arrives as an argument of the first start. (On macOS there are none here.)
    if let Ok(working_dir) = std::env::current_dir() {
        requests.push(open::from_args(std::env::args_os(), &working_dir));
    }

    let mut builder = tauri::Builder::default()
        // Must be registered first: a second start hands its files to the running window and ends.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open::receive(app, open::from_args(args, Path::new(&cwd)));
            open::show_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .manage(requests)
        .manage(quit::Quit::default())
        .manage(comfy::Cancels::default())
        .manage(comfy_server::Server::new(dawn_core::app_dir(commands::APP)))
        .register_asynchronous_uri_scheme_protocol(assets::SCHEME, |context, request, responder| {
            let app = context.app_handle().clone();
            std::thread::spawn(move || {
                let state = app.state::<AppState>();
                responder.respond(assets::respond(&state.workspaces, &request));
            });
        })
        .invoke_handler(tauri::generate_handler![
            commands::settings_load,
            commands::settings_save,
            commands::app_info,
            commands::default_projects_dir,
            commands::library_open,
            commands::workspace_open,
            commands::workspace_close,
            commands::db_select,
            commands::db_batch,
            commands::db_backup,
            commands::comfy_get,
            commands::comfy_post,
            commands::comfy_upload,
            commands::comfy_run,
            commands::comfy_cancel,
            commands::comfy_download,
            commands::comfy_discard,
            commands::comfy_find_model_paths,
            commands::comfy_server_start,
            commands::comfy_server_stop,
            commands::comfy_server_stop_other,
            commands::comfy_server_status,
            commands::comfy_server_inspect,
            commands::asset_import,
            commands::asset_write,
            commands::asset_copy,
            commands::asset_remove,
            commands::project_create_folder,
            commands::project_discard_folder,
            commands::project_export,
            commands::project_import,
            commands::project_archive_id,
            commands::take_open_requests,
            commands::quit_answer,
            commands::quit_now,
        ]);
    // macOS only: a menu bar whose Quit saves first. Windows has no menu bar.
    if cfg!(target_os = "macos") {
        builder = builder.menu(menu::build).on_menu_event(|app, event| {
            if event.id() == menu::QUIT {
                quit::request(app);
            }
        });
    }

    builder
        .build(tauri::generate_context!())
        .expect("error while starting Alisketra Studio")
        .run(|app, event| match event {
            RunEvent::ExitRequested { api, .. } if quit::holds_exit(app) => {
                api.prevent_exit();
                quit::request(app);
            }
            // macOS: files double-clicked in Finder, at the first start too.
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                let requests = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .filter_map(|path| open::request_for(&path))
                    .collect();
                open::receive(app, requests);
            }
            // A ComfyUI started from here goes with the app and frees its memory.
            RunEvent::Exit => app.state::<comfy_server::Server>().stop_own(),
            _ => {}
        });
}
