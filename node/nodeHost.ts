// Runs the data layer outside the desktop app, with Node's built-in SQLite. The tests use it, and it is the starting
// point for an MCP server. Zipping projects stays in the app (src-tauri/src/archive.rs).

import { existsSync } from "node:fs";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AssetStore, Database, Host, Statement, Workspace } from "../src/data/database.ts";
import { PROJECT_SUFFIX, safeFolderName } from "../src/data/naming.ts";

export function openNodeDatabase(file: string): Database & { close(): void } {
  const sqlite = new DatabaseSync(file);
  sqlite.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000");
  return {
    async select<T>(sql: string, params = []) {
      // node:sqlite returns objects without a prototype; copy them into ordinary ones.
      return sqlite
        .prepare(sql)
        .all(...params)
        .map((row) => ({ ...row })) as T[];
    },
    async batch(statements: Statement[]) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        for (const s of statements) sqlite.prepare(s.sql).run(...(s.params ?? []));
        sqlite.exec("COMMIT");
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
    async backup(fileName: string) {
      const target = join(dirname(file), fileName);
      if (!existsSync(target)) sqlite.prepare("VACUUM INTO ?").run(target);
    },
    close: () => sqlite.close(),
  };
}

function inside(root: string, path: string): string {
  const full = resolve(root, path);
  if (!path.startsWith("assets/") || !full.startsWith(resolve(root, "assets") + sep)) {
    throw new Error(`Not an asset path: ${path}`);
  }
  return full;
}

function assetStore(root: string): AssetStore {
  const prepare = async (path: string) => {
    const full = inside(root, path);
    await mkdir(dirname(full), { recursive: true });
    return full;
  };
  return {
    async importFile(source, target) {
      await copyFile(source, await prepare(target));
    },
    async writeText(target, content) {
      await writeFile(await prepare(target), content, "utf8");
    },
    async copyFrom(source: Workspace, from, to) {
      await copyFile(inside(source.root, from), await prepare(to));
    },
    async remove(path) {
      await rm(inside(root, path), { force: true });
    },
  };
}

export interface NodeHost extends Host {
  /** Closes every open database. */
  dispose(): void;
}

/** `appDir` holds the actor library; projects go wherever the caller says. */
export function createNodeHost(appDir: string): NodeHost {
  const open = new Map<string, { workspace: Workspace; close(): void; users: number }>();

  const openAt = async (root: string, file: string, create: boolean): Promise<Workspace> => {
    const key = resolve(root);
    const existing = open.get(key);
    if (existing) {
      existing.users++;
      return existing.workspace;
    }
    const dbFile = join(key, file);
    if (!create && !existsSync(dbFile)) throw new Error(`There is no project in ${key}`);
    await mkdir(key, { recursive: true });
    const db = openNodeDatabase(dbFile);
    const workspace: Workspace = { root: key, db, files: assetStore(key) };
    open.set(key, { workspace, close: db.close, users: 1 });
    return workspace;
  };

  return {
    library: async () => {
      const root = resolve(appDir, "library");
      return open.get(root)?.workspace ?? openAt(root, "library.db", true);
    },
    async createProjectFolder(parentDir, name) {
      await mkdir(parentDir, { recursive: true });
      const stem = safeFolderName(name);
      for (let n = 1; ; n++) {
        const path = join(parentDir, `${stem}${n === 1 ? "" : ` (${n})`}${PROJECT_SUFFIX}`);
        if (existsSync(path)) continue;
        await mkdir(join(path, "assets"), { recursive: true });
        return path;
      }
    },
    openWorkspace: (path, options) => openAt(path, "project.db", options?.create ?? false),
    async closeWorkspace(path) {
      const key = resolve(path);
      const entry = open.get(key);
      if (entry && --entry.users === 0) {
        entry.close();
        open.delete(key);
      }
    },
    async discardProjectFolder(path) {
      if (path.endsWith(PROJECT_SUFFIX)) await rm(path, { recursive: true, force: true });
    },
    exportProject: async () => {
      throw new Error("Export is only available in the app.");
    },
    importProject: async () => {
      throw new Error("Import is only available in the app.");
    },
    archiveProjectId: async () => {
      throw new Error("Reading export files is only available in the app.");
    },
    defaultProjectsDir: async () => join(appDir, "projects"),
    dispose() {
      for (const entry of open.values()) entry.close();
      open.clear();
    },
  };
}
