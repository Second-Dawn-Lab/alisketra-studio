// Storyboard scenes and shots. Shot numbers are never stored: they follow from the order of scenes and shots.

import type { Database, Workspace } from "../database.ts";
import type { Scene, Shot, ShotStatus } from "../types.ts";
import {
  newId,
  nextPosition,
  orderedIds,
  positionStatements,
  reposition,
  updateStatement,
} from "../util.ts";
import { importImage, removeUnreferenced } from "./assets.ts";
import { refreshStatus } from "./episodes.ts";
import { imageRecord, imageStatement } from "./images.ts";

export async function listScenes(db: Database, episodeId: string): Promise<Scene[]> {
  const [scenes, shots, links] = await Promise.all([
    db.select<Omit<Scene, "shots">>(
      `SELECT id, episode_id AS episodeId, position, title, place_id AS placeId
         FROM scene WHERE episode_id = ? ORDER BY position, rowid`,
      [episodeId],
    ),
    db.select<Omit<Shot, "characterIds">>(
      `SELECT h.id, h.scene_id AS sceneId, h.position, h.camera, h.narration_line AS narrationLine, h.status,
          h.image_path AS imagePath
         FROM shot h JOIN scene n ON n.id = h.scene_id WHERE n.episode_id = ? ORDER BY h.position, h.rowid`,
      [episodeId],
    ),
    db.select<{ shotId: string; characterId: string }>(
      `SELECT l.shot_id AS shotId, l.character_id AS characterId FROM shot_character l
         JOIN shot h ON h.id = l.shot_id JOIN scene n ON n.id = h.scene_id
         JOIN character c ON c.id = l.character_id WHERE n.episode_id = ? ORDER BY c.position`,
      [episodeId],
    ),
  ]);
  return scenes.map((scene) => ({
    ...scene,
    shots: shots
      .filter((s) => s.sceneId === scene.id)
      .map((s) => ({
        ...s,
        characterIds: links.filter((l) => l.shotId === s.id).map((l) => l.characterId),
      })),
  }));
}

/** Shot id → its number in the episode (1, 2, 3, … across scenes). */
export function shotNumbers(scenes: { shots: { id: string }[] }[]): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const scene of scenes)
    for (const shot of scene.shots) numbers.set(shot.id, numbers.size + 1);
  return numbers;
}

async function sceneInfo(db: Database, sceneId: string): Promise<{ episodeId: string } | null> {
  const rows = await db.select<{ episodeId: string }>(
    "SELECT episode_id AS episodeId FROM scene WHERE id = ?",
    [sceneId],
  );
  return rows[0] ?? null;
}

async function shotInfo(db: Database, shotId: string) {
  const rows = await db.select<{
    sceneId: string;
    episodeId: string;
    imagePath: string | null;
    position: number;
  }>(
    `SELECT h.scene_id AS sceneId, n.episode_id AS episodeId, h.image_path AS imagePath, h.position
       FROM shot h JOIN scene n ON n.id = h.scene_id WHERE h.id = ?`,
    [shotId],
  );
  return rows[0] ?? null;
}

const shotIds = (db: Database, sceneId: string) =>
  orderedIds(db, "shot", "scene_id = ?", [sceneId]);

export async function addScene(db: Database, episodeId: string): Promise<string> {
  const position = await nextPosition(db, "scene", "episode_id = ?", [episodeId]);
  const id = newId();
  await db.batch([
    {
      sql: "INSERT INTO scene (id, episode_id, position, title, place_id) VALUES (?, ?, ?, ?, NULL)",
      params: [id, episodeId, position, "New scene"],
    },
  ]);
  return id;
}

export async function updateScene(
  db: Database,
  id: string,
  patch: { title?: string; placeId?: string | null },
) {
  const statement = updateStatement("scene", id, { title: patch.title, place_id: patch.placeId });
  if (statement) await db.batch([statement]);
}

export async function moveScene(db: Database, id: string, toIndex: number): Promise<void> {
  const info = await sceneInfo(db, id);
  if (info) await reposition(db, "scene", id, toIndex, "episode_id = ?", [info.episodeId]);
}

export async function deleteScene(ws: Workspace, id: string): Promise<void> {
  const info = await sceneInfo(ws.db, id);
  if (!info) return;
  const images = await ws.db.select<{ path: string | null }>(
    "SELECT image_path AS path FROM shot WHERE scene_id = ?",
    [id],
  );
  const rest = (await orderedIds(ws.db, "scene", "episode_id = ?", [info.episodeId])).filter(
    (x) => x !== id,
  );
  await ws.db.batch([
    { sql: "DELETE FROM scene WHERE id = ?", params: [id] },
    ...positionStatements("scene", rest),
  ]);
  await refreshStatus(ws.db, info.episodeId);
  await removeUnreferenced(
    ws,
    images.map((i) => i.path),
  );
}

export async function addShot(db: Database, sceneId: string): Promise<string> {
  const info = await sceneInfo(db, sceneId);
  if (!info) throw new Error("That scene no longer exists.");
  const position = await nextPosition(db, "shot", "scene_id = ?", [sceneId]);
  const id = newId();
  await db.batch([
    {
      sql: `INSERT INTO shot (id, scene_id, position, camera, narration_line, status, image_path)
            VALUES (?, ?, ?, 'medium', '', 'not_made', NULL)`,
      params: [id, sceneId, position],
    },
  ]);
  await refreshStatus(db, info.episodeId);
  return id;
}

export async function updateShot(
  db: Database,
  id: string,
  patch: { camera?: string; narrationLine?: string; status?: ShotStatus },
): Promise<void> {
  const statement = updateStatement("shot", id, {
    camera: patch.camera,
    narration_line: patch.narrationLine,
    status: patch.status,
  });
  if (!statement) return;
  await db.batch([statement]);
  const info = await shotInfo(db, id);
  if (info) await refreshStatus(db, info.episodeId);
}

/** Moves a shot to position `toIndex` of scene `toSceneId` (which may be the scene it is already in). */
export async function moveShot(
  db: Database,
  shotId: string,
  toSceneId: string,
  toIndex: number,
): Promise<void> {
  const info = await shotInfo(db, shotId);
  const target = await sceneInfo(db, toSceneId);
  if (!info || !target || target.episodeId !== info.episodeId) return;
  const from = (await shotIds(db, info.sceneId)).filter((x) => x !== shotId);
  const to = info.sceneId === toSceneId ? from : await shotIds(db, toSceneId);
  to.splice(Math.max(0, Math.min(toIndex, to.length)), 0, shotId);
  await db.batch([
    { sql: "UPDATE shot SET scene_id = ? WHERE id = ?", params: [toSceneId, shotId] },
    ...(info.sceneId === toSceneId ? [] : positionStatements("shot", from)),
    ...positionStatements("shot", to),
  ]);
}

/** One step earlier (-1) or later (+1), crossing into the neighbouring scene at either end. */
export async function stepShot(db: Database, shotId: string, step: -1 | 1): Promise<void> {
  const info = await shotInfo(db, shotId);
  if (!info) return;
  const siblings = await shotIds(db, info.sceneId);
  const index = siblings.indexOf(shotId);
  const next = index + step;
  if (next >= 0 && next < siblings.length) return moveShot(db, shotId, info.sceneId, next);
  const scenes = await orderedIds(db, "scene", "episode_id = ?", [info.episodeId]);
  const neighbour = scenes[scenes.indexOf(info.sceneId) + step];
  if (!neighbour) return;
  await moveShot(db, shotId, neighbour, step < 0 ? (await shotIds(db, neighbour)).length : 0);
}

/** A copy right after the original, sharing its picture file. */
export async function duplicateShot(db: Database, shotId: string): Promise<string | null> {
  const info = await shotInfo(db, shotId);
  if (!info) return null;
  const ids = await shotIds(db, info.sceneId);
  const copy = newId();
  ids.splice(ids.indexOf(shotId) + 1, 0, copy);
  await db.batch([
    {
      sql: `INSERT INTO shot (id, scene_id, position, camera, narration_line, status, image_path)
            SELECT ?, scene_id, position, camera, narration_line, status, image_path FROM shot WHERE id = ?`,
      params: [copy, shotId],
    },
    {
      sql: "INSERT INTO shot_character (shot_id, character_id) SELECT ?, character_id FROM shot_character WHERE shot_id = ?",
      params: [copy, shotId],
    },
    ...positionStatements("shot", ids),
  ]);
  await refreshStatus(db, info.episodeId);
  return copy;
}

export async function deleteShot(ws: Workspace, shotId: string): Promise<void> {
  const info = await shotInfo(ws.db, shotId);
  if (!info) return;
  const rest = (await shotIds(ws.db, info.sceneId)).filter((x) => x !== shotId);
  await ws.db.batch([
    { sql: "DELETE FROM shot WHERE id = ?", params: [shotId] },
    ...positionStatements("shot", rest),
  ]);
  await refreshStatus(ws.db, info.episodeId);
  await removeUnreferenced(ws, [info.imagePath]);
}

/** Copies a picked image into the project, shows it on the shot and marks the shot ready. */
export async function uploadShotImage(
  ws: Workspace,
  shotId: string,
  sourcePath: string,
): Promise<void> {
  const info = await shotInfo(ws.db, shotId);
  if (!info) throw new Error("That shot no longer exists.");
  const path = await importImage(ws, sourcePath, "images");
  try {
    await ws.db.batch([
      imageStatement(imageRecord({ path, origin: "upload" })),
      {
        sql: "UPDATE shot SET image_path = ?, status = 'ready' WHERE id = ?",
        params: [path, shotId],
      },
    ]);
  } catch (e) {
    await ws.files.remove(path).catch(() => {});
    throw e;
  }
  await refreshStatus(ws.db, info.episodeId);
  await removeUnreferenced(ws, [info.imagePath]);
}

export async function setShotCharacter(
  db: Database,
  shotId: string,
  characterId: string,
  present: boolean,
) {
  await db.batch([
    present
      ? {
          sql: "INSERT OR IGNORE INTO shot_character (shot_id, character_id) VALUES (?, ?)",
          params: [shotId, characterId],
        }
      : {
          sql: "DELETE FROM shot_character WHERE shot_id = ? AND character_id = ?",
          params: [shotId, characterId],
        },
  ]);
}
