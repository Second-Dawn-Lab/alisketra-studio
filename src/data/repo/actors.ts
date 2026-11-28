// The global actor library, shared by all projects.

import type { Database, Workspace } from "../database.ts";
import type { Actor, ImageRef } from "../types.ts";
import { newId, nextPosition, updateStatement } from "../util.ts";
import { importImage, removeUnreferenced } from "./assets.ts";

export async function listActors(db: Database): Promise<Actor[]> {
  const [actors, images] = await Promise.all([
    db.select<Omit<Actor, "images">>(
      "SELECT id, name, notes FROM actor ORDER BY name COLLATE NOCASE, rowid",
    ),
    db.select<ImageRef & { actorId: string }>(
      "SELECT id, actor_id AS actorId, path FROM actor_image ORDER BY position, rowid",
    ),
  ]);
  return actors.map((a) => ({
    ...a,
    images: images.filter((i) => i.actorId === a.id).map(({ id, path }) => ({ id, path })),
  }));
}

export async function addActor(
  db: Database,
  name?: string,
  notes = "",
  id = newId(),
): Promise<string> {
  const count = (await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM actor"))[0].n;
  await db.batch([
    {
      sql: "INSERT INTO actor (id, name, notes, created_at) VALUES (?, ?, ?, ?)",
      params: [
        id,
        name ?? `Actor_${String(count + 1).padStart(3, "0")}`,
        notes,
        new Date().toISOString(),
      ],
    },
  ]);
  return id;
}

export async function updateActor(
  db: Database,
  id: string,
  patch: { name?: string; notes?: string },
): Promise<void> {
  const statement = updateStatement("actor", id, patch);
  if (statement) await db.batch([statement]);
}

export async function deleteActor(library: Workspace, id: string): Promise<void> {
  const images = await library.db.select<{ path: string }>(
    "SELECT path FROM actor_image WHERE actor_id = ?",
    [id],
  );
  await library.db.batch([
    { sql: "DELETE FROM actor WHERE id = ?", params: [id] },
    { sql: "INSERT OR IGNORE INTO deleted_actor (id) VALUES (?)", params: [id] },
  ]);
  await removeUnreferenced(
    library,
    images.map((i) => i.path),
  );
}

export async function addActorImage(
  library: Workspace,
  actorId: string,
  sourcePath: string,
): Promise<void> {
  const path = await importImage(library, sourcePath, "actors");
  const position = await nextPosition(library.db, "actor_image", "actor_id = ?", [actorId]);
  try {
    await library.db.batch([
      {
        sql: "INSERT INTO actor_image (id, actor_id, path, position) VALUES (?, ?, ?, ?)",
        params: [newId(), actorId, path, position],
      },
    ]);
  } catch (e) {
    await library.files.remove(path).catch(() => {});
    throw e;
  }
}

export async function removeActorImage(library: Workspace, imageId: string): Promise<void> {
  const rows = await library.db.select<{ path: string }>(
    "SELECT path FROM actor_image WHERE id = ?",
    [imageId],
  );
  await library.db.batch([{ sql: "DELETE FROM actor_image WHERE id = ?", params: [imageId] }]);
  await removeUnreferenced(
    library,
    rows.map((r) => r.path),
  );
}
