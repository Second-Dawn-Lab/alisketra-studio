//! Alisketra Studio backend: settings, the SQLite bridge, asset files and project zips.

mod archive;
mod assets;
mod commands;
mod db;
mod paths;
#[cfg(test)]
mod testdir;

use tauri::Manager;

use commands::AppState;

pub fn run() {
    tauri::Builder::default()
        // Must be registered first: a second launch just brings the running window forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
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
            commands::asset_import,
            commands::asset_write,
            commands::asset_copy,
            commands::asset_remove,
            commands::project_create_folder,
            commands::project_discard_folder,
            commands::project_export,
            commands::project_import,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Alisketra Studio");
}
