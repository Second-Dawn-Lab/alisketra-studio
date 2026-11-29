// The desktop side of the app: the only file that talks to Tauri. It implements the data layer's Host with the
// commands in src-tauri, and offers file pickers and window functions.

import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { downloadDir, join } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Database, Host, Statement, Workspace } from "../data/database.ts";
import {
  EXPORT_FORMATS,
  exportFileName,
  IMPORT_EXTENSIONS,
  type ExportFormat,
} from "../data/exportFormats.ts";
import { PROJECT_SUFFIX, safeFolderName } from "../data/naming.ts";
import { sanitizeSettings, type AppSettings, type ThemeChoice } from "../data/settings.ts";
import { IMAGE_EXTENSIONS } from "../data/util.ts";

function database(root: string): Database {
  return {
    select: <T>(sql: string, params = []) => invoke<T[]>("db_select", { root, sql, params }),
    backup: (fileName) => invoke("db_backup", { root, fileName }),
    batch: async (statements: Statement[]) => {
      if (statements.length === 0) return;
      await invoke("db_batch", {
        root,
        statements: statements.map((s) => ({ sql: s.sql, params: s.params ?? [] })),
      });
    },
  };
}

function workspace(root: string): Workspace {
  return {
    root,
    db: database(root),
    files: {
      importFile: (source, target) => invoke("asset_import", { root, source, target }),
      writeText: (target, content) => invoke("asset_write", { root, target, content }),
      copyFrom: (from, path, target) =>
        invoke("asset_copy", { fromRoot: from.root, from: path, root, target }),
      remove: (path) => invoke("asset_remove", { root, path }),
    },
  };
}

let library: Promise<Workspace> | null = null;

export const tauriHost: Host = {
  library() {
    // Opened once and kept open while the app runs.
    library ??= invoke<string>("library_open")
      .then(workspace)
      .catch((e) => {
        library = null;
        throw e;
      });
    return library;
  },
  createProjectFolder: (parentDir, name) =>
    invoke("project_create_folder", { parent: parentDir, stem: safeFolderName(name) }),
  openWorkspace: async (path, options) =>
    workspace(await invoke<string>("workspace_open", { path, create: options?.create ?? false })),
  closeWorkspace: (path) => invoke("workspace_close", { root: path }),
  discardProjectFolder: (path) => invoke("project_discard_folder", { path }),
  exportProject: (projectPath, zipPath) => invoke("project_export", { root: projectPath, zipPath }),
  importProject: (zipPath, parentDir) => invoke("project_import", { zipPath, parent: parentDir }),
  archiveProjectId: (path) => invoke("project_archive_id", { path }),
  defaultProjectsDir: () => invoke("default_projects_dir"),
};

/** The URL under which the web view can show a picture from an open project or the actor library. */
export const assetUrl = (root: string, path: string): string =>
  convertFileSrc(`${root}\n${path}`, "alisketra-asset");

export interface AppInfo {
  version: string;
  dataDir: string;
}
export const appInfo = () => invoke<AppInfo>("app_info");

/** Settings are one JSON file written by the backend. Saves run one after another, each with the latest values. */
export function settingsBackend() {
  let latest: AppSettings = sanitizeSettings(null);
  let chain: Promise<unknown> = Promise.resolve();
  return {
    async load() {
      latest = sanitizeSettings(await invoke("settings_load"));
      return latest;
    },
    save(patch: Partial<AppSettings>) {
      latest = { ...latest, ...patch };
      const result = chain.then(async () => {
        await invoke("settings_save", { settings: latest });
        return latest;
      });
      chain = result.catch(() => {});
      return result;
    },
    flush: () => chain,
  };
}

// --- File pickers -----------------------------------------------------------

const single = (picked: string | string[] | null): string | null =>
  Array.isArray(picked) ? (picked[0] ?? null) : picked;

export const pickImage = async (title: string): Promise<string | null> =>
  single(
    await open({
      title,
      multiple: false,
      filters: [{ name: "Images", extensions: [...IMAGE_EXTENSIONS] }],
    }),
  );

export const pickProjectFolder = async (defaultPath: string): Promise<string | null> =>
  single(
    await open({
      title: `Open a project folder (*${PROJECT_SUFFIX})`,
      directory: true,
      defaultPath,
    }),
  );

export const pickFile = async (title: string, extensions: string[]): Promise<string | null> =>
  single(await open({ title, multiple: false, filters: [{ name: title, extensions }] }));

export const pickFolder = async (title: string, defaultPath: string): Promise<string | null> =>
  single(await open({ title, directory: true, defaultPath }));

export const pickImportFile = async (): Promise<string | null> =>
  single(
    await open({
      title: "Import a project",
      multiple: false,
      filters: [{ name: "Alisketra project or zip", extensions: [...IMPORT_EXTENSIONS] }],
    }),
  );

export async function pickExportFile(
  projectName: string,
  format: ExportFormat,
): Promise<string | null> {
  const name = exportFileName(projectName, format);
  // Downloads, not the projects folder: a project folder there has the same name as an ".alisketra" export.
  const defaultPath = await downloadDir()
    .then((dir) => join(dir, name))
    .catch(() => name);
  return save({
    title: "Export project",
    defaultPath,
    filters: [
      { name: EXPORT_FORMATS.find((f) => f.value === format)!.label, extensions: [format] },
    ],
  });
}

// --- Window -----------------------------------------------------------------

/** Makes the native title bar match the theme. */
export function setWindowTheme(theme: ThemeChoice): void {
  void getCurrentWindow()
    .setTheme(theme === "system" ? null : theme)
    .catch((e) => console.warn("Could not set the window theme", e));
}

/** Runs `beforeClose` when the window is closed. The window stays open if it resolves to `false`. */
export function onWindowClose(beforeClose: () => Promise<boolean>): () => void {
  const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
    if (!(await beforeClose())) event.preventDefault();
  });
  return () => void unlisten.then((stop) => stop());
}

// --- Requests from the system -----------------------------------------------

/** A project file (to import) or project folder (to open) that the system asked the app to open. */
export interface OpenRequest {
  path: string;
  folder: boolean;
}

/**
 * Hands every file the system asks to open to `handle`: those that started the app and those that arrive later.
 */
export function onOpenRequest(handle: (request: OpenRequest) => void): () => void {
  const take = async () => {
    for (const request of await invoke<OpenRequest[]>("take_open_requests")) handle(request);
  };
  // Listen first, then look: nothing can arrive in between and be missed.
  const unlisten = listen("open-requested", () => void take());
  void unlisten.then(take);
  return () => void unlisten.then((stop) => stop());
}

/**
 * Runs `beforeQuit` when the system asks the app to quit (Cmd+Q on macOS) and quits unless it resolves to `false`.
 */
export function onQuitRequest(beforeQuit: () => Promise<boolean>): () => void {
  let busy = false;
  const unlisten = listen("quit-requested", async () => {
    // The backend waits for this answer; without it, it quits after a few seconds.
    await invoke("quit_answer");
    if (busy) return;
    busy = true;
    try {
      if (await beforeQuit()) await invoke("quit_now");
    } finally {
      busy = false;
    }
  });
  return () => void unlisten.then((stop) => stop());
}
