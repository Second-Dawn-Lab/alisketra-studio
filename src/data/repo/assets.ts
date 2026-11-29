// Image files and the rows that point at them. A file is deleted only when nothing refers to it any more
// (a duplicated shot shares its picture, two versions of an actor share candidates).

import type { Workspace } from "../database.ts";
import { imageExtension, newId } from "../util.ts";

export class UnsupportedImageError extends Error {}

/** Copies a picked image into the workspace and returns its relative path. */
export async function importImage(
  ws: Workspace,
  sourcePath: string,
  folder: string,
): Promise<string> {
  const ext = imageExtension(sourcePath);
  if (!ext) throw new UnsupportedImageError("Pick a PNG, JPEG, WebP, GIF or BMP image.");
  const path = `assets/${folder}/${newId()}.${ext}`;
  await ws.files.importFile(sourcePath, path);
  return path;
}

/** A path as it stands inside a stored JSON list or object. */
const quoted = "'\"' || ?1 || '\"'";

/** Every place that can hold an asset path, by table. Each query takes the path as its only parameter. */
const REFERENCES: [table: string, sql: string][] = [
  ["shot", "SELECT 1 FROM shot WHERE image_path = ?1 LIMIT 1"],
  ["place_image", "SELECT 1 FROM place_image WHERE path = ?1 LIMIT 1"],
  ["actor_image", "SELECT 1 FROM actor_image WHERE path = ?1 LIMIT 1"],
  [
    "candidate",
    "SELECT 1 FROM candidate c JOIN image i ON i.id = c.image_id WHERE i.path = ?1 LIMIT 1",
  ],
  // A style an actor was drawn in keeps its reference pictures and board.
  ["actor_version", `SELECT 1 FROM actor_version WHERE instr(style, ${quoted}) > 0 LIMIT 1`],
  [
    "style_version",
    `SELECT 1 FROM style_version WHERE board = ?1 OR instr(refs, ${quoted}) > 0 LIMIT 1`,
  ],
  [
    "project_style",
    `SELECT 1 FROM project_style WHERE board = ?1 OR instr(refs, ${quoted}) > 0 LIMIT 1`,
  ],
];

async function referenceQueries(ws: Workspace): Promise<{ queries: string[]; images: boolean }> {
  const tables = await ws.db.select<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  const has = new Set(tables.map((t) => t.name));
  return {
    queries: REFERENCES.filter(([table]) => has.has(table)).map(([, sql]) => sql),
    images: has.has("image"),
  };
}

export async function removeUnreferenced(ws: Workspace, paths: (string | null)[]): Promise<void> {
  const { queries, images } = await referenceQueries(ws);
  for (const path of new Set(paths.filter((p): p is string => !!p))) {
    let used = false;
    for (const sql of queries) used ||= (await ws.db.select(sql, [path])).length > 0;
    if (used) continue;
    // The record of what made the picture goes with it.
    if (images) await ws.db.batch([{ sql: "DELETE FROM image WHERE path = ?", params: [path] }]);
    // A file that cannot be removed (open in another program) only wastes space: the change itself is already saved.
    await ws.files.remove(path).catch((e) => console.warn("Could not remove", path, e));
  }
}
