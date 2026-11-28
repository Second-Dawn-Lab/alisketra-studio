// A project's characters, each played by an actor from the global library.

import type { Database } from "../database.ts";
import type { Character } from "../types.ts";
import { newId, nextPosition, orderedIds, positionStatements, updateStatement } from "../util.ts";

export function listCharacters(db: Database): Promise<Character[]> {
  return db.select<Character>(
    "SELECT id, name, actor_id AS actorId FROM character ORDER BY position, rowid",
  );
}

export async function addCharacter(
  db: Database,
  name = "New character",
  actorId: string | null = null,
) {
  const position = await nextPosition(db, "character");
  const id = newId();
  await db.batch([
    {
      sql: "INSERT INTO character (id, name, actor_id, position) VALUES (?, ?, ?, ?)",
      params: [id, name, actorId, position],
    },
  ]);
  return id;
}

export async function updateCharacter(
  db: Database,
  id: string,
  patch: { name?: string; actorId?: string | null },
) {
  const statement = updateStatement("character", id, { name: patch.name, actor_id: patch.actorId });
  if (statement) await db.batch([statement]);
}

export async function deleteCharacter(db: Database, id: string): Promise<void> {
  const rest = (await orderedIds(db, "character")).filter((x) => x !== id);
  await db.batch([
    { sql: "DELETE FROM character WHERE id = ?", params: [id] },
    ...positionStatements("character", rest),
  ]);
}
