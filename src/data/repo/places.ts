import type { Database, Workspace } from "../database.ts";
import type { ImageRef, Place } from "../types.ts";
import { newId, nextPosition, orderedIds, positionStatements, updateStatement } from "../util.ts";
import { importImage, removeUnreferenced } from "./assets.ts";
import { imageRecord, imageStatement } from "./images.ts";

export async function listPlaces(db: Database): Promise<Place[]> {
  const [places, images] = await Promise.all([
    db.select<Omit<Place, "images">>(
      `SELECT p.id, p.name, p.facts,
          (SELECT COUNT(*) FROM shot h JOIN scene n ON n.id = h.scene_id WHERE n.place_id = p.id) AS shotCount
         FROM place p ORDER BY p.position, p.rowid`,
    ),
    db.select<ImageRef & { placeId: string }>(
      "SELECT id, place_id AS placeId, path FROM place_image ORDER BY position, rowid",
    ),
  ]);
  return places.map((p) => ({
    ...p,
    images: images.filter((i) => i.placeId === p.id).map(({ id, path }) => ({ id, path })),
  }));
}

export async function addPlace(db: Database, name = "New place", facts = ""): Promise<string> {
  const position = await nextPosition(db, "place");
  const id = newId();
  await db.batch([
    {
      sql: "INSERT INTO place (id, name, facts, position) VALUES (?, ?, ?, ?)",
      params: [id, name, facts, position],
    },
  ]);
  return id;
}

export async function updatePlace(
  db: Database,
  id: string,
  patch: { name?: string; facts?: string },
): Promise<void> {
  const statement = updateStatement("place", id, patch);
  if (statement) await db.batch([statement]);
}

/** Scenes set in the place stay; they just have no place afterwards. */
export async function deletePlace(ws: Workspace, id: string): Promise<void> {
  const images = await ws.db.select<{ path: string }>(
    "SELECT path FROM place_image WHERE place_id = ?",
    [id],
  );
  const rest = (await orderedIds(ws.db, "place")).filter((x) => x !== id);
  await ws.db.batch([
    { sql: "DELETE FROM place WHERE id = ?", params: [id] },
    ...positionStatements("place", rest),
  ]);
  await removeUnreferenced(
    ws,
    images.map((i) => i.path),
  );
}

export async function addPlaceImage(
  ws: Workspace,
  placeId: string,
  sourcePath: string,
): Promise<void> {
  const path = await importImage(ws, sourcePath, "places");
  const position = await nextPosition(ws.db, "place_image", "place_id = ?", [placeId]);
  try {
    await ws.db.batch([
      imageStatement(imageRecord({ path, origin: "upload" })),
      {
        sql: "INSERT INTO place_image (id, place_id, path, position) VALUES (?, ?, ?, ?)",
        params: [newId(), placeId, path, position],
      },
    ]);
  } catch (e) {
    await ws.files.remove(path).catch(() => {});
    throw e;
  }
}

export async function removePlaceImage(ws: Workspace, imageId: string): Promise<void> {
  const rows = await ws.db.select<{ path: string }>("SELECT path FROM place_image WHERE id = ?", [
    imageId,
  ]);
  await ws.db.batch([{ sql: "DELETE FROM place_image WHERE id = ?", params: [imageId] }]);
  await removeUnreferenced(
    ws,
    rows.map((r) => r.path),
  );
}
