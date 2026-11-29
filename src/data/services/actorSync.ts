// Actors are global, but a project has to stay complete when it is exported to another computer. So each project keeps
// a copy of the actors its characters use: their versions and pictures, but never the photos of real people.
// This keeps the two in step:
//   - the library is the truth for every actor it knows;
//   - an actor that only the project knows (an imported project) is added to the library;
//   - an actor the user deleted stays deleted, except when they import a project that brings it back.

import type { Database, SqlValue, Statement, Workspace } from "../database.ts";
import { PRIVATE_SLOTS } from "../photoshoot.ts";
import { removeUnreferenced } from "../repo/assets.ts";
import { parseSnapshot } from "../repo/styles.ts";
import { copyPictures, insertRows } from "../repo/transfer.ts";

type Row = Record<string, SqlValue>;

/** Everything a project keeps of an actor. */
interface Bundle {
  actor: Row;
  versions: Row[];
  candidates: Row[];
  /** Every picture file the actor needs, by path. */
  paths: string[];
}

async function readBundle(db: Database, id: string): Promise<Bundle | null> {
  const [actor] = await db.select<Row>(
    `SELECT id, name, notes, look, cover_image_id, from_photo, was_minor FROM actor WHERE id = ?`,
    [id],
  );
  if (!actor) return null;
  const versions = await db.select<Row>(
    "SELECT * FROM actor_version WHERE actor_id = ? ORDER BY number, id",
    [id],
  );
  const pictures = await db.select<Row & { path: string }>(
    `SELECT c.*, i.path FROM candidate c JOIN image i ON i.id = c.image_id
       JOIN actor_version v ON v.id = c.owner_id
      WHERE c.owner_type = 'actor_version' AND v.actor_id = ?
        AND c.slot NOT IN (${PRIVATE_SLOTS.map(() => "?").join(", ")}) ORDER BY c.rowid`,
    [id, ...PRIVATE_SLOTS],
  );
  const styles = versions.flatMap((v) => {
    const style = parseSnapshot(String(v.style ?? ""));
    return style ? [style.board, ...style.references] : [];
  });
  return {
    actor,
    versions,
    candidates: pictures.map((picture) => {
      const row: Row = { ...picture };
      delete row.path;
      return row;
    }),
    paths: [...new Set([...pictures.map((p) => p.path), ...styles.filter(Boolean)])].sort(),
  };
}

/** Writes an actor from one workspace into another, replacing what that one had of it. */
async function writeBundle(
  from: Workspace,
  to: Workspace,
  bundle: Bundle,
  before: Bundle | null,
  extra: Row = {},
): Promise<void> {
  const present = await copyPictures(from, to, bundle.paths);
  // A candidate whose picture could not be copied is left out.
  const images = new Set(
    (await to.db.select<{ id: string }>("SELECT id FROM image")).map((r) => r.id),
  );
  const candidates = bundle.candidates.filter((c) => images.has(String(c.image_id)));
  const id = String(bundle.actor.id);
  const actor: Row = { ...bundle.actor, ...extra };
  const columns = Object.keys(bundle.actor).filter((c) => c !== "id");
  const statements: Statement[] = [
    {
      sql: `DELETE FROM candidate WHERE owner_type = 'actor_version'
              AND owner_id IN (SELECT id FROM actor_version WHERE actor_id = ?)`,
      params: [id],
    },
    { sql: "DELETE FROM actor_version WHERE actor_id = ?", params: [id] },
    ...insertRows("actor", [actor]),
    {
      sql: `UPDATE actor SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
      params: [...columns.map((c) => bundle.actor[c]), id],
    },
    ...insertRows("actor_version", bundle.versions),
    ...insertRows("candidate", candidates),
  ];
  await to.db.batch(statements);
  await removeUnreferenced(to, before?.paths.filter((p) => !present.has(p)) ?? []);
}

export async function syncActors(
  project: Workspace,
  library: Workspace,
  options: { restoreDeleted?: boolean } = {},
): Promise<void> {
  const used = (
    await project.db.select<{ id: string }>(
      "SELECT DISTINCT actor_id AS id FROM character WHERE actor_id IS NOT NULL",
    )
  ).map((r) => r.id);

  if (options.restoreDeleted && used.length) {
    await library.db.batch(
      used.map((id) => ({ sql: "DELETE FROM deleted_actor WHERE id = ?", params: [id] })),
    );
  }
  const deleted = new Set(
    (await library.db.select<{ id: string }>("SELECT id FROM deleted_actor")).map((r) => r.id),
  );

  const keep = new Set<string>();
  for (const id of used) {
    if (deleted.has(id)) {
      await project.db.batch([
        { sql: "UPDATE character SET actor_id = NULL WHERE actor_id = ?", params: [id] },
      ]);
      continue;
    }
    const global = await readBundle(library.db, id);
    const local = await readBundle(project.db, id);
    if (!global) {
      if (!local) continue;
      await writeBundle(project, library, local, null, { created_at: new Date().toISOString() });
      keep.add(id);
      continue;
    }
    keep.add(id);
    if (local && JSON.stringify(local) === JSON.stringify(global)) continue;
    await writeBundle(library, project, global, local);
  }

  const copies = await project.db.select<{ id: string }>("SELECT id FROM actor");
  for (const { id } of copies.filter((a) => !keep.has(a.id))) {
    const bundle = await readBundle(project.db, id);
    await project.db.batch([
      {
        sql: `DELETE FROM candidate WHERE owner_type = 'actor_version'
                AND owner_id IN (SELECT id FROM actor_version WHERE actor_id = ?)`,
        params: [id],
      },
      { sql: "DELETE FROM actor WHERE id = ?", params: [id] },
    ]);
    await removeUnreferenced(project, bundle?.paths ?? []);
  }
}
