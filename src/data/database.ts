// The only things the data layer needs from the outside world. The desktop app implements them with Tauri commands
// (src/platform/tauri.ts), Node implements them with node:sqlite (node/nodeHost.ts).

export type SqlValue = string | number | null;

export interface Statement {
  sql: string;
  params?: SqlValue[];
}

export interface Database {
  select<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** Runs all statements in one transaction: either all of them are applied or none. */
  batch(statements: Statement[]): Promise<void>;
  /** Writes a copy of the database next to it under `fileName`; an existing file of that name is left alone. */
  backup(fileName: string): Promise<void>;
}

/** Files next to a database. All paths are relative to the workspace folder and use "/". */
export interface AssetStore {
  /** Copies a file picked by the user into the workspace. */
  importFile(sourcePath: string, targetPath: string): Promise<void>;
  /** Writes a small text asset (the example project's drawings). */
  writeText(targetPath: string, content: string): Promise<void>;
  /** Copies a file from another workspace. */
  copyFrom(source: Workspace, sourcePath: string, targetPath: string): Promise<void>;
  /** Removes a file. A file that is already gone is not an error. */
  remove(path: string): Promise<void>;
}

/** A folder holding a database and assets: a project, or the global actor library. */
export interface Workspace {
  root: string;
  db: Database;
  files: AssetStore;
}

export interface RecentProject {
  path: string;
  name: string;
  openedAt: string;
}

/** What the platform has to provide to create, open and move projects. */
export interface Host {
  /** The app-wide library (global actors). Created and migrated by the caller. */
  library(): Promise<Workspace>;
  /** Creates "<name>.alisketra/" with an assets folder inside `parentDir` and returns its path. Never overwrites. */
  createProjectFolder(parentDir: string, name: string): Promise<string>;
  /**
   * Opens a project folder. With `create`, a missing project.db is created (a new project); without it, a missing
   * project.db is an error.
   */
  openWorkspace(path: string, options?: { create?: boolean }): Promise<Workspace>;
  closeWorkspace(path: string): Promise<void>;
  /** Removes a project folder that this app has just created and could not finish. */
  discardProjectFolder(path: string): Promise<void>;
  exportProject(projectPath: string, zipPath: string): Promise<void>;
  /** The id of the project inside an export file (.alisketra or .zip). */
  archiveProjectId(archivePath: string): Promise<string>;
  /** Unpacks a project zip into `parentDir` and returns the new project folder. */
  importProject(zipPath: string, parentDir: string): Promise<string>;
  defaultProjectsDir(): Promise<string>;
}
