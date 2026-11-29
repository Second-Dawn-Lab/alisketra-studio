// The one style a project's scenes are drawn in: a copy of a version of a library style, with its pictures, so that
// the project stays as approved however the library changes, and stays complete when it is exported.

import type { Database, Workspace } from "../database.ts";
import { newId } from "../util.ts";
import { removeUnreferenced } from "./assets.ts";
import {
  latestSnapshot,
  parseSnapshot,
  saveStyleVersion,
  type StyleFields,
  type StyleSnapshot,
} from "./styles.ts";
import { copyPictures } from "./transfer.ts";

export async function getProjectStyle(db: Database): Promise<StyleSnapshot | null> {
  const [row] = await db.select<Record<string, string | number>>(
    `SELECT style_id AS styleId, version, name, description, prompt, mood, palette, preset, refs, board
       FROM project_style WHERE id = 1`,
  );
  if (!row) return null;
  const { refs, ...rest } = row;
  return parseSnapshot(JSON.stringify({ ...rest, references: JSON.parse(String(refs)) }));
}

export async function setProjectStyle(
  project: Workspace,
  library: Workspace,
  style: StyleSnapshot,
): Promise<void> {
  const before = await getProjectStyle(project.db);
  const wanted = [style.board, ...style.references].filter(Boolean);
  const present = await copyPictures(library, project, wanted);
  await project.db.batch([
    {
      sql: `INSERT OR REPLACE INTO project_style
              (id, style_id, version, name, description, prompt, mood, palette, preset, refs, board, picked_at)
            VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        style.styleId,
        style.version,
        style.name,
        style.description,
        style.prompt,
        style.mood,
        style.palette,
        style.preset,
        JSON.stringify(style.references.filter((r) => present.has(r))),
        present.has(style.board) ? style.board : "",
        new Date().toISOString(),
      ],
    },
  ]);
  if (before) await removeUnreferenced(project, [before.board, ...before.references]);
}

/** The newer version the library has of the project's style, if it has one. It is only taken when the user asks. */
export async function newerVersion(
  library: Database,
  style: StyleSnapshot,
): Promise<StyleSnapshot | null> {
  const latest = await latestSnapshot(library, style.styleId);
  return latest && latest.version > style.version ? latest : null;
}

/**
 * Version 0.2's first form kept a project's style in the project. An approved one moves to the library (once for
 * equal styles) and stays the project's style.
 */
export async function adoptLegacyStyle(project: Workspace, library: Workspace): Promise<void> {
  const [old] = await project.db.select<StyleFields>(
    "SELECT name, prompt, mood, palette FROM style WHERE status = 'approved' ORDER BY number DESC LIMIT 1",
  );
  if (!old) return;
  if (!(await getProjectStyle(project.db))) {
    const name = old.name.trim() || "Project style";
    const params = [name, old.prompt, old.mood, old.palette];
    const [same] = await library.db.select<{ id: string }>(
      "SELECT id FROM style WHERE name = ? AND prompt = ? AND mood = ? AND palette = ?",
      params,
    );
    const id = same?.id ?? newId();
    if (!same) {
      await library.db.batch([
        {
          sql: "INSERT INTO style (id, name, prompt, mood, palette, created_at) VALUES (?, ?, ?, ?, ?, ?)",
          params: [id, ...params, new Date().toISOString()],
        },
      ]);
    }
    await saveStyleVersion(library.db, id);
    await setProjectStyle(project, library, (await latestSnapshot(library.db, id))!);
  }
  await project.db.batch([{ sql: "DELETE FROM style" }]);
}
