// A project's characters, each played by an actor from the global library, in the wardrobe of this story.

import type { Database, Workspace } from "../database.ts";
import type { Character } from "../types.ts";
import { newId, nextPosition, orderedIds, positionStatements, updateStatement } from "../util.ts";
import { chooseStatements, listCandidates, removeCandidatesOf, type Candidate } from "./images.ts";

export const COSTUME_SLOT = "costume";
export const characterOwner = (id: string) => ({ type: "character" as const, id });

export function listCharacters(db: Database): Promise<Character[]> {
  return db.select<Character>(
    `SELECT id, name, actor_id AS actorId, wardrobe,
        (SELECT i.path FROM candidate c JOIN image i ON i.id = c.image_id
          WHERE c.owner_type = 'character' AND c.owner_id = character.id AND c.chosen = 1 LIMIT 1) AS costumePath
       FROM character ORDER BY position, rowid`,
  );
}

export async function addCharacter(
  db: Database,
  name = "New character",
  actorId: string | null = null,
  wardrobe = "",
) {
  const position = await nextPosition(db, "character");
  const id = newId();
  await db.batch([
    {
      sql: "INSERT INTO character (id, name, actor_id, wardrobe, position) VALUES (?, ?, ?, ?, ?)",
      params: [id, name, actorId, wardrobe, position],
    },
  ]);
  return id;
}

export async function updateCharacter(
  db: Database,
  id: string,
  patch: { name?: string; actorId?: string | null; wardrobe?: string },
) {
  const statement = updateStatement("character", id, {
    name: patch.name,
    actor_id: patch.actorId,
    wardrobe: patch.wardrobe,
  });
  if (!statement) return;
  const statements = [statement];
  if (patch.actorId !== undefined) {
    const [before] = await db.select<{ actorId: string | null }>(
      "SELECT actor_id AS actorId FROM character WHERE id = ?",
      [id],
    );
    // An approved costume picture shows the actor who played the part then.
    if (before && before.actorId !== patch.actorId) {
      statements.push(...chooseStatements(characterOwner(id), COSTUME_SLOT, null));
    }
  }
  await db.batch(statements);
}

export async function deleteCharacter(project: Workspace, id: string): Promise<void> {
  await removeCandidatesOf(project, characterOwner(id));
  const rest = (await orderedIds(project.db, "character")).filter((x) => x !== id);
  await project.db.batch([
    { sql: "DELETE FROM character WHERE id = ?", params: [id] },
    ...positionStatements("character", rest),
  ]);
}

// --- Costume tests ------------------------------------------------------------

/** What a costume picture was drawn for, to tell when it is out of date. */
export interface CostumeContext {
  actorId: string;
  masterPath: string;
  /** Empty when the actor already looks like the project: only the wardrobe was tested. */
  restyledTo: string;
  wardrobe: string;
}

export function costumeContext(picture: Candidate): CostumeContext | null {
  try {
    const value = JSON.parse(picture.context) as CostumeContext;
    return typeof value?.actorId === "string" ? value : null;
  } catch {
    return null;
  }
}

export const listCostumePictures = (db: Database, characterId: string): Promise<Candidate[]> =>
  listCandidates(db, characterOwner(characterId));

/** Approves one picture as how the character looks in this project. */
export const approveCostume = (db: Database, characterId: string, candidateId: string) =>
  db.batch(chooseStatements(characterOwner(characterId), COSTUME_SLOT, candidateId));
