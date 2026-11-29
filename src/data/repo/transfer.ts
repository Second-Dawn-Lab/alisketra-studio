// Copying pictures from one workspace to another, with the records of what made them.

import type { SqlValue, Statement, Workspace } from "../database.ts";

/** Statements that put rows into a table; a row that is already there stays as it is. */
export const insertRows = (table: string, rows: Record<string, SqlValue>[]): Statement[] =>
  rows.map((row) => {
    const columns = Object.keys(row);
    return {
      sql: `INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      params: columns.map((c) => row[c]),
    };
  });

/**
 * Copies picture files that `to` does not have yet, and their records. Returns the paths that are there afterwards;
 * a picture that cannot be copied is left out.
 */
export async function copyPictures(
  from: Workspace,
  to: Workspace,
  paths: Iterable<string>,
): Promise<Set<string>> {
  const present = new Set<string>();
  for (const path of new Set(paths)) {
    const records = await from.db.select("SELECT * FROM image WHERE path = ?", [path]);
    const known = await to.db.select("SELECT 1 FROM image WHERE path = ?", [path]);
    try {
      // The app's picture names are unique and a picture never changes, so one that has a record is there.
      if (!known.length) await to.files.copyFrom(from, path, path);
    } catch (e) {
      console.warn("Could not copy a picture", path, e);
      continue;
    }
    await to.db.batch(insertRows("image", records));
    present.add(path);
  }
  return present;
}
