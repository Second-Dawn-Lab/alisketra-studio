// Image files and the rows that point at them. A file is deleted only when nothing refers to it any more
// (a duplicated shot shares its picture).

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

/** Every table that can hold an asset path. */
async function referenceQueries(ws: Workspace): Promise<string[]> {
  const tables = await ws.db.select<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  const has = new Set(tables.map((t) => t.name));
  return [
    ["shot", "SELECT 1 FROM shot WHERE image_path = ? LIMIT 1"],
    ["place_image", "SELECT 1 FROM place_image WHERE path = ? LIMIT 1"],
    ["actor_image", "SELECT 1 FROM actor_image WHERE path = ? LIMIT 1"],
  ]
    .filter(([table]) => has.has(table))
    .map(([, sql]) => sql);
}

export async function removeUnreferenced(ws: Workspace, paths: (string | null)[]): Promise<void> {
  const queries = await referenceQueries(ws);
  for (const path of new Set(paths.filter((p): p is string => !!p))) {
    let used = false;
    for (const sql of queries) used ||= (await ws.db.select(sql, [path])).length > 0;
    // A file that cannot be removed (open in another program) only wastes space: the change itself is already saved.
    if (!used) await ws.files.remove(path).catch((e) => console.warn("Could not remove", path, e));
  }
}
