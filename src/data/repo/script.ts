import type { Database } from "../database.ts";
import type { ScriptScene } from "../types.ts";
import {
  newId,
  nextPosition,
  orderedIds,
  positionStatements,
  reposition,
  updateStatement,
} from "../util.ts";
import { refreshStatus } from "./episodes.ts";

export function listScriptScenes(db: Database, episodeId: string): Promise<ScriptScene[]> {
  return db.select<ScriptScene>(
    `SELECT id, episode_id AS episodeId, position, title, place_id AS placeId, lines
       FROM script_scene WHERE episode_id = ? ORDER BY position, rowid`,
    [episodeId],
  );
}

async function episodeOf(db: Database, id: string): Promise<string | null> {
  const rows = await db.select<{ episodeId: string }>(
    "SELECT episode_id AS episodeId FROM script_scene WHERE id = ?",
    [id],
  );
  return rows[0]?.episodeId ?? null;
}

export async function addScriptScene(db: Database, episodeId: string): Promise<string> {
  const position = await nextPosition(db, "script_scene", "episode_id = ?", [episodeId]);
  const id = newId();
  await db.batch([
    {
      sql: "INSERT INTO script_scene (id, episode_id, position, title, place_id, lines) VALUES (?, ?, ?, ?, NULL, '')",
      params: [id, episodeId, position, "New scene"],
    },
  ]);
  return id;
}

export async function updateScriptScene(
  db: Database,
  id: string,
  patch: { title?: string; placeId?: string | null; lines?: string },
): Promise<void> {
  const statement = updateStatement("script_scene", id, {
    title: patch.title,
    place_id: patch.placeId,
    lines: patch.lines,
  });
  if (!statement) return;
  await db.batch([statement]);
  const episodeId = await episodeOf(db, id);
  if (episodeId) await refreshStatus(db, episodeId);
}

export async function moveScriptScene(db: Database, id: string, toIndex: number): Promise<void> {
  const episodeId = await episodeOf(db, id);
  if (episodeId) await reposition(db, "script_scene", id, toIndex, "episode_id = ?", [episodeId]);
}

export async function deleteScriptScene(db: Database, id: string): Promise<void> {
  const episodeId = await episodeOf(db, id);
  if (!episodeId) return;
  const rest = (await orderedIds(db, "script_scene", "episode_id = ?", [episodeId])).filter(
    (x) => x !== id,
  );
  await db.batch([
    { sql: "DELETE FROM script_scene WHERE id = ?", params: [id] },
    ...positionStatements("script_scene", rest),
  ]);
  await refreshStatus(db, episodeId);
}
