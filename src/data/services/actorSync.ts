// Actors are global, but a project has to stay complete when it is exported to another computer. So each project keeps
// a copy of the actors its characters use. This keeps the two in step:
//   - the library is the truth for every actor it knows;
//   - an actor that only the project knows (an imported project) is added to the library;
//   - an actor the user deleted stays deleted, except when they import a project that brings it back.

import type { Statement, Workspace } from "../database.ts";
import { listActors } from "../repo/actors.ts";
import { removeUnreferenced } from "../repo/assets.ts";
import type { Actor } from "../types.ts";

function imageStatements(actor: Actor): Statement[] {
  return [
    { sql: "DELETE FROM actor_image WHERE actor_id = ?", params: [actor.id] },
    ...actor.images.map((image, position) => ({
      sql: "INSERT INTO actor_image (id, actor_id, path, position) VALUES (?, ?, ?, ?)",
      params: [image.id, actor.id, image.path, position],
    })),
  ];
}

/** Copies the pictures of `actor` that `to` does not have yet. Pictures that cannot be copied are left out. */
async function copyImages(
  actor: Actor,
  from: Workspace,
  to: Workspace,
  present: Set<string>,
): Promise<Actor> {
  const images = [];
  for (const image of actor.images) {
    if (!present.has(image.path)) {
      try {
        await to.files.copyFrom(from, image.path, image.path);
      } catch (e) {
        console.warn("Could not copy an actor picture", image.path, e);
        continue;
      }
    }
    images.push(image);
  }
  return { ...actor, images };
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
  const inLibrary = new Map((await listActors(library.db)).map((a) => [a.id, a]));
  const inProject = new Map((await listActors(project.db)).map((a) => [a.id, a]));

  const keep = new Set<string>();
  for (const id of used) {
    if (deleted.has(id)) {
      await project.db.batch([
        { sql: "UPDATE character SET actor_id = NULL WHERE actor_id = ?", params: [id] },
      ]);
      continue;
    }
    const global = inLibrary.get(id);
    const local = inProject.get(id);
    if (!global) {
      if (!local) continue;
      const actor = await copyImages(local, project, library, new Set());
      await library.db.batch([
        {
          sql: "INSERT INTO actor (id, name, notes, created_at) VALUES (?, ?, ?, ?)",
          params: [actor.id, actor.name, actor.notes, new Date().toISOString()],
        },
        ...imageStatements(actor),
      ]);
      keep.add(id);
      continue;
    }
    keep.add(id);
    const unchanged = local && JSON.stringify(local) === JSON.stringify(global);
    if (unchanged) continue;
    const actor = await copyImages(
      global,
      library,
      project,
      new Set(local?.images.map((i) => i.path)),
    );
    await project.db.batch([
      {
        sql: `INSERT INTO actor (id, name, notes) VALUES (?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET name = excluded.name, notes = excluded.notes`,
        params: [actor.id, actor.name, actor.notes],
      },
      ...imageStatements(actor),
    ]);
    await removeUnreferenced(project, local?.images.map((i) => i.path) ?? []);
  }

  const stale = [...inProject.values()].filter((a) => !keep.has(a.id));
  if (stale.length) {
    await project.db.batch(
      stale.map((a) => ({ sql: "DELETE FROM actor WHERE id = ?", params: [a.id] })),
    );
    await removeUnreferenced(
      project,
      stale.flatMap((a) => a.images.map((i) => i.path)),
    );
  }
}
