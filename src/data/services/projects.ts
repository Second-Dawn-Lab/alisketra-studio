// Creating, opening, exporting and importing projects.

import type { Host, Workspace } from "../database.ts";
import { getProject, insertEpisodeStatement, listEpisodes } from "../repo/episodes.ts";
import { adoptLegacyStyle } from "../repo/projectStyle.ts";
import {
  LIBRARY_MIGRATIONS,
  migrate,
  PROJECT_MIGRATIONS,
  readSchemaVersion,
  SchemaError,
} from "../schema.ts";
import { projectStatusLine } from "../status.ts";
import type { Platform, Project, ProjectKind } from "../types.ts";
import { newId } from "../util.ts";
import { hasSeasons, projectSubtitle, type NewProjectInput } from "../wizard.ts";
import { syncActors } from "./actorSync.ts";

export const COVER_COLORS = ["#2C3E6B", "#6B5A3E", "#3F6350", "#6B3E55", "#355E6B", "#7A4A32"];

export interface OpenProject {
  path: string;
  workspace: Workspace;
  library: Workspace;
  project: Project;
}

const libraries = new WeakMap<Host, Promise<Workspace>>();

/** The studio library, brought up to date. Asked for twice at once, it is upgraded only once. */
export function openLibrary(host: Host): Promise<Workspace> {
  let library = libraries.get(host);
  if (!library) {
    library = (async () => {
      const workspace = await host.library();
      await migrate(workspace.db, LIBRARY_MIGRATIONS, "library");
      return workspace;
    })();
    libraries.set(host, library);
    library.catch(() => libraries.delete(host));
  }
  return library;
}

export interface ProjectSeed {
  kind: ProjectKind;
  platform: Platform;
  minutes: number;
  episodeTitles: string[];
}

/** Creates the folder and database of a new project. `fill` adds more content before the project is considered made. */
export async function createProjectFrom(
  host: Host,
  parentDir: string,
  name: string,
  seed: ProjectSeed,
  fill?: (workspace: Workspace, episodeIds: string[], seasonId: string | null) => Promise<void>,
): Promise<string> {
  const title = name.trim();
  if (!title) throw new Error("Give the project a name.");
  const path = await host.createProjectFolder(parentDir, title);
  let opened = false;
  try {
    const workspace = await host.openWorkspace(path, { create: true });
    opened = true;
    await migrate(workspace.db, PROJECT_MIGRATIONS);
    const seasonId = hasSeasons(seed.kind) ? newId() : null;
    const episodeIds = seed.episodeTitles.map(() => newId());
    const color = COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)];
    await workspace.db.batch([
      {
        sql: `INSERT INTO project (id, name, kind, platform, target_minutes, cover_color, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [
          newId(),
          title,
          seed.kind,
          seed.platform,
          seed.minutes,
          color,
          new Date().toISOString(),
        ],
      },
      ...(seasonId
        ? [
            {
              sql: "INSERT INTO season (id, number, title) VALUES (?, 1, 'Season 1')",
              params: [seasonId],
            },
          ]
        : []),
      ...seed.episodeTitles.map((episodeTitle, position) =>
        insertEpisodeStatement({
          id: episodeIds[position],
          seasonId,
          title: episodeTitle,
          targetMinutes: seed.minutes,
          position,
        }),
      ),
    ]);
    await fill?.(workspace, episodeIds, seasonId);
    await host.closeWorkspace(path);
    return path;
  } catch (e) {
    if (opened) await host.closeWorkspace(path).catch(() => {});
    await host.discardProjectFolder(path).catch(() => {});
    throw e;
  }
}

export function createProject(
  host: Host,
  parentDir: string,
  input: NewProjectInput,
): Promise<string> {
  const single = !hasSeasons(input.kind);
  const count = single ? 1 : input.episodes;
  return createProjectFrom(host, parentDir, input.name, {
    kind: input.kind,
    platform: input.platform,
    minutes: input.minutes,
    episodeTitles: Array.from({ length: count }, (_, i) =>
      single ? input.name.trim() : `Episode ${i + 1}`,
    ),
  });
}

async function checkIsProject(workspace: Workspace): Promise<void> {
  if ((await readSchemaVersion(workspace.db)) === 0) {
    throw new SchemaError("This folder does not contain an Alisketra project.");
  }
}

/** Opens a project folder, brings its database up to date and matches its cast with the actor library. */
export async function openProject(
  host: Host,
  path: string,
  options: { restoreDeletedActors?: boolean } = {},
): Promise<OpenProject> {
  const library = await openLibrary(host);
  const workspace = await host.openWorkspace(path);
  try {
    await checkIsProject(workspace);
    await migrate(workspace.db, PROJECT_MIGRATIONS, "project");
    const project = await getProject(workspace.db);
    await adoptLegacyStyle(workspace, library);
    await syncActors(workspace, library, { restoreDeleted: options.restoreDeletedActors });
    return { path: workspace.root, workspace, library, project };
  } catch (e) {
    await host.closeWorkspace(workspace.root).catch(() => {});
    throw e;
  }
}

export async function exportProject(host: Host, open: OpenProject, zipPath: string): Promise<void> {
  await syncActors(open.workspace, open.library);
  await host.exportProject(open.path, zipPath);
}

/** Unpacks a zip into `parentDir`, opens the result and returns it. A zip that is no project leaves nothing behind. */
export async function importProject(
  host: Host,
  zipPath: string,
  parentDir: string,
): Promise<OpenProject> {
  const path = await host.importProject(zipPath, parentDir);
  try {
    return await openProject(host, path, { restoreDeletedActors: true });
  } catch (e) {
    await host.discardProjectFolder(path).catch(() => {});
    throw e;
  }
}

/**
 * The folder among `paths` that already holds the project in this export file, if any. Opening a file that was opened
 * before can then offer the project the user has been working on, not only another copy.
 */
export async function findImportedCopy(
  host: Host,
  archivePath: string,
  paths: readonly string[],
): Promise<string | null> {
  const id = await host.archiveProjectId(archivePath);
  for (const path of paths) {
    try {
      const workspace = await host.openWorkspace(path);
      try {
        await checkIsProject(workspace);
        if ((await getProject(workspace.db)).id === id) return path;
      } finally {
        await host.closeWorkspace(workspace.root);
      }
    } catch {
      // A recent project that was moved or deleted is simply not a match.
    }
  }
  return null;
}

export interface ProjectSummary {
  name: string;
  kind: ProjectKind;
  coverColor: string;
  subtitle: string;
  status: string;
}

/** What a project card on the home screen shows. Reads only; nothing in the project changes. */
export async function readProjectSummary(host: Host, path: string): Promise<ProjectSummary> {
  const workspace = await host.openWorkspace(path);
  try {
    await checkIsProject(workspace);
    const project = await getProject(workspace.db);
    const episodes = await listEpisodes(workspace.db);
    return {
      name: project.name,
      kind: project.kind,
      coverColor: project.coverColor,
      subtitle: projectSubtitle(
        project.kind,
        project.platform,
        episodes.length,
        project.targetMinutes,
      ),
      status: projectStatusLine(episodes, !hasSeasons(project.kind)),
    };
  } finally {
    await host.closeWorkspace(workspace.root);
  }
}
