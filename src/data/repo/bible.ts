import type { Database } from "../database.ts";
import type { BibleFact } from "../types.ts";
import { newId, nextPosition, orderedIds, positionStatements, updateStatement } from "../util.ts";

export function listFacts(db: Database): Promise<BibleFact[]> {
  return db.select<BibleFact>(
    `SELECT id, fact, known_by AS knownBy, from_episode AS fromEpisode FROM bible_fact ORDER BY position, rowid`,
  );
}

export async function addFact(
  db: Database,
  values: Partial<Omit<BibleFact, "id">> = {},
): Promise<string> {
  const position = await nextPosition(db, "bible_fact");
  const id = newId();
  await db.batch([
    {
      sql: "INSERT INTO bible_fact (id, fact, known_by, from_episode, position) VALUES (?, ?, ?, ?, ?)",
      params: [id, values.fact ?? "", values.knownBy ?? "", values.fromEpisode ?? null, position],
    },
  ]);
  return id;
}

export async function updateFact(
  db: Database,
  id: string,
  patch: Partial<Omit<BibleFact, "id">>,
): Promise<void> {
  const statement = updateStatement("bible_fact", id, {
    fact: patch.fact,
    known_by: patch.knownBy,
    from_episode: patch.fromEpisode,
  });
  if (statement) await db.batch([statement]);
}

export async function deleteFact(db: Database, id: string): Promise<void> {
  const rest = (await orderedIds(db, "bible_fact")).filter((x) => x !== id);
  await db.batch([
    { sql: "DELETE FROM bible_fact WHERE id = ?", params: [id] },
    ...positionStatements("bible_fact", rest),
  ]);
}

/** Facts that already hold in episode number `episode` (all of them when no episode is given). */
export const factsForEpisode = (facts: BibleFact[], episode?: number): BibleFact[] =>
  episode === undefined
    ? facts
    : facts.filter((f) => f.fromEpisode === null || f.fromEpisode <= episode);
