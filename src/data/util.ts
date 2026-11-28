// Small pure helpers: ids, ordering, file names.

import type { Database, Statement } from "./database.ts";

export const newId = (): string => globalThis.crypto.randomUUID();

/** A copy of `list` with the item at `from` moved to `to` (clamped to the list). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = list.slice();
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

type OrderedTable =
  | "episode"
  | "script_scene"
  | "scene"
  | "shot"
  | "place"
  | "place_image"
  | "actor_image"
  | "character"
  | "bible_fact";

/** Statements that store the order of `ids` as positions 0, 1, 2, … */
export function positionStatements(table: OrderedTable, ids: readonly string[]): Statement[] {
  return ids.map((id, position) => ({
    sql: `UPDATE ${table} SET position = ? WHERE id = ?`,
    params: [position, id],
  }));
}

export async function orderedIds(
  db: Database,
  table: OrderedTable,
  where = "1",
  params: string[] = [],
): Promise<string[]> {
  const rows = await db.select<{ id: string }>(
    `SELECT id FROM ${table} WHERE ${where} ORDER BY position, rowid`,
    params,
  );
  return rows.map((r) => r.id);
}

export async function nextPosition(
  db: Database,
  table: OrderedTable,
  where = "1",
  params: string[] = [],
): Promise<number> {
  const rows = await db.select<{ n: number }>(
    `SELECT COALESCE(MAX(position) + 1, 0) AS n FROM ${table} WHERE ${where}`,
    params,
  );
  return rows[0]?.n ?? 0;
}

/** Moves one row up or down (or to any index) among its siblings. */
export async function reposition(
  db: Database,
  table: OrderedTable,
  id: string,
  toIndex: number,
  where = "1",
  params: string[] = [],
): Promise<void> {
  const ids = await orderedIds(db, table, where, params);
  const from = ids.indexOf(id);
  if (from < 0) return;
  await db.batch(positionStatements(table, moveItem(ids, from, toIndex)));
}

/** A `SET a = ?, b = ?` update from the defined fields of a patch. Returns `null` when there is nothing to write. */
export function updateStatement(
  table: string,
  id: string,
  columns: Record<string, string | number | null | undefined>,
  idColumn = "id",
): Statement | null {
  const entries = Object.entries(columns).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return null;
  return {
    sql: `UPDATE ${table} SET ${entries.map(([k]) => `${k} = ?`).join(", ")} WHERE ${idColumn} = ?`,
    params: [...entries.map(([, v]) => v as string | number | null), id],
  };
}

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"] as const;

/** The lower-case extension of an image file name, or `null` if it is not a supported image. */
export function imageExtension(path: string): string | null {
  const match = /\.([a-z0-9]+)$/i.exec(path);
  const ext = match?.[1].toLowerCase() ?? "";
  return (IMAGE_EXTENSIONS as readonly string[]).includes(ext) ? ext : null;
}

export function extensionOf(path: string): string {
  return /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() ?? "png";
}
